"""Temporary HTTPS publication. A separate listener admits only selected exercises."""
import atexit
import queue
import re
import secrets
import shutil
import subprocess
import threading
import time
import urllib.request

from classroom import ClassroomError
from werkzeug.serving import WSGIRequestHandler, make_server


class Quiet(WSGIRequestHandler):
    def log(self, *args):
        pass


class Publisher:
    def __init__(self):
        self.lock = threading.Lock()
        self.server = self.child = None
        self.origin = ''
        self.enabled = set()
        self.active_since=0
        self.verified=0
        self.last_visit=0
        self.state='offline'
        self.monitor=None
        self.check = '/ready-' + secrets.token_hex(18)
        atexit.register(self.shutdown)

    def gateway(self, env, respond):
        path = env.get('PATH_INFO', '')
        method = env.get('REQUEST_METHOD')
        if path == self.check and method == 'GET':
            respond('200 OK', [('Content-Type','text/plain'), ('Cache-Control','no-store')])
            return [self.check.encode()]
        task = path.removeprefix('/work/')
        page = path.startswith('/work/') and task in self.enabled and method in ('GET','HEAD','POST')
        asset = method in ('GET','HEAD') and (
            path == '/static/js/lesson_worker.js')
        if '..' in path or not (page or asset):
            respond('404 Not Found',[('Content-Type','text/plain')])
            return [b'Not found']
        if page:self.last_visit=time.monotonic()
        env['pymaster.public']=True
        env.pop('HTTP_COOKIE',None)
        env['REMOTE_ADDR']='0.0.0.0'
        env['HTTP_HOST']='student.invalid'
        return self.app(env,respond)

    def live(self):
        return self.child is not None and self.child.poll() is None

    def url(self, task):
        if task in self.enabled and self.live() and self.origin and self.state in ('online','unstable'):
            return self.origin+'/work/'+task
        return ''

    def status(self, task):
        if task not in self.enabled:
            return None
        return dict(state=self.state if self.live() or self.state=='failed' else 'recovering',
                    since=self.active_since,verified=self.verified)

    def _disconnect(self):
        self.origin=''
        if self.live():
            self.child.terminate()
            try:
                self.child.wait(3)
            except subprocess.TimeoutExpired:
                self.child.kill()
                self.child.wait(3)
        if self.server:
            self.server.shutdown()
            self.server.server_close()
        self.child=self.server=None

    def _stop(self):
        if self.monitor:
            self.monitor.set()
            self.monitor=None
        self.state='offline'
        self.enabled.clear()
        self._disconnect()

    def shutdown(self):
        with self.lock:
            self._stop()

    def revoke(self, task):
        with self.lock:
            self.enabled.discard(task)
            if not self.enabled:
                self._stop()

    def connect(self, app):
        ssh=shutil.which('ssh')
        if not ssh:
            raise ClassroomError('未找到系统 OpenSSH 客户端，题目已保留。',503)
        self.app=app
        self.server=make_server('127.0.0.1',0,self.gateway,threaded=True,request_handler=Quiet)
        threading.Thread(target=self.server.serve_forever,daemon=True).start()
        cmd=[ssh,'-F','none','-T','-o','BatchMode=yes','-o','IdentityFile=none',
             '-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=10',
             '-o','TCPKeepAlive=yes','-o','ServerAliveInterval=15','-o','ServerAliveCountMax=3','-o','ExitOnForwardFailure=yes',
             '-R',f'80:127.0.0.1:{self.server.server_port}','nokey@localhost.run']
        self.child=subprocess.Popen(cmd,stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        found=queue.Queue()
        def drain(child):
            with child.stdout as stream:
                for line in stream:
                    match=re.search(rb'https://[a-z0-9-]+(?:\.app)?\.lhr\.life(?![.a-z0-9-])',line)
                    if match:
                        found.put(match[0].decode())
            found.put('')
        threading.Thread(target=drain,args=(self.child,),daemon=True).start()
        origin=found.get(timeout=17)
        if not origin:
            raise OSError('SSH unavailable')
        for pause in (0.5,2,4):
            time.sleep(pause)
            if self.probe(origin) and self.live():
                self.origin=origin
                self.state='online'
                self.active_since=self.verified=int(time.time())
                return
        raise OSError('Unreachable')

    def probe(self, origin):
        try:
            req=urllib.request.Request(origin+self.check,headers={
                'User-Agent':'Mozilla/5.0','Cache-Control':'no-cache'})
            with urllib.request.urlopen(req,timeout=7) as r:
                return r.geturl()==req.full_url and r.read(100)==self.check.encode()
        except (OSError,ValueError):
            return False

    def watch(self, stop):
        misses=0
        next_probe=time.monotonic()+60
        attempts=0
        while not stop.wait(4):
            if self.live():
                if time.monotonic()<next_probe:
                    continue
                origin=self.origin
                ok=self.probe(origin)
                if stop.is_set() or origin!=self.origin:
                    continue
                misses=0 if ok else misses+1
                if ok:
                    self.verified=int(time.time())
                    self.state='online'
                    attempts=0
                else:
                    self.state='unstable'
                next_probe=time.monotonic()+(60 if ok else 15)
                # One slow health check must never evict an active class.
                if misses<3 or time.monotonic()-self.last_visit<90:
                    continue
            self.state='recovering'
            if attempts>=4:
                with self.lock:
                    if not stop.is_set():
                        self._disconnect()
                        self.state='failed'
                        self.monitor=None
                return
            if stop.wait((1,6,18,45)[attempts]):
                return
            with self.lock:
                if stop.is_set() or not self.enabled:
                    return
                attempts+=1
                if self.live() and time.monotonic()-self.last_visit<90:
                    attempts-=1
                    self.state='unstable'
                    next_probe=time.monotonic()+15
                    continue
                self._disconnect()
                try:
                    self.connect(self.app)
                    misses=0
                    next_probe=time.monotonic()+60
                except (OSError,SystemExit,queue.Empty,ClassroomError):
                    self._disconnect()

    def publish(self, app, task):
        with self.lock:
            if not self.live():
                if self.monitor:
                    raise ClassroomError('正在重连，请稍后查看公网状态。',503)
                self._disconnect()
                try:
                    self.connect(app)
                except (OSError,SystemExit,queue.Empty,ClassroomError) as e:
                    self._disconnect()
                    self.state='failed'
                    raise ClassroomError('暂时连不上公网。题目已保存，请从列表重试，无需重复创建。',503) from e
            if self.state!='online':
                raise ClassroomError('正在确认公网状态，稍后再发布。',503)
            self.enabled.add(task)
            if not self.monitor:
                self.monitor=threading.Event()
                threading.Thread(target=self.watch,args=(self.monitor,),daemon=True).start()
            return self.url(task)
