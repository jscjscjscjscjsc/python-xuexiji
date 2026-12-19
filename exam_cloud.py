"""Standalone PyMaster exam API. No desktop routes, files or Python execution."""
import asyncio
import hashlib
import hmac
import json
import os
import secrets
import threading
import time
from contextlib import asynccontextmanager
from functools import lru_cache
from pathlib import Path

import sqlalchemy as sa
from fastapi import FastAPI, Request, Depends
from fastapi.responses import JSONResponse, HTMLResponse, FileResponse
from fastapi.middleware.gzip import GZipMiddleware
from jinja2 import Environment, FileSystemLoader, select_autoescape
from ark_client import ArkClient
from classroom import ClassroomError
import exam_paper

ROOT=Path(__file__).resolve().parent
meta=sa.MetaData()
C=sa.Column
tasks=sa.Table('exam_tasks',meta,
    C('id',sa.String(64),primary_key=True), C('owner',sa.String(128),nullable=False),
    C('spec',sa.Text,nullable=False), C('created',sa.BigInteger,nullable=False),
    C('capacity',sa.Integer,nullable=False), C('closed',sa.Boolean,nullable=False),
    C('submitted',sa.Integer,nullable=False))
answers=sa.Table('exam_answers',meta,
    C('id',sa.String(64),primary_key=True),C('task',sa.ForeignKey(tasks.c.id),nullable=False),
    C('student',sa.String(60),nullable=False),C('proof',sa.String(64),nullable=False),
    C('code',sa.Text,nullable=False),C('created',sa.BigInteger,nullable=False),
    C('status',sa.String(20),nullable=False),C('result',sa.Text),
    C('lease',sa.BigInteger,nullable=False),C('run',sa.String(64)),
    sa.UniqueConstraint('task','student'),sa.UniqueConstraint('task','proof'))
sa.Index('exam_queue',answers.c.status,answers.c.lease,answers.c.created)
sa.Index('teacher_tasks',tasks.c.owner,tasks.c.created)


def encode(value):
    return json.dumps(value,ensure_ascii=False,separators=(',',':'))


