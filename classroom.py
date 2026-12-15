"""Classrooms, server-owned quiz drafts, and authenticated grading."""
import json
import secrets
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

from flask import Blueprint, jsonify, request


def clean_text(value, limit):
    return value.strip()[:limit] if isinstance(value, str) else ''


def json_object(value):
    if not isinstance(value, str) or len(value) > 24000:
        raise ValueError('模型没有返回有效内容。')
    value = value.strip()
    fence = chr(96) * 3
    if value.startswith(fence) and value.endswith(fence):
        value = value.split('\n', 1)[-1][:-3].strip()
    data = json.loads(value)
    if not isinstance(data, dict):
        raise ValueError('模型返回格式有误。')
    return data


def clean_quiz(data):
    if not isinstance(data, dict):
        raise ValueError('题目格式有误。')
    kind = data.get('kind')
    stem = clean_text(data.get('stem'), 1300)
    explanation = clean_text(data.get('explanation'), 1000)
    if not stem or kind not in ('choice', 'short'):
        raise ValueError('题目缺少题干或题型。')
    result = {'kind': kind, 'stem': stem, 'explanation': explanation}
    if kind == 'choice':
        raw = data.get('choices')
        choices = [clean_text(item, 240) for item in raw[:5]] if isinstance(raw, list) else []
        correct = data.get('correct')
        if not 2 <= len(choices) <= 5 or not all(choices) or len(set(choices)) != len(choices):
            raise ValueError('选择题需要 2 至 5 个不同选项。')
        if type(correct) is not int or not 0 <= correct < len(choices):
            raise ValueError('选择题缺少正确选项。')
        result.update(choices=choices, correct=correct)
    else:
        reference = clean_text(data.get('reference'), 1800)
        if not reference:
            raise ValueError('简答题缺少参考答案。')
        result.update(reference=reference)
    return result


def public_quiz(quiz):
    return {key: quiz[key] for key in ('kind', 'stem', 'choices') if key in quiz}


class ClassroomError(Exception):
    def __init__(self, message, status=400):
        self.status = status
        super().__init__(message)


