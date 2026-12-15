"""Local-only launcher for the portable build; never stops another application."""
import os
import threading
import webbrowser
from pathlib import Path
os.chdir(Path(__file__).resolve().parent)
os.environ['PYTHONUTF8']='1'
from werkzeug.serving import make_server
from app import app


def main():
    app.config['PORTABLE_OFFLINE']=True
    try:
        server=make_server('127.0.0.1',5000,app,threaded=True)
    except (SystemExit,OSError):
        server=make_server('127.0.0.1',0,app,threaded=True)
    address=f'http://127.0.0.1:{server.server_port}/dashboard'
    print('PyMaster  |  '+address+'  |  Ctrl+C to exit',flush=True)
    if os.getenv('PYMASTER_NO_BROWSER')!='1':
        threading.Timer(.4,lambda:webbrowser.open(address)).start()
    try:
        server.serve_forever()
    finally:
        server.server_close()


if __name__=='__main__':
    main()