def create_app(url=None,secret=None,client=None):
    key=secret or os.environ['HOMEWORK_TEACHER_KEY']
    if len(key)<40:raise RuntimeError('Configure a strong teacher key')
    dburl=url or os.environ['DATABASE_URL']
    engine=sa.create_engine(dburl,pool_pre_ping=True,pool_size=12,max_overflow=12,
        **({'connect_args':{'check_same_thread':False,'timeout':20}} if dburl.startswith('sqlite') else {}))
    if dburl.startswith('sqlite'):
        with engine.connect() as conn:conn.exec_driver_sql('PRAGMA journal_mode=WAL')
    meta.create_all(engine)
    ai=client or ArkClient()
    stopped=threading.Event()
    wake=threading.Event()
    def model(owner,prompt,content):
        if not ai.key:raise RuntimeError('No grading model')
        return ai.complete([{'role':'system','content':prompt},{'role':'user','content':content}],max_tokens=4096)

    def grade_one():
        now=int(time.time())
        eligible=sa.or_(answers.c.status=='queued',
                        sa.and_(answers.c.status=='grading',answers.c.lease<now))
        run=secrets.token_hex(16)
        with engine.begin() as conn:
            row=conn.execute(sa.select(answers).where(eligible).order_by(answers.c.created)
                .limit(1).with_for_update(skip_locked=True)).mappings().first()
            if not row:return False
            match=answers.c.id==row['id']
            if not conn.execute(answers.update().where(match,eligible).values(
                    status='grading',lease=now+900,run=run)).rowcount:return False
            task=conn.execute(sa.select(tasks).where(tasks.c.id==row['task'])).mappings().one()
        try:
            result=encode(exam_paper.grade(model,task['owner'],json.loads(task['spec']),row['code']))
        except Exception:
            result=None
        with engine.begin() as conn:
            conn.execute(answers.update().where(match,answers.c.run==run).values(
                result=result,status='graded' if result else 'pending',run=None,lease=0))
        return True

    def worker():
        while not stopped.is_set():
            try:
                if grade_one():continue
            except sa.exc.SQLAlchemyError:
                stopped.wait(2)
            wake.wait(2)
            wake.clear()

    @asynccontextmanager
    async def lifecycle(app):
        workers=[threading.Thread(target=worker,daemon=True) for _ in range(int(os.getenv('GRADE_WORKERS','3')))]
        for t in workers:t.start()
        yield
        stopped.set()
        wake.set()
        for t in workers:t.join(1)
        engine.dispose()

    app=FastAPI(lifespan=lifecycle,docs_url=None,redoc_url=None,openapi_url=None)
    app.add_middleware(GZipMiddleware,minimum_size=700)
    @app.exception_handler(ClassroomError)
    async def problem(request,exc):
        return JSONResponse({'error':str(exc)},status_code=exc.status)

    @app.middleware('http')
    async def headers(request,call_next):
        if request.method=='POST':
            size=request.headers.get('content-length','')
            if not size.isdecimal() or int(size)>262144:
                return JSONResponse({'error':'提交内容过长'},status_code=413)
        response=await call_next(request)
        response.headers.update({'Cache-Control':'no-store','Referrer-Policy':'no-referrer',
            'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY'})
        return response

    def teacher(request:Request):
        value=request.headers.get('authorization','')
        owner=request.headers.get('x-exam-owner','')
        if not hmac.compare_digest(value.encode(),('Bearer '+key).encode()) or len(owner)!=64:
            raise ClassroomError('仅限发布者。',403)
        return owner

    @app.get('/health')
    def health():
        with engine.connect() as conn:conn.execute(sa.select(1))
        return {'service':'pymaster-exams','version':2}

    @app.post('/homework/tasks')
    def publish(data:dict,owner=Depends(teacher)):
        paper=exam_paper.normalize(data)
        cap=data.get('capacity',300)
        if type(cap)!=int or not 1<=cap<=1000:raise ClassroomError('人数上限无效')
        request_id=data.get('publish_id') or secrets.token_hex(24)
        tid=hmac.digest(key.encode(),(owner+str(request_id)).encode(),'sha256').hex()[:40]
        values=dict(id=tid,owner=owner,created=int(time.time()),spec=encode(paper),
                    capacity=cap,closed=False,submitted=0)
        try:
            with engine.begin() as conn:conn.execute(tasks.insert().values(**values))
        except sa.exc.IntegrityError:
            with engine.connect() as conn:
                if conn.scalar(sa.select(tasks.c.spec).where(tasks.c.id==tid))!=values['spec']:
                    raise ClassroomError('试卷编号冲突，请重新生成。',409)
        return {'id':tid}

    @app.get('/homework/tasks')
    def listing(owner=Depends(teacher)):
        with engine.connect() as conn:
            rows=conn.execute(sa.select(tasks).where(tasks.c.owner==owner).order_by(tasks.c.created.desc())).mappings()
            return {'tasks':[dict(id=t['id'],title=json.loads(t['spec'])['title'],capacity=t['capacity'],
                        total=t['submitted'],closed=t['closed'],created=t['created']) for t in rows]}

    def owned(conn,tid,owner):
        t=conn.execute(sa.select(tasks).where(tasks.c.id==tid,tasks.c.owner==owner)).mappings().first()
        if not t:raise ClassroomError('找不到试卷。',404)
        return t

    def receipt(r):
        return dict(receipt=r['id'],status='grading' if r['status']=='queued' else r['status'],
                    result=json.loads(r['result']) if r['result'] else None)

    @app.get('/homework/tasks/{tid}')
    def report(tid:str,owner=Depends(teacher)):
        with engine.connect() as conn:
            qs=json.loads(owned(conn,tid,owner)['spec'])['questions']
            rows=conn.execute(sa.select(answers).where(answers.c.task==tid).order_by(answers.c.created.desc())).mappings()
            return {'answers':[dict(receipt(r),id=r['id'],student=r['student'],created=r['created'],
                code='\n\n'.join(f'第 {i} 题　{q["text"]}\n作答　{a}' for i,(q,a) in
                    enumerate(zip(qs,json.loads(r['code'])),1))) for r in rows]}

    @app.post('/homework/tasks/{tid}')
    def control(tid:str,data:dict,owner=Depends(teacher)):
        action=data.get('action')
        with engine.begin() as conn:
            owned(conn,tid,owner)
            if action in ('close','open'):
                conn.execute(tasks.update().where(tasks.c.id==tid).values(closed=action=='close'))
            elif action=='retry':
                conn.execute(answers.update().where(answers.c.task==tid,answers.c.id==data.get('id'),
                    answers.c.status=='pending').values(status='queued'))
            else:raise ClassroomError('操作无效')
        wake.set()
        return {'ok':True}

    env=Environment(loader=FileSystemLoader(ROOT/'templates'),autoescape=select_autoescape())
    assets={k:(ROOT/'static'/k/('homework.'+k)).read_text('utf8') for k in ('css','js')}
    @lru_cache(maxsize=32)
    def render(tid,spec,closed):
        paper=json.loads(spec)
        for q in paper['questions']:
            q.pop('rubric',None)
            q.pop('key',None)
        return env.get_template('homework.html').render(manager=False,task=tid,closed=closed,
                                                      problem=paper,assets=assets,cloud_student=True)

    @app.get('/work/service-worker.js')
    def service_worker():
        return FileResponse(ROOT/'static/js/exam_sw.js',media_type='application/javascript')

    @app.get('/static/js/lesson_worker.js')
    def lesson_worker():
        return FileResponse(ROOT/'static/js/lesson_worker.js',media_type='application/javascript')

    @app.get('/work/{tid}',response_class=HTMLResponse)
    def sheet(tid:str):
        with engine.connect() as conn:
            task=conn.execute(sa.select(tasks).where(tasks.c.id==tid)).mappings().first()
        if not task:raise ClassroomError('试卷不存在。',404)
        return render(tid,task['spec'],task['closed'])

    @app.post('/work/{tid}')
    def submit(tid:str,data:dict):
        token=data.get('token')
        if not isinstance(token,str) or not 32<=len(token)<=100:raise ClassroomError('请刷新页面。')
        proof=hashlib.sha256(token.encode()).hexdigest()
        lookup=sa.select(answers).where(answers.c.task==tid,answers.c.proof==proof)
        with engine.connect() as conn:
            task=conn.execute(sa.select(tasks).where(tasks.c.id==tid)).mappings().first()
            if not task:raise ClassroomError('试卷不存在。',404)
            prev=conn.execute(lookup).mappings().first()
        if data.get('read'):return receipt(prev) if prev else dict(status='new',closed=task['closed'])
        student=data.get('student')
        if not isinstance(student,str) or not 1<=len(student.strip())<=60:raise ClassroomError('请填写学号。')
        code=exam_paper.answers_for(data,json.loads(task['spec']))
        record=secrets.token_hex(16)
        # Serialize only the short capacity update. The answer and queue entry commit together.
        try:
            with engine.begin() as conn:
                if not conn.execute(tasks.update().where(tasks.c.id==tid,tasks.c.closed.is_(False),
                        tasks.c.submitted<tasks.c.capacity).values(submitted=tasks.c.submitted+1)).rowcount:
                    raise ClassroomError('试卷已截止或已满。',409)
                conn.execute(answers.insert().values(id=record,task=tid,student=student.strip(),
                    proof=proof,code=code,created=int(time.time()),status='queued',lease=0))
        except (sa.exc.IntegrityError,ClassroomError):
            with engine.connect() as conn:prev=conn.execute(lookup).mappings().first()
            if prev and prev['code']==code and prev['student']==student.strip():return receipt(prev)
            raise ClassroomError('该学号已交卷、内容冲突或试卷已截止。',409)
        wake.set()
        return dict(status='grading',receipt=record)

    return app
