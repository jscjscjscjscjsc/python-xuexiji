import io
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from flask import Flask

import academy


class TestModel:
    __test__ = False
    key = 'unit'
    def __init__(self):
        self.wait = threading.Event()
        self.events_sent = 0

    def events(self, messages, max_tokens):
        self.events_sent += 1
        if messages[0]['content'] == academy.PLAN:
            points = [dict(title=t, term='Integer', video='整数') for t in ['第一节','第二节']]
            yield dict(type='delta', text=json.dumps(dict(title='入门',goal='练习',chapters=[dict(title='数字',points=points)])))
        else:
            yield dict(type='delta',text='逐步讲解'*50)
            if self.events_sent == 3:
                self.wait.wait(timeout=3)
            page=json.loads((Path(__file__).parents[1]/'static/img/studio/wave.json').read_text(encoding='utf8'))['pages'][0]
            page.update(practice='练习',pitfall='误区')
            yield dict(type='delta',text='@@@'+json.dumps(page))


class CourseTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.model=TestModel()
        self.app=Flask(__name__)
        self.app.secret_key='local test'
        self.app.register_blueprint(academy.make_routes(tmp.name,lambda:self.model,lambda u:True,lambda u:None))
        self.c=self.app.test_client()
        self.url='/api/academy/books'

    def wait_for(self,check):
        for _ in range(60):
            book=self.c.get(self.url).json['books'][0]
            if check(book):return book
            time.sleep(.04)
        self.fail('missing expected state')

    def test_stream_pause_resume_isolation(self):
        bid=self.c.post(self.url,json=dict(topic='课程',profile='初学',size='mini')).json['id']
        url=self.url+'/'+bid
        self.assertEqual(self.app.test_client().get(url+'/stream').status_code,404)
        self.assertEqual(self.app.test_client().post(url,json=dict(cmd='pause')).status_code,404)
        b=self.wait_for(lambda b:b['pages'] and b['pages'][0])
        self.assertIsNone(b['pages'][1])
        self.assertEqual(b['status'],'running')
        self.c.post(url,json=dict(cmd='pause'))
        self.model.wait.set()
        b=self.wait_for(lambda b:b['status']=='paused')
        self.assertIsNotNone(b['pages'][0])
        self.assertEqual(self.c.post(url,json=dict(cmd='resume')).status_code,200)
        b=self.wait_for(lambda b:b['status']=='done')
        self.assertEqual(len(b['pages']),2)
        self.assertNotIn('material',b)
        self.assertIn('data: ',self.c.get(url+'/stream').text)

    def test_bad_outline_and_empty_request(self):
        with self.assertRaises(ValueError):
            academy.outline('{"chapters":[]}',3,3)
        self.assertEqual(self.c.post(self.url,json={}).status_code,400)

    def test_import_text(self):
        r=self.c.post('/api/academy/extract',data={'file':(io.BytesIO(b'example'),'lesson.md')})
        self.assertEqual(r.json['text'],'example')

    def test_retired_home(self):
        import app
        c=app.app.test_client()
        for path in ['/dashboard','/dashboard?classic=1']:
            html=c.get(path).text
            self.assertIn('campus.js',html)
            self.assertNotIn('guga_workbench',html)
            self.assertNotIn('咕嘎工作台',html)
