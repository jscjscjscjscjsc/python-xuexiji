"""Windows GUI entry for the installed desktop shortcut."""
import ctypes
import os
from pathlib import Path
import sys
import traceback

root=Path(__file__).resolve().parent
os.chdir(root)
try:
    (root/'logs').mkdir(exist_ok=True)
    sys.stdout=sys.stderr=(root/'logs'/'launcher.log').open('a',encoding='utf-8',buffering=1)
    from launch_local import desktop
    desktop('intro')
except (Exception,SystemExit) as error:
    traceback.print_exc()
    ctypes.windll.user32.MessageBoxW(None,str(error)+'\\n详见 logs/launcher.log','PyMaster 启动提示',0x10)
