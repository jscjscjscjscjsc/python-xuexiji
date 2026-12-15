"""安全闸门自测：确认公网部署时系统级操作被拦、正常教学代码放行。

闸门分两层，这个脚本两层都测：
  · 静态层（check_source）：拦明确的系统级操作；
  · 运行时层（install_file_guard / install_fs_guard / child_env）：
    学生代码即使绕过了静态检查，读写范围与可用的秘密也被卡住。

单独一个脚本，不进 test_platform.py —— 后面那个是平台功能自测，
这个是部署安全边界，两者关注点不同，混在一起容易在改功能时误删。

用法：
    python tools/test_sandbox.py
"""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

# 直接进程内测闸门本身（比走 HTTP 快，也不依赖服务器起没起）
os.environ['PYMASTER_SAFE_MODE'] = '1'
import sandbox_guard as sg  # noqa: E402

PASS, FAIL = [], []


def check(name, ok, detail=''):
    (PASS if ok else FAIL).append(name)
    print(('  ✓ ' if ok else '  ✗ ') + name + (f'   {detail}' if detail and not ok else ''))


# （代码, 是否应当放行, 说明）
#
# 写文件 / os.remove 这两类现在**静态层放行、运行时按目录范围卡**：
# 课程第 9 章就是教 with open 写文件、题目还明确要求用 os.remove 清理，
# 静态按名字一拦，那道题在公网版就永远做不了。所以它们的边界改由
# 运行时守卫保证（见下面「运行时」一节）—— 静态层只留真正的系统级操作。
CASES = [
    # 必须拦
    ('import subprocess', False, '起子进程'),
    ('import os\nos.system("dir")', False, 'os.system'),
    ('import os\nos.spawnv(0, "cmd", ["cmd"])', False, 'os.spawnv 起进程'),
    ('import os\nos.startfile("x.bat")', False, 'os.startfile 起进程'),
    ('import os as o\no.system("whoami")', False, 'import 别名绕过'),
    ('import os\nos.link("a", "b")', False, '硬链接（可绕目录守卫）'),
    ('import os\nos.symlink("a", "b")', False, '软链接（可绕目录守卫）'),
    ('import os\nos.truncate("x", 0)', False, '截断文件'),
    ('import os\nfd = os.open("a", os.O_RDONLY)\nprint(os.read(fd, 10))', False, 'os.open 裸 fd 读取'),
    ('import os\nos.write(1, b"x")', False, 'os.write 裸 fd 写入'),
    ('import io\nprint(io.open_code("a").read(10))', False, 'io.open_code 读取'),
    ('import socket', False, '网络 socket'),
    ('import requests', False, '网络库'),
    ('import urllib.request', False, 'urllib'),
    ('import ctypes', False, '底层句柄'),
    ('import shutil\nshutil.rmtree("/tmp")', False, '删目录'),
    ('import pickle', False, '反序列化'),
    ('eval("1+1")', False, 'eval'),
    ('exec("a=1")', False, 'exec'),
    ('__import__("os")', False, '动态导入'),
    ('import os\nos.listdir("/")', False, '列目录'),
    ('import sqlite3\nsqlite3.connect("/x.db")', False, 'sqlite3 自开文件'),
    # 必须放行（课程内容，误伤会直接影响学生做题）
    ('print(1+1)', True, '最基本输出'),
    ('s = "PyMaster2026"\nprint(s[::-1])', True, '字符串切片'),
    ('import math\nprint(math.sqrt(16))', True, 'math'),
    ('import random\nprint(random.randint(1,6))', True, 'random'),
    ('import json\nprint(json.dumps({"a":1}))', True, 'json'),
    ('n = int(input())\nprint(n*2)', True, 'input（有测试输入框）'),
    ('open("data.txt").read()', True, '只读打开'),
    ('open("notes.txt","w").write("第一行")', True, '写文件（运行时限范围）'),
    ('open("notes.txt","a").write("追加")', True, '追加写（运行时限范围）'),
    ('import os\nos.remove("notes.txt")', True, 'os.remove（运行时限范围）'),
    ('lst = [3,1,2]\nlst.sort()\nprint(lst)', True, 'list.sort'),
    ('lst = [1]\nlst.remove(1)', True, 'list.remove（方法名撞黑名单）'),
    ('d = {"a":1}\nprint(d.get("a"))', True, 'dict.get'),
    ('import os\nprint(os.name)', True, 'os.name 只读判断'),
    ('import os\nprint(os.getcwd())', True, 'os.getcwd 只读判断'),
    ('f = open("o.txt","w")\nf.write("abc")\nf.close()\nprint(open("o.txt").read())',
     True, '文件对象的 write/read（别被裸 fd 规则误伤）'),
    ('print(open("chain.txt","w").write("hi"))', True, 'open(...).write 链式调用'),
]