class Classroom:
    def __init__(self, data_dir):
        self.path = Path(data_dir) / 'classrooms.sqlite3'

    def initialize(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as db:
            db.executescript('''
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS rooms (
                    id TEXT PRIMARY KEY, code TEXT UNIQUE NOT NULL, owner TEXT NOT NULL,
                    title TEXT NOT NULL, created INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS members (
                    room TEXT NOT NULL REFERENCES rooms(id), student TEXT NOT NULL, joined INTEGER NOT NULL,
                    PRIMARY KEY(room, student)
                );
                CREATE TABLE IF NOT EXISTS drafts (
                    id TEXT PRIMARY KEY, owner TEXT NOT NULL, quiz TEXT NOT NULL, created INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS assignments (
                    id TEXT PRIMARY KEY, room TEXT NOT NULL REFERENCES rooms(id),
                    draft TEXT NOT NULL REFERENCES drafts(id), quiz TEXT NOT NULL, created INTEGER NOT NULL,
                    UNIQUE(room, draft)
                );
                CREATE TABLE IF NOT EXISTS submissions (
                    assignment TEXT NOT NULL REFERENCES assignments(id), student TEXT NOT NULL,
                    answer TEXT NOT NULL, status TEXT NOT NULL, score INTEGER, feedback TEXT,
                    updated INTEGER NOT NULL, worker TEXT, PRIMARY KEY(assignment, student)
                );
                CREATE INDEX IF NOT EXISTS room_owner ON rooms(owner);
                CREATE INDEX IF NOT EXISTS student_rooms ON members(student);
                CREATE INDEX IF NOT EXISTS room_assignments ON assignments(room,created);
            ''')
        return self

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=6)
        try:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            with db:
                yield db
        finally:
            db.close()

    def new_room(self, owner, title):
        title = clean_text(title, 65)
        if not title:
            raise ClassroomError('请输入课堂名称。')
        room = secrets.token_hex(12)
        alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
        with self.connection() as db:
            for _ in range(5):
                code = ''.join(secrets.choice(alphabet) for _ in range(8))
                cursor = db.execute('INSERT OR IGNORE INTO rooms VALUES(?,?,?,?,?)',
                                    (room, code, owner, title, int(time.time())))
                if cursor.rowcount:
                    return {'id': room, 'code': code, 'title': title, 'role': 'teacher'}
        raise ClassroomError('创建课堂失败，请重试。', 503)

    def join(self, student, code):
        code = clean_text(code, 12).upper()
        with self.connection() as db:
            room = db.execute('SELECT id,title FROM rooms WHERE code=?', (code,)).fetchone()
            if not room:
                raise ClassroomError('课堂邀请码不存在。', 404)
            db.execute('INSERT OR IGNORE INTO members VALUES(?,?,?)',
                       (room['id'], student, int(time.time())))
            return dict(room)

    def rooms(self, student, owner):
        with self.connection() as db:
            rows = db.execute('''
                SELECT r.id, r.title, r.code, 'teacher' AS role, 0 AS pending, r.created
                FROM rooms r WHERE r.owner=?
                UNION ALL
                SELECT r.id, r.title, NULL, 'student',
                    (SELECT count(*) FROM assignments a LEFT JOIN submissions s
                        ON a.id=s.assignment AND s.student=m.student WHERE a.room=m.room
                        AND (s.assignment IS NULL OR s.status<>'graded')), r.created
                FROM members m JOIN rooms r ON m.room=r.id
                WHERE m.student=? AND r.owner<>? ORDER BY created DESC
            ''', (owner, student, owner or '')).fetchall()
            return [dict(row) for row in rows]

    def _room(self, db, room, student, owner):
        record = db.execute('SELECT * FROM rooms WHERE id=?', (room,)).fetchone()
        if record and owner and record['owner'] == owner:
            return record, 'teacher'
        if record and student and db.execute('SELECT 1 FROM members WHERE room=? AND student=?',
                                             (room, student)).fetchone():
            return record, 'student'
        raise ClassroomError('课堂不存在或你还没有加入。', 404)

    def room(self, room, student, owner):
        with self.connection() as db:
            record, role = self._room(db, room, student, owner)
            info = {'id': room, 'title': record['title'], 'role': role}
            if role == 'teacher':
                info['code'] = record['code']
                info['members'] = db.execute('SELECT count(*) FROM members WHERE room=?', (room,)).fetchone()[0]
                rows = db.execute('''
                    SELECT a.*,
                      (SELECT count(*) FROM submissions WHERE assignment=a.id) AS submitted,
                      (SELECT count(*) FROM submissions WHERE assignment=a.id AND status='graded') AS graded,
                      (SELECT round(avg(score),1) FROM submissions WHERE assignment=a.id AND status='graded') AS average
                    FROM assignments a WHERE a.room=? ORDER BY a.created DESC, a.rowid DESC
                ''', (room,)).fetchall()
                info['assignments'] = [
                    {'id': r['id'], 'quiz': public_quiz(json.loads(r['quiz'])), 'created': r['created'],
                     'submitted': r['submitted'], 'graded': r['graded'], 'average': r['average']} for r in rows
                ]
            else:
                rows = db.execute('''SELECT a.*, s.status,s.score,s.feedback,s.answer,s.updated AS updated FROM assignments a
                    LEFT JOIN submissions s ON a.id=s.assignment AND s.student=?
                    WHERE a.room=? ORDER BY a.created DESC, a.rowid DESC''', (student, room)).fetchall()
                info['assignments'] = [
                    {'id': r['id'], 'quiz': public_quiz(json.loads(r['quiz'])), 'created': r['created'],
                     'submission': self.submission_view(r)} for r in rows
                ]
            return info

    def draft(self, owner, quiz):
        draft = secrets.token_hex(16)
        with self.connection() as db:
            db.execute('INSERT INTO drafts VALUES(?,?,?,?)',
                       (draft, owner, json.dumps(quiz, ensure_ascii=False), int(time.time())))
        return draft

    def publish(self, owner, draft, room):
        with self.connection() as db:
            self._room(db, room, '', owner)
            record = db.execute('SELECT quiz FROM drafts WHERE id=? AND owner=?', (draft, owner)).fetchone()
            if not record:
                raise ClassroomError('这道草稿不存在或不属于你。', 404)
            item = secrets.token_hex(16)
            db.execute('INSERT OR IGNORE INTO assignments VALUES(?,?,?,?,?)',
                       (item, room, draft, record['quiz'], int(time.time())))
            row = db.execute('SELECT id FROM assignments WHERE room=? AND draft=?', (room, draft)).fetchone()
            return row['id']

    def report(self, owner, room, item):
        with self.connection() as db:
            self._room(db, room, '', owner)
            if not db.execute('SELECT 1 FROM assignments WHERE id=? AND room=?', (item, room)).fetchone():
                raise ClassroomError('没有这道作业。', 404)
            rows = db.execute('''SELECT student, answer, status, score, feedback, updated
                                  FROM submissions WHERE assignment=? ORDER BY updated DESC''', (item,)).fetchall()
            return [dict(r) for r in rows]

    @staticmethod
    def submission_view(row):
        if not row or not row['status']:
            return None
        record = {key: row[key] for key in ('status', 'answer', 'score', 'feedback')}
        if row['status'] == 'grading' and int(time.time()) - row['updated'] >= 125:
            record.update(status='pending', feedback='作答已保存，AI 批改暂未完成，可以重试。')
        return record

    def submit(self, student, item, answer, grade):
        now = int(time.time())
        worker = secrets.token_hex(8)
        with self.connection() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('''SELECT a.quiz FROM assignments a JOIN members m
                ON m.room=a.room WHERE a.id=? AND m.student=?''', (item, student)).fetchone()
            if not row:
                raise ClassroomError('作业不存在或你还没有加入课堂。', 404)
            quiz = json.loads(row['quiz'])
            prior = db.execute('SELECT * FROM submissions WHERE assignment=? AND student=?',
                               (item, student)).fetchone()
            if prior and (prior['status'] == 'graded' or (prior['status'] == 'grading' and now - prior['updated'] < 125)):
                return self.submission_view(prior)
            if prior:
                answer = prior['answer']
            elif quiz['kind'] == 'choice':
                if type(answer) is not int or not 0 <= answer < len(quiz['choices']):
                    raise ClassroomError('请先选择一个选项。')
                answer = str(answer)
            else:
                answer = clean_text(answer, 4000)
                if not answer:
                    raise ClassroomError('请先填写答案。')
            if quiz['kind'] == 'choice':
                correct = int(answer) == quiz['correct']
                score = 100 if correct else 0
                status = 'graded'
                feedback = ('回答正确。' if correct else '未选中正确选项。') + quiz['explanation']
            else:
                status, score, feedback = 'grading', None, ''
            db.execute('''INSERT INTO submissions VALUES(?,?,?,?,?,?,?,?)
                ON CONFLICT(assignment,student) DO UPDATE SET status=excluded.status,
                score=excluded.score, feedback=excluded.feedback, updated=excluded.updated, worker=excluded.worker''',
                       (item, student, answer, status, score, feedback, now, worker))
        if status == 'grading':
            try:
                score, feedback = grade(quiz, answer)
                status = 'graded'
            except (ValueError, ClassroomError):
                status, score, feedback = 'pending', None, '作答已保存，AI 暂时无法批改，可以重试。'
            with self.connection() as db:
                db.execute('''UPDATE submissions SET status=?,score=?,feedback=?,updated=?,worker=NULL
                             WHERE assignment=? AND student=? AND worker=?''',
                           (status, score, feedback, int(time.time()), item, student, worker))
                return self.submission_view(db.execute('SELECT * FROM submissions WHERE assignment=? AND student=?',
                                                       (item, student)).fetchone())
        return {'answer': answer, 'status': status, 'score': score, 'feedback': feedback}


