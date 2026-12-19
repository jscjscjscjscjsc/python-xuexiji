"""Single local PyMaster instance shared by the dashboard and assignments."""
import http.client
import json
import os
from pathlib import Path
import secrets
import socket
import subprocess
import sys
import time
import threading
import webbrowser

HOST = '127.0.0.1'
PORT = 5000


def running(build):
    connection = http.client.HTTPConnection(HOST, PORT, timeout=3)
    try:
        connection.connect()
    except ConnectionRefusedError:
        return False
    try:
        connection.request('GET', '/api/version')
        response = connection.getresponse()
        info = json.loads(response.read(16384)) if response.status == 200 else {}
        return info.get('build') == build and not info.get('server_mode')
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return False
    finally:
        connection.close()


def desktop(page):
    """Start an independent Windows server, or reuse it on repeated double-click."""
    import msvcrt
    root=Path(__file__).resolve().parent
    os.chdir(root)
    logs=root/'logs'
    logs.mkdir(exist_ok=True)
    address=f'http://{HOST}:{PORT}/{page}'
    print('正在检查 PyMaster…',flush=True)
    with (logs/'desktop.lock').open('a+b') as lock:
        lock.seek(0)
        for _ in range(300):
            try:
                msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
                break
            except OSError:
                time.sleep(.15)
        else:
            raise SystemExit('已有启动任务，请检查 logs/desktop.log。')
        child=None
        deadline=time.monotonic()+40
        while time.monotonic()<deadline:
            conn=http.client.HTTPConnection(HOST,PORT,timeout=2)
            try:
                conn.request('GET','/api/version')
                r=conn.getresponse()
                info=json.loads(r.read(16384)) if r.status==200 else {}
                if (not isinstance(info,dict) or not info.get('success') or not info.get('build')
                        or info.get('server_mode') or 'sandbox_layers' not in info):
                    raise SystemExit('5000 端口已被其他服务占用。')
                conn.close()
                conn.request('GET','/'+page)
                r=conn.getresponse()
                html=r.read(1024*1024)
                marker=b'cg-webgl' if page=='intro' else b'PyMaster'
                if r.status==200 and marker in html:
                    break
                raise SystemExit('PyMaster 页面加载失败，请检查 logs/desktop.log。')
            except ConnectionRefusedError:
                if child is None:
                    print('正在后台启动服务…',flush=True)
                    with (logs/'desktop.log').open('ab') as log:
                        child=subprocess.Popen([sys.executable,'-u',str(root/'launch_local.py')],
                            cwd=root,stdin=subprocess.DEVNULL,stdout=log,stderr=log,
                            creationflags=subprocess.CREATE_NO_WINDOW,
                            env=dict(os.environ,PYMASTER_NO_BROWSER='1',PYTHONUTF8='1'))
            except (TimeoutError, ConnectionResetError, http.client.HTTPException):
                pass
            except ValueError:
                raise SystemExit('5000 端口响应异常，请检查占用程序。')
            finally:
                conn.close()
            if child and child.poll() is not None:
                raise SystemExit('启动失败，请检查 logs/desktop.log。')
            time.sleep(.2)
        else:
            raise SystemExit('本机服务未在 40 秒内就绪，请查看 logs/desktop.log。')
    print('PyMaster 已就绪  '+address,flush=True)
    if page!='intro':
        os.startfile(address)
        return
    launch=secrets.token_hex(16)
    url=address+'?launch='+launch
    def played(seconds):
        end=time.monotonic()+seconds
        while time.monotonic()<end:
            time.sleep(.45)
            conn=http.client.HTTPConnection(HOST,PORT,timeout=1)
            try:
                conn.request('GET','/intro/playing/'+launch)
                response=conn.getresponse()
                response.read()
                if response.status==204:
                    return True
            except (OSError,http.client.HTTPException):
                pass
            finally:
                conn.close()
        return False
    try:
        os.startfile(url)
        if played(9):
            return
    except OSError:
        pass
    for root_var in ('ProgramFiles(x86)','ProgramFiles','LOCALAPPDATA'):
        if not os.getenv(root_var):
            continue
        for relative in ('Microsoft/Edge/Application/msedge.exe','Google/Chrome/Application/chrome.exe'):
            browser=Path(os.environ[root_var])/relative
            if not browser.is_file():
                continue
            try:
                subprocess.Popen([str(browser),'--new-window',url],stdin=subprocess.DEVNULL,
                                 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
                if played(14):
                    return
            except OSError:
                continue
    raise SystemExit('浏览器没有确认播放开场动画。请检查浏览器是否被阻止启动。')


def install_playback_check(app):
    from collections import deque
    from flask import request
    recent=deque(maxlen=32)

    @app.route('/intro/playing/<launch>',methods=['GET','POST'])
    def playing(launch):
        if (request.remote_addr!='127.0.0.1' or len(launch)!=32 or
                any(c not in '0123456789abcdef' for c in launch)):
            return '',404
        if request.method=='POST':
            recent.append(launch)
        return '',204 if launch in recent else 202,{'Cache-Control':'no-store'}


def main(app=None, build=None):
    os.chdir(Path(__file__).resolve().parent)
    if app is None:
        from app import app, BUILD_TAG
        build = BUILD_TAG
    from werkzeug.serving import make_server
    page = 'homework' if os.getenv('PYMASTER_HOMEWORK_START') == '1' else 'intro'
    address = f'http://{HOST}:{PORT}/{page}'
    show = os.getenv('PYMASTER_NO_BROWSER') != '1'
    with socket.socket() as probe:
        probe.settimeout(1)
        busy = probe.connect_ex((HOST, PORT)) == 0
    if busy:
        if not running(build):
            raise SystemExit('5000 端口正在运行旧版本或其他服务。请先关闭旧服务，再启动 PyMaster。')
        print('PyMaster 已启动  |  '+address, flush=True)
        if show:
            webbrowser.open(address)
        return
    app.config['PORTABLE_OFFLINE'] = True
    install_playback_check(app)
    server = make_server(HOST, PORT, app, threaded=True)
    print('PyMaster  |  '+address+'  |  Ctrl+C to exit', flush=True)
    if show:
        threading.Timer(.4,lambda: webbrowser.open(address)).start()
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__ == '__main__':
    if '--desktop' in sys.argv:
        desktop('homework' if '--homework' in sys.argv else 'intro')
    else:
        main()
