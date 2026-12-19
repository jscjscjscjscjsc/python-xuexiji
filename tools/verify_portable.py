"""Smoke-test only the extracted release. Never contacts a running desktop or a teacher's service."""
import hashlib
import os
from pathlib import Path
import subprocess
import tempfile
import zipfile

DIST=Path(__file__).resolve().parents[1]/'dist'
check="""
import app, langchain, langgraph, pypdf, edge_tts
import launch_local
from pathlib import Path
assert app.BUILD_TAG == Path('VERSION').read_text().strip()
app.app.config['PORTABLE_OFFLINE']=True
launch_local.install_playback_check(app.app)
c=app.app.test_client()
assert 'cg-webgl' in c.get('/intro').text
assert c.post('/intro/playing/'+'1'*32).status_code == 204
assert c.get('/intro/done').location=='/dashboard'
assert '/static/js/volume.js' in c.get('/dashboard').text
assert 'id="publish"' in c.get('/homework').text
assert c.get('/chapter/216').status_code==200
assert 'data-cloud="1"' not in c.get('/homework').text
print('Extracted application smoke test passed')
"""

def verify():
    with tempfile.TemporaryDirectory() as td:
        for line in (DIST/'SHA256SUMS.txt').read_text().splitlines():
            expected,name=line.split()
            path=DIST/name
            assert hashlib.sha256(path.read_bytes()).hexdigest()==expected
            with zipfile.ZipFile(path) as z:
                assert not z.testzip()
                for n in z.namelist():
                    if n == 'PyMaster/runtime/python/Lib/site-packages/certifi/cacert.pem':
                        ca=z.read(n)
                        assert b'-----BEGIN CERTIFICATE-----' in ca and b'PRIVATE KEY' not in ca
                        continue
                    assert Path(n).suffix.lower() not in {'.sqlite3','.db','.pem','.key','.pfx','.p12'}, n
                    assert Path(n).name.lower() not in {'.env','users.json','exam-cloud.json','service.json'}, n
                if 'Windows' in name:
                    assert b'--desktop' in z.read('PyMaster/0-启动PyMaster.bat')
                    z.extractall(td)
        root=Path(td)/'PyMaster'
        env={k:v for k,v in os.environ.items() if not k.startswith(('PYMASTER_', 'ARK_', 'GH_', 'GITHUB_'))}
        env.update(PYMASTER_DATA_DIR=str(Path(td)/'test-data'),LOCALAPPDATA=td,PYMASTER_NO_BROWSER='1',PYTHONUTF8='1')
        subprocess.run([root/'runtime/python/python.exe','-c',check],cwd=root,check=True,env=env,timeout=70)


if __name__=='__main__':
    verify()
