import tempfile
import threading
import unittest
from flask import Flask
from classroom import Classroom
from homework import make_homework, feedback


class HomeworkTest(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.store=Classroom(tmp.name).initialize()
        self.local=False
        self.owner='user/teacher'
        self.calls=[]
        self.reply='{"correct":50,"edge":10,"quality":12,"comment":"check empty input"}'
        def model(owner,prompt,body):
            self.calls.append(owner)
            return self.reply
        app=Flask(__name__,template_folder='../templates')
        app.register_blueprint(make_homework(self.store,lambda:True,lambda:self.owner,model,lambda:self.local))
        self.c=app.test_client()
        self.base='/homework/tasks'
        obj=dict(title='sum',problem='add two numbers',rubric='hidden-rubric',capacity=2)
        self.task=self.c.post(self.base,json=obj).json['id']
        self.link='/work/'+self.task
        self.report=self.base+'/'+self.task
        self.data=dict(token='X'*48,student='a',code='print(1)')

    def synchronous(self):
        from unittest.mock import patch
        return patch.object(threading.Thread,'start',lambda t:t.run())

    def test_exam_import_answers_and_private_grades(self):
        import json
        self.reply=json.dumps(dict(title='小测',questions=[
            dict(kind='判断',points=10,text='2+2=4',key='A',rubric='hidden-true'),
            dict(kind='填空',points=15,text='3+4=?',rubric='hidden-seven')]))
        paper=self.c.post('/homework/draft',json=dict(source='加法测验。1. 2+2=4。2. 3+4=?')).json
        self.assertEqual(paper['total'],25)
        self.assertEqual(self.c.post('/homework/draft',json=dict(source='1. 2+2=4')).status_code,400)
        task=self.c.post(self.base,json=paper).json['id']
        link='/work/'+task
        page=self.c.get(link)
        self.assertEqual(page.status_code,200)
        self.assertNotIn('hidden-seven',page.text)
        self.reply=json.dumps(dict(results=[dict(score=0,error='计算错误',comment='请重算')]))
        data=dict(token='Z'*48,student='sample',answers=['A','8'])
        self.assertEqual(self.c.post(link,json=dict(data,answers=['A'])).status_code,400)
        with self.synchronous():
            self.c.post(link,json=data)
        result=self.c.post(link,json=dict(token=data['token'],read=True)).json
        self.assertEqual(result['result']['score'],10)
        self.assertEqual(result['result']['results'][1]['error'],'计算错误')
        self.assertNotIn('code',result)
        report=self.base+'/'+task
        self.assertIn('作答　8',self.c.get(report).json['answers'][0]['code'])
        self.owner='user/other'
        self.assertEqual(self.c.get(report).status_code,404)

    def test_burst_while_all_model_slots_are_busy(self):
        from concurrent.futures import ThreadPoolExecutor
        from unittest.mock import patch
        import time
        task=self.c.post(self.base,json=dict(title='parallel',problem='print',rubric='test')).json['id']
        link='/work/'+task
        def submit(i):
            with self.c.application.test_client() as client:
                data=dict(token=f'{i:048}',student=str(i),code=f'print({i})')
                return client.post(link,json=data).status_code
        # Keep the five graders occupied until the last submission is committed.
        workers=set()
        def join_graders():
            for worker in list(workers):
                worker.join(timeout=4)
                self.assertFalse(worker.is_alive())
        self.addCleanup(join_graders)
        release=threading.Event()
        original=__import__('homework').feedback
        def slow(*args):
            workers.add(threading.current_thread())
            release.wait(15)
            return original(*args)
        with patch('homework.feedback',slow):
            try:
                with ThreadPoolExecutor(16) as pool:
                    self.assertEqual(list(pool.map(submit,list(range(48))+list(range(8)))),[200]*56)
                with self.store.connection() as db:
                    counts=dict(db.execute('SELECT status,count(*) FROM hw_answers WHERE task=? GROUP BY status',(task,)))
                self.assertEqual(sum(counts.values()),48)
                self.assertGreaterEqual(counts['queued'],43)
                self.assertNotIn('pending',counts)
            finally:
                release.set()
            for _ in range(100):
                rows=self.c.get(self.base+'/'+task).json['answers']
                if all(a['status']=='graded' for a in rows):break
                time.sleep(.05)
            self.assertEqual(len(rows),48)
            self.assertTrue(all(a['status']=='graded' and a['code']=='print('+a['student']+')' for a in rows))

    def test_private_answers_and_dedup(self):
        self.owner=None
        self.assertNotIn('hidden-rubric',self.c.get(self.link).text)
        self.assertEqual(self.c.get(self.report).status_code,403)
        with self.synchronous():
            self.c.post(self.link,json=self.data)
            saved=self.c.post(self.link,json=dict(self.data,code='print(2)')).json
        self.assertEqual(saved['result']['score'],72)
        self.assertEqual(self.calls,['user/teacher'])
        self.assertEqual(self.c.post(self.link,json=dict(self.data,token='Y'*48,read=True)).json['status'],'new')
        self.assertEqual(self.c.post(self.link,json=dict(self.data,token='Y'*48)).status_code,409)
        self.owner='user/other'
        self.assertEqual(self.c.get(self.report).status_code,404)
        self.owner='user/teacher'
        self.assertEqual(self.c.get(self.report).json['answers'][0]['code'],'print(1)')

    def test_retry_close_and_reopen(self):
        valid=self.reply
        self.reply='bad json'
        with self.synchronous():
            self.c.post(self.link,json=self.data)
            entry=self.c.get(self.report).json['answers'][0]
            self.assertEqual(entry['status'],'pending')
            self.reply=valid
            self.c.post(self.report,json=dict(action='retry',id=entry['id']))
        self.assertEqual(self.c.get(self.report).json['answers'][0]['status'],'graded')
        self.c.post(self.report,json={'action':'close'})
        new=dict(self.data,student='b',token='b'*40)
        self.assertEqual(self.c.post(self.link,json=new).status_code,409)
        self.c.post(self.report,json={'action':'open'})
        with self.synchronous():
            self.assertEqual(self.c.post(self.link,json=new).status_code,200)
        self.assertEqual(self.c.post(self.link,json=dict(new,student='c',token='c'*40)).status_code,409)

    def test_validation(self):
        with self.assertRaises(ValueError):
            feedback('{"correct":61,"edge":12,"quality":8,"comment":"ok"}')
        self.assertEqual(self.c.post(self.link,json=dict(self.data,code=' ')).status_code,400)
        self.assertEqual(self.c.post('/homework/share',json={'enable':True}).status_code,403)
        self.assertEqual(self.c.get('/work/no-such-link').status_code,404)

    def test_private_link_gateway(self):
        from unittest.mock import patch
        from urllib.request import build_opener, ProxyHandler
        from urllib.error import HTTPError
        from ipaddress import IPv4Address
        self.local=True
        # Bind to loopback only for the test, without opening the machine to the LAN.
        with patch('homework.socket.gethostbyname_ex',return_value=('host',[],['127.0.0.1'])), \
             patch('homework.ipaddress.ip_address',return_value=IPv4Address('192.168.1.20')), \
             patch('homework.make_server',side_effect=lambda host,port,app,**opts: __import__('werkzeug.serving',fromlist=['make_server']).make_server('127.0.0.1',port,app,**opts)):
            resp=self.c.post('/homework/share',json=dict(enable=True))
        try:
            base='http://127.0.0.1:'+resp.json['base'].rsplit(':',1)[1]
            fetch=build_opener(ProxyHandler({})).open
            with fetch(base+self.link,timeout=3) as r:
                self.assertEqual(r.status,200)
            for path in ('/homework/tasks','/dashboard','/api/setup/status'):
                with self.assertRaises(HTTPError) as error:
                    fetch(base+path,timeout=3)
                self.assertEqual(error.exception.code,404)
        finally:
            self.c.post('/homework/share',json=dict(enable=False))
        self.assertEqual(self.c.get(self.base).json['base'],'')
        with self.assertRaises(OSError):
            fetch(base+self.link,timeout=2)

    def test_public_scope_and_ownership(self):
        from public_homework import Publisher
        from unittest.mock import patch
        from werkzeug.test import Client
        from werkzeug.wrappers import Response
        pub=Publisher()
        pub.app=self.c.application
        web=Client(pub.gateway,Response)
        self.assertEqual(web.get(self.link).status_code,404)
        pub.enabled.add(self.task)
        page=web.get(self.link)
        self.assertEqual(page.status_code,200)
        self.assertNotIn(b'<script src=',page.data)
        for path in ('/work/other','/dashboard','/setup','/homework/tasks','/api/setup/status','/static/js/portal.js'):
            self.assertEqual(web.get(path).status_code,404)
        self.assertEqual(web.post(self.report,json={'action':'close'}).status_code,404)
        pub.revoke(self.task)
        self.assertEqual(web.get(self.link).status_code,404)
        with patch.object(Publisher,'publish',return_value='https://test.example/work/id') as publish:
            path=self.report+'/public'
            self.assertEqual(self.c.post(path,json={'enable':True}).status_code,403)
            self.local=True
            self.owner='user/other'
            self.assertEqual(self.c.post(path,json={'enable':True}).status_code,404)
            self.owner='user/teacher'
            self.assertEqual(self.c.post(path,json={'enable':True}).status_code,200)
            self.assertEqual(publish.call_count,1)

    def test_browser_publisher_isolation(self):
        self.local=True
        self.owner=None
        a={'X-PyMaster-Publisher':'a'*64}
        b={'X-PyMaster-Publisher':'b'*64}
        item=self.c.post(self.base,json=dict(title='example',problem='write code',rubric='private'),headers=a).json['id']
        path=self.base+'/'+item
        self.assertEqual(self.c.get(self.base).status_code,403)
        self.assertEqual(self.c.get(self.base,headers=b).json['tasks'],[])
        self.assertEqual(self.c.get(path,headers=b).status_code,404)
        self.assertEqual(self.c.post(path,json={'action':'close'},headers=b).status_code,404)
        self.assertEqual(self.c.post(path+'/public',json={'enable':True},headers=b).status_code,404)
        with self.synchronous():
            self.c.post('/work/'+item,json=self.data)
        receipt=self.c.post('/work/'+item,json=dict(token=self.data['token'],read=True)).json
        self.assertNotIn('code',receipt)
        self.assertNotIn('student',receipt)
        self.assertEqual(self.c.get(path,headers=a).json['answers'][0]['code'],self.data['code'])

    def test_diagnostic_and_unavailable_model(self):
        import json
        issue=dict(kind='逻辑错误',line=99,reason='返回首项',fix='记录已见元素',example='[1,2,2]')
        result=feedback(json.dumps(dict(json.loads(self.reply),issues=[issue])), 'print(1)')
        self.assertIsNone(result['issues'][0]['line'])
        self.assertEqual(result['issues'][0]['kind'],'逻辑错误')
        self.reply='unavailable'
        with self.synchronous():
            self.c.post(self.link,json=dict(self.data,code='if True:\nprint(1)'))
        view=self.c.post(self.link,json=dict(token=self.data['token'],read=True)).json
        self.assertEqual(view['status'],'pending')
        self.assertEqual(view['diagnostic']['kind'],'缩进错误')
        self.assertEqual(view['diagnostic']['line'],2)

    def test_reconnect_preserves_only_published_tasks(self):
        from public_homework import Publisher
        from unittest.mock import Mock
        pub=Publisher()
        pub.enabled.update(['one','two'])
        pub.app=Mock()
        stop=Mock()
        stop.wait.side_effect=[False,False,True]
        stop.is_set.return_value=False
        def connect(app):
            pub.child=Mock()
            pub.child.poll.return_value=None
            pub.origin='https://new.example'
            pub.state='online'
        pub.connect=connect
        pub.watch(stop)
        self.assertEqual(pub.url('one'),'https://new.example/work/one')
        self.assertEqual(pub.url('two'),'https://new.example/work/two')
        self.assertEqual(pub.url('private'),'')
        pub.shutdown()
        self.assertFalse(pub.enabled)
