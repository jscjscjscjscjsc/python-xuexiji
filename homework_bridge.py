"""Teacher-only proxy. The desktop browser never receives the stored cloud token."""
import hashlib
import hmac
import json
from pathlib import Path
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from flask import request, jsonify
from classroom import ClassroomError


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None


def register(bp,local,owner):
    def settings():
        url=os.getenv('PYMASTER_HOMEWORK_URL','').rstrip('/')
        key=os.getenv('PYMASTER_HOMEWORK_TOKEN','')
        cfg=Path(os.getenv('LOCALAPPDATA') or Path.home())/'PyMaster'/'exam-cloud.json'
        if local() and not url and cfg.exists():
            state=json.loads(cfg.read_text(encoding='utf8'))
            url=state['url'].rstrip('/')
            key=state['key']
        if not (url and key and local()):
            return None
        parsed=urllib.parse.urlsplit(url)
        if parsed.scheme!='https' and not (parsed.scheme=='http' and parsed.hostname=='127.0.0.1'):
            return None
        if parsed.username or parsed.path or parsed.query or parsed.fragment or not parsed.hostname:
            return None
        return url,key

    @bp.route('/homework/cloud/tasks',methods=['GET','POST'])
    @bp.route('/homework/cloud/tasks/<item>',methods=['GET','POST'])
    def cloud_tasks(item=None):
        config=settings()
        if not config or (item and not re.fullmatch('[A-Za-z0-9_-]{20,60}',item)):
            raise ClassroomError('云端作业服务未连接。',403)
        url,key=config
        publisher=hmac.new(key.encode(),owner().encode(),hashlib.sha256).hexdigest()
        path='/homework/tasks'+('/'+item if item else '')
        body=json.dumps(request.json,ensure_ascii=False).encode() if request.method=='POST' else None
        req=urllib.request.Request(url+path,body,headers={
            'X-Exam-Owner':publisher,'Authorization':'Bearer '+key,'Content-Type':'application/json'})
        try:
            with urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect).open(req,timeout=18) as r:
                data=json.load(r)
                if not isinstance(data,dict):
                    raise ValueError()
                if not item:
                    for task in data.get('tasks',[]):
                        task['public']=url+'/work/'+task['id']
                    if 'id' in data:data['url']=url+'/work/'+data['id']
                    data['cloud']=True
                return jsonify(data)
        except urllib.error.HTTPError as exc:
            if exc.code in (401,403):
                raise ClassroomError('云端教师凭据无效，请核对配置。',403)
            raise ClassroomError('云端未接受请求，请刷新列表核对。',502)
        except (OSError, ValueError):
            raise ClassroomError('未连接到作业服务器，请刷新列表核对发布状态。',503)

    return settings