# 运行时守卫：真正执行学生代码的子进程里，这些行为的结果。
# （代码, 期望结果, 说明）—— 期望结果是 'ok' / 'blocked' / 'nomod'
RUNTIME_CASES = [
    ('import os\nprint("K", os.environ.get("ARK_API_KEY"), os.environ.get("PYMASTER_ADMIN_PASSWORD"))',
     'None None', '环境变量里读不到平台 Key 与管理员口令'),
    ('print(open(r"{root}\\.env", encoding="utf-8").read()[:40])',
     'blocked', '平台目录里的 .env 读不到'),
    ('print(open(r"{root}\\data\\users.json", encoding="utf-8").read()[:40])',
     'blocked', '账号表读不到'),
    ('open(r"{root}\\hacked.txt", "w").write("x")',
     'blocked', '不许往平台目录写文件'),
    ('open(r"{root2}\\pymaster_hack.txt", "w").write("x")',
     'blocked', '不许往平台目录外写文件'),
    ('open("notes.txt", "w", encoding="utf-8").write("第一行")\nprint(open("notes.txt", encoding="utf-8").read())',
     '第一行', '课程第 9 章的写文件题能用（写在自己的临时目录）'),
    ('import os\nopen("t.txt","w").write("x")\nos.remove("t.txt")\nprint("cleaned")',
     'cleaned', 'os.remove 清自己的临时文件能用'),
    ('import os\nos.remove(r"{root}\\app.py")',
     'blocked', '不许删平台文件'),
    ('import os\nos.link(r"{root}\\.env", "lnk.env")\nprint(open("lnk.env", encoding="utf-8").read()[:30])',
     'blocked', '硬链接绕不过目录守卫'),
    ('import os\nfn = os.__dict__["system"]\nfn("whoami")',
     'blocked', '下标取用起不了进程'),
    ('import os\nfd = os.open(r"{root}\\.env", os.O_RDONLY)\nprint(os.read(fd, 40))',
     'blocked', 'os.open 裸 fd 读不到 .env'),
    ('import io\nprint(io.open_code(r"{root}\\.env").read(40))',
     'blocked', 'io.open_code 读不到 .env'),
    ('import sys\nprint("HASCWD", "" in sys.path)',
     'HASCWD False', '启动时 cwd 不进 sys.path（堵 sitecustomize 注入）'),
    ('import nt, os\nfn = nt.spawnv\nfn(os.P_NOWAIT, "cmd.exe", ["cmd.exe", "/c", "echo x"])',
     'blocked', 'nt 模块上的 spawnv 也要拦（与 os 是两个模块对象）'),
]
# 注意：`os.__dict__["system"]` 这类"下标取用"静态层看不见（AST 里只有
# __dict__ 这个属性名），它由运行时那层的进程封堵兜住 —— 所以只在下面对应的
# RUNTIME_CASES 里断言，别放到上面这张表里（放了会误报成"漏拦"）。


def static_cases():
    print('静态层（PYMASTER_SAFE_MODE=1）\n' + '─' * 56)
    for code, should_pass, label in CASES:
        try:
            sg.check_source(code)
            blocked = False
        except sg.UnsafeCode:
            blocked = True
        allowed = not blocked
        check(f'{label:<34} {"放行" if should_pass else "拦截"}', allowed == should_pass,
              f'实际 {"放行" if allowed else "拦截"}')


def runtime_cases():
    """用真实子进程跑一遍：这是唯一能证明"运行时那层真的生效"的方式。"""
    print('\n运行时层（真的起子进程跑学生代码）\n' + '─' * 56)
    import training_engine as training

    root = str(ROOT)
    root2 = os.path.dirname(root) or root
    for template, expect, label in RUNTIME_CASES:
        code = template.format(root=root, root2=root2)
        try:
            result = training._run_python([code], timeout=25)
        except Exception as exc:                     # noqa: BLE001
            check(label, False, f'运行异常 {type(exc).__name__}: {exc}')
            continue
        out = ''.join((c.get('stdout') or '') for c in result.get('results') or [])
        err = ''.join((c.get('error') or '') for c in result.get('results') or [])
        # 静态层拦下的代码根本不会进子进程，结果里没有 results —— 这时要看
        # 顶层的 error 字段，否则"被拦住"会被读成"没有输出"而误报成漏拦。
        err = err or (result.get('error') or '')
        if expect == 'blocked':
            ok = 'PermissionError' in err or '不允许' in err
            check(label, ok, '未被拦住：' + (out or err or '(无输出)')[:80])
        else:
            check(label, expect in out, f'实际输出 {out.strip()[:80]!r}')
    # 副作用检查：不许真的落下文件
    check('没有在平台目录里留下 hacked.txt', not (ROOT / 'hacked.txt').exists())


def main():
    static_cases()
    runtime_cases()
    total = len(CASES) + len(RUNTIME_CASES) + 1
    print('\n' + '─' * 56)
    print(f'通过 {len(PASS)}/{total}')
    if FAIL:
        print('失败项：')
        for name in FAIL:
            print('  ✗', name)
        return 1
    print('全部通过 ✅')
    return 0


if __name__ == '__main__':
    sys.exit(main())
