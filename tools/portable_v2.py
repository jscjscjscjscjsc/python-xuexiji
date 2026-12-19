"""Build only from a reviewed Git tree plus a clean Python distribution and pinned wheels.
Usage: py -3.12 tools/portable_v2.py HEAD
"""
from pathlib import Path
import hashlib, subprocess, sys, io, zipfile

ROOT=Path(__file__).resolve().parents[1]
DIST=ROOT/'dist'
EMBED=DIST/'agent-v2-libs'
PYZIP=ROOT/'runtime/python-embed.zip'
SKIP={'__pycache__','.env','users.json','ai_cache.json','access.db','whitelist.json','.secret_key','classrooms.sqlite3','academy.sqlite3','daily_usage.json','direct_url.json'}
START=b'@echo off\r\ncd /d "%~dp0"\r\nset PYTHONUTF8=1\r\n"runtime\\python\\python.exe" launch_local.py --desktop\r\nif errorlevel 1 pause\r\n'
def add(out,name,content):
    assert not set(Path(name).parts)&SKIP
    out.writestr('PyMaster/'+name,content)

def build(ref):
    DIST.mkdir(exist_ok=True)
    files=subprocess.check_output(['git','archive','--format=zip',ref,'--','.',':(exclude)docs/**'],cwd=ROOT)
    source=DIST/'PyMaster-source.zip'
    portable=DIST/'PyMaster-Windows-x64.zip'
    with zipfile.ZipFile(io.BytesIO(files)) as git,zipfile.ZipFile(source,'w',zipfile.ZIP_DEFLATED) as src,zipfile.ZipFile(portable,'w',zipfile.ZIP_DEFLATED) as win:
        for p in git.namelist():
            if p.endswith('/'):continue
            content=git.read(p)
            add(src,p,content)
            if p.startswith(('tools/','tests/','deploy/','.github/')) or p.endswith(('.bat','.sh')):continue
            if '/' not in p and not p.endswith(('.py','.pyw','.json','.txt')) and p not in ('README.md','LICENSE','VERSION'):continue
            add(win,p,content)
        commit=subprocess.check_output(['git','rev-parse',ref+'^{commit}'],cwd=ROOT).strip()
        for archive in (src,win):
            add(archive,'REVISION.txt',commit+b'\n')
        add(win,'0-启动PyMaster.bat',START)
        assert hashlib.sha256(PYZIP.read_bytes()).hexdigest()=='4acbed6dd1c744b0376e3b1cf57ce906f9dc9e95e68824584c8099a63025a3c3'
        with zipfile.ZipFile(PYZIP) as z:
            for p in z.namelist():
                if p.endswith(('._pth','/')):continue
                add(win,'runtime/python/'+p,z.read(p))
        add(win,'runtime/python/python312._pth',b'python312.zip\n.\nLib\\site-packages\n..\\..\n')
        assert (EMBED/'langchain').exists()
        for f in sorted(EMBED.rglob('*')):
            parts=f.relative_to(EMBED).parts
            if not f.is_file() or parts[0]=='bin' or set(parts)&SKIP or f.suffix in ('.pyc','.exe','.bat','.pth'):continue
            add(win,'runtime/python/Lib/site-packages/'+f.relative_to(EMBED).as_posix(),f.read_bytes())
    lines=[]
    for f in [source,portable]:
        with zipfile.ZipFile(f) as z:
            assert not z.testzip()
            assert 'PyMaster/static/vendor/pyodide/python_stdlib.zip' in z.namelist()
            assert not any('docs/' in n[:16] for n in z.namelist())
        lines.append(hashlib.sha256(f.read_bytes()).hexdigest()+'  '+f.name)
        print(f.name,f.stat().st_size,lines[-1][:16])
    (DIST/'SHA256SUMS.txt').write_text('\n'.join(lines)+'\n',encoding='ascii')
if __name__=='__main__':build(sys.argv[1] if len(sys.argv)>1 else 'HEAD')