def make_blueprint(store, student_identity, teacher_identity, grade, ready):
    routes = Blueprint('classrooms', __name__, url_prefix='/api/classrooms')

    @routes.errorhandler(ClassroomError)
    def error(exc):
        return jsonify(error=str(exc)), exc.status

    @routes.before_request
    def check_session():
        if request.method == 'POST' and (not request.is_json or (request.content_length or 0) > 20_000):
            raise ClassroomError('请提交有效的课堂数据。')
        if not (student_identity() or teacher_identity()):
            raise ClassroomError('请先登录 PyMaster 账号。', 401)
        if not ready():
            raise ClassroomError('课堂服务暂时无法连接。', 503)

    def teacher():
        owner = teacher_identity()
        if not owner:
            raise ClassroomError('当前账号没有讲师权限。', 403)
        return owner

    def student():
        username = student_identity()
        if not username:
            raise ClassroomError('请先登录学员账号。', 401)
        return username

    def payload():
        data = request.get_json(silent=True)
        return data if isinstance(data, dict) else {}

    @routes.get('')
    def list_rooms():
        return jsonify(rooms=store.rooms(student_identity(), teacher_identity()), lecturer=bool(teacher_identity()))

    @routes.post('')
    def create_room():
        return jsonify(room=store.new_room(teacher(), payload().get('title'))), 201

    @routes.post('/join')
    def join_room():
        return jsonify(room=store.join(student(), payload().get('code')))

    @routes.get('/<room>')
    def get_room(room):
        return jsonify(room=store.room(room, student_identity(), teacher_identity()))

    @routes.post('/<room>/publish')
    def publish_question(room):
        draft = clean_text(payload().get('draft'), 32)
        return jsonify(assignment=store.publish(teacher(), draft, room)), 201

    @routes.get('/<room>/assignments/<item>/report')
    def report(room, item):
        return jsonify(submissions=store.report(teacher(), room, item))

    @routes.post('/assignments/<item>/submit')
    def submit_question(item):
        return jsonify(submission=store.submit(student(), item, payload().get('answer'), grade))

    return routes

