"""Cloud protocol test, entirely in process. Never send a classroom request."""
import secrets
import tempfile
import time
from pathlib import Path
from types import SimpleNamespace
import pytest

pytest.importorskip('sqlalchemy')
pytest.importorskip('fastapi')
from fastapi.testclient import TestClient
from exam_cloud import create_app


def test_cloud_receipt_and_owner():
    with tempfile.TemporaryDirectory() as tmp:
        secret=secrets.token_hex(32)
        app=create_app('sqlite:///'+(Path(tmp)/'exam.db').as_posix(),secret,SimpleNamespace(key=''))
        h={'Authorization':'Bearer '+secret,'X-Exam-Owner':'a'*64}
        spec=dict(title='demo',publish_id='publish-1',questions=[
            dict(kind='判断',text='2+2=4',points=10,rubric='secret-answer',key='A')])
        with TestClient(app) as c:
            base='/homework/tasks'
            tid=c.post(base,headers=h,json=spec).json()['id']
            assert c.post(base,headers=h,json=spec).json()['id']==tid
            link='/work/'+tid
            report=base+'/'+tid
            assert 'secret-answer' not in c.get(link).text
            assert c.get(report).status_code==403
            assert c.get(report,headers={**h,'X-Exam-Owner':'b'*64}).status_code==404
            body=dict(student='s1',token='a'*48,answers=['A'])
            first=c.post(link,json=body).json()['receipt']
            assert c.post(link,json=body).json()['receipt']==first
            assert c.post(link,json=dict(body,answers=['B'])).status_code==409
            for _ in range(60):
                row=c.post(link,json=dict(token=body['token'],read=True)).json()
                if row['status']=='graded':break
                time.sleep(.1)
            assert row['result']['score']==10
            assert len(c.get(report,headers=h).json()['answers'])==1
            assert c.post(report,json={'action':'close'},headers=h).status_code==200
            assert c.post(link,json=dict(body,student='s2',token='b'*48)).status_code==409
