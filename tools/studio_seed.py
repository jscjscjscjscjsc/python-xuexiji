"""Generate the three starter volumes once, using configured PyMaster AI."""
import sys,json
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
from app import app
for key,topic in [('mind','神经网络入门，如何识别手写数字，从像素到分类，给出数字例子'),('orbit','行星为什么不会掉进太阳，讲清轨道与万有引力，用地球举例'),('wave','用正弦波看懂声音的频率、振幅与叠加，例子有数字和图形')]:
    path=Path('static/img/studio')/(key+'.json')
    if path.exists(): continue
    res=app.test_client().post('/api/studio',json=dict(profile='零基础，喜欢直观图解，15分钟',topic=topic))
    print(key,res.status_code,flush=True)
    if res.status_code==200:
        path.write_text(json.dumps(res.json,ensure_ascii=False,indent=2),encoding='utf8')