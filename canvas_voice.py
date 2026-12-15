"""Private, on-device Mandarin narration for teaching canvas frames."""
from functools import lru_cache
from io import BytesIO
import os
import subprocess
import sys
from pathlib import Path
import re
from threading import Lock
import wave

from flask import Response, jsonify, request

_lock = Lock()
_ROOT = Path(__file__).resolve().parent / 'runtime' / 'voice'


@lru_cache(maxsize=1)
def _engine():
    import sherpa_onnx as so
    local = os.environ.get('PYMASTER_SERVER_MODE','').lower() not in ('1','true','yes','on')
    preset = 'xiaoya' if local and (_ROOT/'vits-piper-zh_CN-xiao_ya-medium-int8'/'zh_CN-xiao_ya-medium.onnx').exists() else 'aishell'
    name = os.environ.get('PYMASTER_CANVAS_VOICE',preset)
    if name == 'xiaoya':
        directory, model, speaker = 'vits-piper-zh_CN-xiao_ya-medium-int8','zh_CN-xiao_ya-medium.onnx',0
    else:
        directory, model, speaker = 'vits-icefall-zh-aishell3','model.onnx',3
    # The native FST reader on Windows cannot open non-ASCII absolute paths.
    path = Path(os.path.relpath(_ROOT / directory))
    vits = so.OfflineTtsVitsModelConfig(model=str(path/model),tokens=str(path/'tokens.txt'),
                                        lexicon=str(path/'lexicon.txt'))
    cfg = so.OfflineTtsModelConfig(vits=vits,num_threads=2)
    engine = so.OfflineTts(so.OfflineTtsConfig(model=cfg,rule_fsts=str(path/'number.fst')))
    return engine,speaker


def _render(text):
    import numpy as np
    engine, speaker = _engine()
    audio = engine.generate(text,sid=speaker,speed=1.0)
    samples = np.asarray(audio.samples)
    if samples.size < 500 or not np.isfinite(samples).all() or np.max(np.abs(samples)) < .001:
        raise ValueError('silent output')
    output=BytesIO()
    with wave.open(output,'wb') as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(audio.sample_rate)
        wav.writeframes((np.clip(samples,-1,1)*32767).astype('<i2').tobytes())
    return output.getvalue()


@lru_cache(maxsize=48)
def synthesize(text):
    # Isolate native ONNX DLLs from other Python environments and bound hung inference.
    python = _ROOT.parent/'python'/'python.exe'
    proc = subprocess.run([str(python if python.exists() else sys.executable),str(Path(__file__).resolve())],
                          input=text.encode('utf8'),capture_output=True,timeout=7,
                          cwd=str(_ROOT.parent.parent),creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if proc.returncode or not proc.stdout.startswith(b'RIFF') or len(proc.stdout)<1000:
        raise ValueError('No valid local speech')
    return proc.stdout


if __name__ == '__main__':
    sys.stdout.buffer.write(_render(sys.stdin.buffer.read().decode('utf8')))


def speak():
    if not request.is_json or (request.content_length or 0)>4096:
        return jsonify(error='无效的讲解内容'),400
    data=request.get_json(silent=True)
    text=data.get('text') if isinstance(data,dict) else ''
    if not isinstance(text,str) or not 1<=len(text.strip())<=320:
        return jsonify(error='讲解长度超限'),400
    text=re.sub(r'[-−](?=\d)','负',text.strip())
    text=re.sub(r'(\d{6,})',lambda m:' '.join(m[0][:16]),text)
    if not _lock.acquire(timeout=4):
        return jsonify(error='语音引擎忙'),503
    try:
        return Response(synthesize(text),mimetype='audio/wav',headers={'Cache-Control':'private, no-store'})
    except Exception:
        return jsonify(error='本机语音暂不可用'),503
    finally:
        _lock.release()