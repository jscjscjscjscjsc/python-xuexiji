"""在线运行代码的安全闸门（只在公网部署时启用）。

背景
----
判题与"运行代码"是把学生提交的 Python **在服务器上直接跑**（见
`上线操作手册.md` 第三节）。本地版这样最省事，但一挂公网，任何人都能
拿它当跳板：读文件、发请求、扫内网、起进程、写走数据。

完全解决要靠一次性容器（Docker + 只读根 + 禁网），那是另一件工程。
这里做的是**可接受的折中**，目标是把"扫到就能用"降到"要绕过这些检查
才有机会"，同时不影响学生正常做题：

  第 1 层：静态检查 —— 拦掉明确的系统级危险操作（起进程、开网络、
           删文件、拿底层句柄）。正常教学代码碰不到这些。
  第 2 层：进程资源限制 —— 子进程里限 CPU 时间与地址空间，
           防止死循环/吃内存把服务器拖垮（仅在 Linux 生效）。

设置 `PYMASTER_SAFE_MODE=1` 启用（部署脚本默认开），本地版不设就完全不管。

注意：这是"降低风险"不是"保证安全"。真要公开大规模开放，
请按上线操作手册第三节的第三条路走（一次性容器）。
"""
import ast
import os
import re
import threading

# ── 第 1 层：静态检查 ────────────────────────────────────

# 直接禁止的模块：拿到它们就能操作系统或网络
BLOCKED_MODULES = {
    'subprocess', 'socket', 'ctypes', 'multiprocessing', 'pty', 'signal',
    'telnetlib', 'ftplib', 'smtplib', 'poplib', 'imaplib', 'http',
    'urllib', 'requests', 'httpx', 'aiohttp', 'paramiko', 'fabric',
    'pickle', 'marshal', 'shelve',           # 反序列化可执行任意代码
    'importlib', 'runpy', 'code', 'codeop',  # 动态导入/执行
    'shutil', 'tempfile',                    # 文件系统操作
    'pathlib', 'glob', 'fileinput',          # 遍历/读写文件
    'webbrowser', 'platform', 'getpass',     # 探测环境
    'sqlite3',                               # 自己开文件，绕得过下面那层 open 守卫
}

# 单独放行的调用名（在其它模块下也要拦）
#
# remove / unlink / rename / mkdir / makedirs / rmdir 不在这里：课程第 9 章的
# 文件题明确要求"写完用 os.remove 清理"，静态层按名字拦会让那道题永远做不了。
# 它们改由运行时的目录范围守卫管（只允许动本次运行的临时目录），
# 越界时给的是一句人话而不是英文栈 —— 见 install_fs_guard()。
BLOCKED_ATTRS = {
    'system', 'popen', 'execv', 'execve', 'execvp', 'spawn', 'fork',
    # Windows 上绕过 subprocess 的几条起进程通道：spawnv/spawnl 系列与 startfile。
    # 旧版只拦了 'spawn' 这个精确名，于是 os.spawnv / os.startfile 全都能用 ——
    # 静态检查漏一个名字，前面的拦截就白做（2026-09-28 部署时实测确认）。
    'spawnv', 'spawnve', 'spawnvp', 'spawnvpe',
    'spawnl', 'spawnle', 'spawnlp', 'spawnlpe',
    'execl', 'execle', 'execlp', 'execlpe',
    'startfile', 'posix_spawn', 'posix_spawnp',
    # 私有别名：`os._execvpe` 会**替换当前进程**（换成新的解释器就等于拿到
    # 一个没有任何守卫的进程），实测 Windows 上存在；名字不带下划线的那批
    # 已经拦了，这里补私有名（2026-09-28 复核时逐名字核对过）。
    '_execvpe', '_execv', '_execve', '_spawnv', '_spawnve', '_spawnvp',
    '_spawnvpe', '_spawnvef', '_spawnv_passfds',
    # 硬链接 / 软链接是"给同一个文件再起一个名字"，能绕过下面按路径判范围的
    # 那层守卫：实测 `os.link(r'C:\PyMaster\.env', 'lnk')` 之后再读 lnk，
    # 路径检查看到的是临时目录里的 lnk，读到的是平台配置 —— 2026-09-28 实测。
    # 课程里用不到这两个，直接拦；运行时那层再套一遍兜底。
    'link', 'symlink',
    # 截断会把文件清空（os.truncate(r'...\.env', 0)），课程里同样用不到
    'truncate', 'chflags', 'lchflags',
    'rmtree', 'removedirs',
    'chmod', 'chown', 'kill', 'killpg', 'setuid', 'setgid',
    'urlopen', 'urlretrieve', 'socket', 'connect', 'sendall',
    'eval', 'exec', 'compile', '__import__', 'globals', 'locals',
    'getattr', 'setattr', 'delattr', 'vars', 'dir', 'open',
    'walk', 'listdir', 'scandir',
}

# 裸 fd 接口：只在 os / io 这两个基名上拦。
# 它们的名字（read/write/open_code…）与普通对象方法重名，放进 BLOCKED_ATTRS
# 会连 `sys.stdout.write(...)`、`f.read()` 一起误伤 —— 那些是正常写法。
# 单独一张表、单独判断基名，误伤面就收敛到 `os.read` / `io.open_code` 这类
# 真正不需要出现在教学代码里的调用（2026-09-28 收尾时改的）。
OS_FD_ATTRS = {'read', 'write', 'pread', 'pwrite', 'fdopen', 'open_code'}

# 这些是"起进程"的调用：静态层拦名字，运行时那层再把函数本体换掉。
# 两道都要，因为静态检查看的是语法，`os.__dict__['system'](...)` 这种
# 下标取用绕过了名字检查（2026-09-28 复核时想到并实测的绕过路径）。
PROCESS_SPAWN_CALLS = ('system', 'popen', 'spawnv', 'spawnve', 'spawnvp', 'spawnvpe',
                       'spawnl', 'spawnle', 'spawnlp', 'spawnlpe',
                       'execl', 'execle', 'execlp', 'execlpe',
                       'startfile', 'posix_spawn', 'posix_spawnp', 'fork',
                       '_execvpe', '_execv', '_execve', '_spawnv', '_spawnve',
                       '_spawnvp', '_spawnvpe', '_spawnvef', '_spawnv_passfds')

# 硬链接/软链接的运行时兜底（同上传参按目录判范围）
LINK_CALLS = ('link', 'symlink')

# 这些是"改文件系统"的调用：允许，但只能作用在本次运行的临时目录里。
RESTRICTED_FS_CALLS = ('remove', 'unlink', 'rename', 'replace', 'mkdir',
                       'makedirs', 'rmdir', 'truncate')

# 允许 os 用到的少数属性（学生偶尔会写 os.name 之类的无害判断）
OS_SAFE_ATTRS = {'name', 'sep', 'pathsep', 'linesep', 'getcwd', 'environ'}

# 静态层眼里"确认为系统模块"的基名。只有这些基名上的黑名单属性才会被拦，
# 免得 `f.write(x)`、`open(...).write(x)`、`lst.remove(x)` 一起被误伤。
SYSTEM_MODULES = {
    'os', 'sys', 'io', 'builtins', 'nt', 'posix', 'shutil', 'pathlib',
    'ctypes', 'socket', 'subprocess', 'glob', 'tempfile', 'urllib',
    'requests', 'http', 'pickle', 'marshal', 'shelve', 'multiprocessing',
    'runpy', 'importlib', 'pty', 'signal', 'sqlite3',
}

BLOCK_MESSAGE = (
    '这段代码用到了在线环境不允许的操作（起进程 / 网络 / 文件系统 / 动态执行）。\n'
    '在线版只运行课程范围内的 Python 代码；本地完整版没有这个限制。\n'
    '如果是课程里要求写文件的练习，请在本地版完成。'
)


class UnsafeCode(Exception):
    """代码里出现了在线环境不允许的操作。"""


def is_enabled():
    return os.environ.get('PYMASTER_SAFE_MODE', '').strip().lower() in ('1', 'true', 'yes', 'on')


def describe_layers():
    """给 /api/version 用：这一版沙箱到底装了几层。

    排查"线上是不是新代码"时比读源码快：旧版只有静态检查 + Linux 才生效的
    resource 限制（在 Windows 上等于没有），新版多了密钥剥离、目录守卫、
    Windows Job Object 与并发闸门。层数对不上，就是代码没更新上去。
    """
    return {
        'static_check': True,
        'alias_aware': True,
        'secret_env_strip': True,
        'file_guard': True,
        'link_guard': True,
        'process_guard': True,
        'resource_limit': 'job_object' if os.name == 'nt' else 'resource',
        'mem_limit_mb': mem_limit_mb(),
        'cpu_limit_sec': cpu_limit_sec(),
        'max_concurrent_runs': _slot_count(),
    }


def _module_root(name):
    """`os.path.join` → `os`；`a.b.c` → `a`"""
    return (name or '').split('.')[0]


def check_source(code):
    """静态检查。不安全就抛 UnsafeCode，带上人话说明。"""
    if not is_enabled():
        return

    try:
        tree = ast.parse(code)
    except SyntaxError:
        # 语法错的代码交给原来的流程去报（那边有更好的提示）
        return

    # 先收一遍 import 别名：`import os as o` 之后写 `o.system(...)`，
    # 属性检查看到的是名字 `o`，不是 `os` —— 不认别名的话，换一个字母
    # 就能把整套静态检查绕过去（2026-09-28 复核时发现的绕过路径）。
    aliases = {}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                bound = alias.asname or alias.name.split('.')[0]
                aliases[bound] = alias.name

    for node in ast.walk(tree):
        # import xxx / from xxx import yyy
        if isinstance(node, ast.Import):
            for alias in node.names:
                if _module_root(alias.name) in BLOCKED_MODULES:
                    raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许导入 {alias.name}）')
        elif isinstance(node, ast.ImportFrom):
            if _module_root(node.module) in BLOCKED_MODULES:
                raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许导入 {node.module}）')
            for alias in node.names:
                if alias.name in BLOCKED_ATTRS:
                    raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许使用 {node.module}.{alias.name}）')

        # 属性访问：os.system(...) / shutil.rmtree(...) 这类
        elif isinstance(node, ast.Attribute):
            attr = node.attr
            base = node.value
            base_name = ''
            if isinstance(base, ast.Name):
                base_name = base.id
            elif isinstance(base, ast.Attribute):
                base_name = base.attr
            # 别名还原：o → os（只认绑到系统模块上的别名）
            base_name = aliases.get(base_name, base_name)

            # 裸 fd 接口：只在 os / io 上拦（`f.read()`、`sys.stdout.write()` 放行）
            if attr in OS_FD_ATTRS:
                if base_name in ('os', 'io'):
                    raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许调用 {base_name}.{attr}）')
                continue

            if attr not in BLOCKED_ATTRS:
                continue
            # os 白名单：允许 os.name / os.pathsep 这类只读判断
            if base_name == 'os' and attr in OS_SAFE_ATTRS:
                continue
            # 只有"确认基名是系统模块"才报错。这一条是刻意收窄的：
            #   · 黑名单里那几个名字和普通对象方法重名，
            #     必须区分 `lst.remove(x)`（放行）与 `os.remove(x)`（拦）；
            #     链式调用拿不到基名（base 是 Call），这时 base_name 为空 —— 也放行。
            #   · 剩下的绕过路径（sys.modules['os'].system(...) 这种）由运行时
            #     那层把函数本体换掉来兜底，不指望静态层看全。
            if base_name not in SYSTEM_MODULES:
                continue
            raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许调用 {base_name}.{attr}）')

        # 直接调用 eval / exec / __import__
        elif isinstance(node, ast.Call):
            func = node.func
            if isinstance(func, ast.Name) and func.id in (
                    'eval', 'exec', 'compile', '__import__', 'open', 'input'):
                # input 是课程内容（有专门的测试输入框），放行
                if func.id == 'input':
                    continue
                if func.id == 'open':
                    # 课程里确实要教文件读写（第 9 章）；"能写到哪儿"由运行时的
                    # 守卫按真实路径判断（只允许写学生自己的临时目录），
                    # 这里静态层不再按模式拦，否则那道题永远做不了。
                    continue
                raise UnsafeCode(f'{BLOCK_MESSAGE}\n（不允许使用 {func.id}）')


# ── 第 1.5 层：别把平台自己的秘密交给学生代码 ──────────────
#
# 2026-09-28 实测的泄漏（公网开了代码执行之后才暴露）：
#     import os
#     print(os.environ['ARK_API_KEY'], os.environ['PYMASTER_ADMIN_PASSWORD'])
# 三行就能把平台模型 Key 与管理员口令原样读走 —— 子进程继承的是父进程
# 完整的 os.environ，这两样正躺在里面。静态检查拦不住：读环境变量不是
# "危险操作"。
#
# 两处一起堵（缺一处都还能读到）：
#   ① child_env()：起子进程时按名字剔掉密钥类变量；
#   ② install_file_guard()：学生代码 open() 一碰**平台目录**就报一句人话 ——
#      否则"环境变量读不到"照样可以 open(r'C:\PyMaster\.env') 读回同一份内容
#      （账号表 data\users.json、访问日志 access.db 也都在那儿）。
#      依赖库都在 <平台目录>\runtime 下，这一层单独放行，不然 import pandas 直接挂。

SECRET_ENV_MARKERS = ('KEY', 'TOKEN', 'SECRET', 'PASSWORD', 'PASSWD', 'CREDENTIAL')

FILE_BLOCK_MESSAGE = (
    '在线环境不允许读写平台自己的文件（配置、账号、日志都在这个目录里）。\n'
    '需要文件读写的练习请在本地完整版做。'
)

WRITE_BLOCK_MESSAGE = (
    '在线环境只允许把文件写在本次运行自己的临时目录里（课程第 9 章的练习题够用）。\n'
    '要写别的位置，请在本地完整版做。'
)


def write_root():
    """学生代码唯一可写的位置：本次运行的临时目录。

    临时目录由调用方通过 PYMASTER_CODE_WORKDIR 传进子进程（判题与练习场
    各自建一个，跑完就删）。没传时退回系统临时目录 —— 那也比"整个磁盘随便写"
    安全，但两边都会显式传，避免落在共享的 %TEMP% 里互相看到文件。
    """
    here = os.environ.get('PYMASTER_CODE_WORKDIR')
    if here:
        base = os.path.realpath(os.path.abspath(here))
    else:
        import tempfile
        base = os.path.realpath(tempfile.gettempdir())
    return base


def blocked_for_write(file):
    """写操作：只有 write_root() 底下允许。"""
    try:
        path = os.fspath(file)
    except TypeError:
        return False                      # 文件描述符：由调用方自己负责
    if isinstance(path, bytes):
        path = path.decode('utf-8', 'replace')
    if not isinstance(path, str) or not path.strip():
        return False
    try:
        full = os.path.realpath(path)
    except (OSError, ValueError):
        return False
    base = write_root()
    if full == base or full.startswith(base + os.sep):
        return False
    return True


def blocked_for_read(file):
    """读操作：平台自己的目录（以及配置里追加的目录）不许读。"""
    return blocked_by_guard(file)


def app_root():
    """平台目录：sandbox_guard.py 自己所在的那个目录。"""
    return os.path.dirname(os.path.abspath(__file__))


def deny_roots():
    """学生代码不许碰的目录。默认是平台目录；同一台机器上还跑着别的平台时，
    用 PYMASTER_DENY_READ_ROOTS 追加（逗号分隔，例如 C:\\AIMaster）。"""
    roots = [app_root()]
    extra = os.environ.get('PYMASTER_DENY_READ_ROOTS', '')
    for part in extra.replace(';', ',').split(','):
        part = part.strip().strip('"\'')
        if part:
            roots.append(part)
    return [os.path.realpath(os.path.abspath(r)) for r in roots]


def blocked_by_guard(file):
    """file 是不是指向平台自己的目录（靠 os.fspath，路径、Path、bytes 都认）。"""
    try:
        path = os.fspath(file)
    except TypeError:
        return False                     # 文件描述符之类，交给原来的 open 处理
    if isinstance(path, bytes):
        try:
            path = path.decode('utf-8')
        except UnicodeDecodeError:
            return False
    if not isinstance(path, str) or not path.strip():
        return False
    try:
        full = os.path.realpath(path)
    except (OSError, ValueError):
        return False
    for root in deny_roots():
        if full == root or full.startswith(root + os.sep):
            allow = os.path.join(root, 'runtime')
            if full == allow or full.startswith(allow + os.sep):
                continue
            return True
    return False


def child_env(extra=None):
    """给"跑学生代码"的子进程准备环境变量：剔掉密钥类，其余原样保留。"""
    env = {}
    for name, value in os.environ.items():
        if any(marker in name.upper() for marker in SECRET_ENV_MARKERS):
            continue
        env[name] = value
    if extra:
        env.update({k: str(v) for k, v in extra.items()})
    return env


def _is_write_mode(mode):
    """'w' / 'a' / 'x' / '+' 都算写（'r+' 是先读后写，同样是写）。"""
    return any(ch in str(mode or '') for ch in ('w', 'a', 'x', '+'))


def install_file_guard():
    """把 builtins.open / io.open 换成带读写范围检查的版本（只影响本进程）。

    静态检查只能看字面量路径，这里拦的是运行时真实路径（拼出来的也算）：
      · 读：平台目录禁止（.env / users.json / access.db 都在那儿）；
      · 写：只允许写本次运行的临时目录（课程第 9 章的写文件题要能用）。
    命中时抛 PermissionError，消息是一句人话 —— 学生看到的是"这题到本地做"，
    不是一串英文栈。
    """
    if not is_enabled() or getattr(install_file_guard, '_done', False):
        return
    import builtins as _builtins
    import io as _io
    real_open = _builtins.open

    def _guarded_open(file, mode='r', *args, **kwargs):
        if blocked_for_read(file):
            raise PermissionError(FILE_BLOCK_MESSAGE)
        if _is_write_mode(mode) and blocked_for_write(file):
            raise PermissionError(WRITE_BLOCK_MESSAGE)
        return real_open(file, mode, *args, **kwargs)

    _builtins.open = _guarded_open
    _io.open = _guarded_open

    # io.FileIO 绕开 builtins.open 直接拿文件对象，静态检查也看不到它，
    # 所以单独套一层同样的检查（别用"拦 open 就够了"的想法）。
    real_fileio = _io.FileIO

    def _guarded_fileio(file, mode='r', *args, **kwargs):
        if blocked_for_read(file):
            raise PermissionError(FILE_BLOCK_MESSAGE)
        if _is_write_mode(mode) and blocked_for_write(file):
            raise PermissionError(WRITE_BLOCK_MESSAGE)
        return real_fileio(file, mode, *args, **kwargs)

    _io.FileIO = _guarded_fileio

    # 第三条开文件通道：os.open（返回裸 fd，上面两处都管不到）。
    # 它的第一个参数就是路径，所以按路径判范围即可；打开模式里带写标志时
    # 再按"只许写自己的临时目录"检查一遍。`<root>\runtime` 那层豁免仍然
    # 生效（否则 import 标准库/第三方库会被自己拦死）。
    import os as _os
    _write_flags = (_os.O_WRONLY | _os.O_RDWR | _os.O_CREAT | _os.O_TRUNC
                    | getattr(_os, 'O_APPEND', 0))
    real_os_open = _os.open

    def _guarded_os_open(path, flags, mode=0o777, *args, **kwargs):
        if blocked_for_read(path):
            raise PermissionError(FILE_BLOCK_MESSAGE)
        if (int(flags) & _write_flags) and blocked_for_write(path):
            raise PermissionError(WRITE_BLOCK_MESSAGE)
        return real_os_open(path, flags, mode, *args, **kwargs)

    _os.open = _guarded_os_open

    # 第四条：io.open_code 是 importlib 读源码用的底层入口，也能读任意文件。
    # 同样按路径判；不豁免它的话，`sys.path` 里加上平台目录再 import app
    # 就能把整个平台模块读进来。
    if hasattr(_io, 'open_code'):
        real_open_code = _io.open_code

        def _guarded_open_code(path, *args, **kwargs):
            if blocked_for_read(path):
                raise PermissionError(FILE_BLOCK_MESSAGE)
            return real_open_code(path, *args, **kwargs)

        _io.open_code = _guarded_open_code

    install_file_guard._done = True


def install_fs_guard():
    """给 os 里那些"改文件系统"的调用加上范围限制：只许动本次运行的临时目录。

    对应静态层放行的那几个名字（remove / unlink / rename / mkdir / ...）。
    课程第 9 章的清理动作要能用，但"顺手把平台的 data 目录删了"不该能用。
    """
    if not is_enabled() or getattr(install_fs_guard, '_done', False):
        return
    import os as _os

    def _wrap(name):
        real = getattr(_os, name, None)
        if real is None:
            return

        def _guarded(*args, **kwargs):
            # 逐个检查路径参数：rename(old, new) 两边都要在允许范围内
            for value in args:
                if isinstance(value, (str, bytes)) or hasattr(value, '__fspath__'):
                    if blocked_for_write(value):
                        raise PermissionError(WRITE_BLOCK_MESSAGE)
            return real(*args, **kwargs)

        setattr(_os, name, _guarded)

    for _name in RESTRICTED_FS_CALLS:
        _wrap(_name)

    # 硬链接/软链接：静态层已拦名字，这里再按目录拦一次 —— 链接的"来源路径"
    # 才是真正要保护的东西（`os.link(r'...\.env', 'lnk')` 之后读 lnk 就绕过了
    # 按路径判范围那层，2026-09-28 实测确认）。课程里不需要这两个调用。
    def _wrap_link(name):
        real = getattr(_os, name, None)
        if real is None:
            return

        def _guarded_link(src, dst, *args, **kwargs):
            for value in (src, dst):
                if blocked_for_read(value) or blocked_for_write(value):
                    raise PermissionError(FILE_BLOCK_MESSAGE)
            return real(src, dst, *args, **kwargs)

        setattr(_os, name, _guarded_link)

    for _name in LINK_CALLS:
        _wrap_link(_name)

    # 进程创建：静态层拦了名字，但 `os.__dict__['system'](...)` 这种下标取用
    # 绕得过名字检查，所以运行时把函数本体也换掉。
    #
    # 必须同时覆盖 `nt`：Windows 上 `nt` 与 `os` 是**两个不同的模块对象**，
    # `nt.spawnv` 就算 os.spawnv 被换掉了照样能用（2026-09-28 在线上实测确认
    # —— 我上一版只替换了 os，于是这条通道一直是活的）。
    import sys as _sys
    modules = [_os]
    for mod_name in ('nt', 'posix', '_winapi'):
        mod = _sys.modules.get(mod_name)
        if mod is not None and mod not in modules:
            modules.append(mod)

    def _block_process(name):
        for mod in modules:
            real = getattr(mod, name, None)
            if real is None or not callable(real):
                continue

            def _blocked(*args, **kwargs):
                raise PermissionError(BLOCK_MESSAGE)

            _blocked.__name__ = name
            try:
                setattr(mod, name, _blocked)
            except (AttributeError, TypeError):
                pass

    for _name in PROCESS_SPAWN_CALLS:
        _block_process(_name)

    install_fs_guard._done = True


def guard_install_source():
    """返回自包含的一小段源码：让子进程装上上面那个守卫。

    不把守卫代码拼进学生代码文件里 —— 那会让报错行号整体偏移，学生看到
    "第 12 行出错"而他自己的文件里没有 12 行（资源限额那层同理）。

    用 spec_from_file_location 按**完整路径**加载，不把平台目录塞进 sys.path：
    那样学生代码可以 `import app` 把整个平台模块拉起来，徒增一堆副作用。
    """
    root = app_root()
    guard_file = os.path.join(root, 'sandbox_guard.py')
    return ('import importlib.util as _pm_util\n'
            f'_pm_spec = _pm_util.spec_from_file_location("_pm_sg", {guard_file!r})\n'
            '_pm_sg = _pm_util.module_from_spec(_pm_spec)\n'
            '_pm_spec.loader.exec_module(_pm_sg)\n'
            '_pm_sg.install_file_guard()\n'
            '_pm_sg.install_fs_guard()\n')


# ── 第 2 层：子进程资源限制 ──────────────────────────────
#
# 这一层原来只有 Linux 的 resource 模块，在 Windows 服务器上等于没有 ——
# 而线上那台正是 Windows。表现是：学生写一句 `x = bytearray(3 * 10**9)`
# 就能瞬间把 2GB 内存的机器吃满，把所有人的连接一起拖死（不是"他一个人崩"）。
# 所以补上 Windows 的原生手段，两条链路共用下面这一份代码。

# 每个代码子进程的内存上限（MB）。默认 512；线上 2GB 的机器建议调小，
# 用 PYMASTER_CODE_MEM_MB 控制 —— 留足给主进程和并发的那几份。
def mem_limit_mb():
    try:
        return max(64, int(os.environ.get('PYMASTER_CODE_MEM_MB', '512')))
    except ValueError:
        return 512


def cpu_limit_sec():
    try:
        return max(2, int(os.environ.get('PYMASTER_CODE_CPU_SEC', '15')))
    except ValueError:
        return 15


def _limit_code_body():
    """返回"给当前进程套上限"的 Python 源码（自包含，可直接嵌进子进程）。"""
    mb = mem_limit_mb()
    cpu = cpu_limit_sec()
    return f'''
def _pymaster_apply_limits():
    """给当前进程套上资源上限：CPU {cpu} 秒、内存 {mb}MB。

    Linux：resource 模块（内核级）。
    Windows：Job Object（同样内核级）。设的是"进程内存上限"，超了就抛
      MemoryError 而不是杀掉整个进程 —— 学生能看到一条正常报错，
      同机的其他人不受影响。
    """
    try:
        import resource as _r
        _r.setrlimit(_r.RLIMIT_CPU, ({cpu}, {cpu}))
        _cap = {mb} * 1024 * 1024
        _r.setrlimit(_r.RLIMIT_AS, (_cap, _cap))
        _r.setrlimit(_r.RLIMIT_NPROC, (64, 64))
        return
    except Exception:
        pass
    try:
        import ctypes as _ct
        from ctypes import wintypes as _wt

        class _IoCounters(_ct.Structure):
            _fields_ = [('a', _ct.c_ulonglong), ('b', _ct.c_ulonglong),
                        ('c', _ct.c_ulonglong), ('d', _ct.c_ulonglong),
                        ('e', _ct.c_ulonglong), ('f', _ct.c_ulonglong)]

        class _BasicLimit(_ct.Structure):
            _fields_ = [('PerProcessUserTimeLimit', _ct.c_int64),
                        ('PerJobUserTimeLimit', _ct.c_int64),
                        ('LimitFlags', _wt.DWORD),
                        ('MinimumWorkingSetSize', _ct.c_size_t),
                        ('MaximumWorkingSetSize', _ct.c_size_t),
                        ('ActiveProcessLimit', _wt.DWORD),
                        ('Affinity', _ct.c_size_t),
                        ('PriorityClass', _wt.DWORD),
                        ('SchedulingClass', _wt.DWORD)]

        class _ExtLimit(_ct.Structure):
            _fields_ = [('BasicLimitInformation', _BasicLimit),
                        ('IoInfo', _IoCounters),
                        ('ProcessMemoryLimit', _ct.c_size_t),
                        ('JobMemoryLimit', _ct.c_size_t),
                        ('PeakProcessMemoryUsed', _ct.c_size_t),
                        ('PeakJobMemoryUsed', _ct.c_size_t)]

        _k = _ct.WinDLL('kernel32', use_last_error=True)
        # 这几个声明缺一不可：不写 restype，64 位下句柄会被按 32 位整数截断，
        # 所有调用都会连着失败（而且报的是"参数错误"，完全指不到真正原因）。
        _k.CreateJobObjectW.restype = _wt.HANDLE
        _k.CreateJobObjectW.argtypes = [_ct.c_void_p, _wt.LPCWSTR]
        _k.SetInformationJobObject.restype = _wt.BOOL
        _k.SetInformationJobObject.argtypes = [_wt.HANDLE, _ct.c_int, _ct.c_void_p, _wt.DWORD]
        _k.AssignProcessToJobObject.restype = _wt.BOOL
        _k.AssignProcessToJobObject.argtypes = [_wt.HANDLE, _wt.HANDLE]
        _k.GetCurrentProcess.restype = _wt.HANDLE

        _job = _k.CreateJobObjectW(None, None)
        if not _job:
            return
        _info = _ExtLimit()
        # 0x100 = PROCESS_MEMORY（单个进程上限，配 ProcessMemoryLimit）
        # 0x200 = JOB_MEMORY    （整个 job 上限，配 JobMemoryLimit）
        # 0x2   = PROCESS_TIME  （单个进程的 CPU 时间，配 PerProcessUserTimeLimit）
        # 三个都设。**必须成对**：标志与字段不匹配时 SetInformationJobObject
        # 直接返回 ERROR_INVALID_PARAMETER(87)，限制静默失效 —— 这个坑踩过，
        # 表象是"设了限制但吃内存的代码照样跑"。
        _info.BasicLimitInformation.LimitFlags = 0x100 | 0x200 | 0x2
        _info.ProcessMemoryLimit = {mb} * 1024 * 1024
        _info.JobMemoryLimit = {mb} * 1024 * 1024
        # PerProcessUserTimeLimit 单位是 100 纳秒；这是 Windows 上对应
        # Linux RLIMIT_CPU 的东西，超了系统直接结束该进程，死循环不会一直吃 CPU。
        _info.BasicLimitInformation.PerProcessUserTimeLimit = {cpu} * 10_000_000
        if not _k.SetInformationJobObject(_job, 9, _ct.byref(_info), _ct.sizeof(_info)):
            return
        _k.AssignProcessToJobObject(_job, _k.GetCurrentProcess())
    except Exception:
        # 套不上也不让代码跑不起来：这层是"降低影响"，不是"保证安全"
        pass


_pymaster_apply_limits()
'''


# BLAS / OpenMP 线程数上限。**这是让 pandas 能跑起来的关键**，不是可选优化：
# numpy 背后的 OpenBLAS 默认按 CPU 核数开线程，每个线程都预留一大块缓冲，
# 于是"import pandas"本身就会申请几百 MB —— 实测在 512MB 上限下直接
# MemoryError + 一串 "OpenBLAS error: Memory allocation still failed"；
# 把线程数压到 1 之后，同一段 pandas + matplotlib 画图的代码在 256MB 里
# 就能跑通（实测峰值仅约 116MB）。2 核的机器上这也顺带减少了线程争抢。
# 必须通过环境变量在**子进程启动前**设好：OpenBLAS 是在 import 时读的，
# 进 Python 之后再改来不及。所以要合进子进程的 env，而不是写在引导脚本里。
BLAS_ENV = {
    'OPENBLAS_NUM_THREADS': '1',
    'OMP_NUM_THREADS': '1',
    'MKL_NUM_THREADS': '1',
    'NUMEXPR_NUM_THREADS': '1',
}


# 子进程引导：先限额，再执行目标脚本，并把 sys.argv 修正成"直接运行该脚本"的样子。
#
# 为什么不把限额代码直接拼到学生文件前面？那会让报错行号整体偏移 ——
# 学生看到"第 12 行出错"，可他自己写的文件里根本没有 12 行。
#
# sys.argv 必须手工校正：`python -c "..." 脚本 参数...` 里 sys.argv 是
# ['-c', 脚本, 参数...]，而判题 harness 读的是 sys.argv[1]=payload、
# argv[2]=out、argv[3]=figures —— 不校正就会整体错位一位，题目全部判不出来。
GUARD_BOOTSTRAP = ('import sys\n' + _limit_code_body() + guard_install_source()
                   + '''
_script = sys.argv[1]
sys.argv = [ _script ] + sys.argv[2:]
import runpy
runpy.run_path(_script, run_name="__main__")
''')


def limit_resources():
    """在子进程里调用：给当前进程加资源上限。（保留给外部/测试直接调用）"""
    if not is_enabled():
        return
    ns = {'sys': __import__('sys')}
    exec(_limit_code_body(), ns)          # noqa: S102 —— 内容由本模块生成，非外部输入


def guarded_command(script_path, extra_args=()):
    """把"目标脚本"包装成"带资源上限的执行命令"。

    两条执行链路都该用它：不加的话 Windows 上内存完全不设防，
    学生一句 bytearray(3*10**9) 就能把整台机器吃满。

    `-P`（不把当前目录塞进 sys.path）不是可选的：用 `-c` 启动时 sys.path[0]
    默认是**当前工作目录**，而 Python 启动会自动 `import sitecustomize` ——
    学生只要往工作目录里写一个 sitecustomize.py，**下一个**子进程就会在
    沙箱装上之前先执行它（拿到完整的环境变量与文件权限）。
    2026-09-28 复查时发现这条路真实可达；练习场的工作目录随后也改成私有目录。

    这里刻意**不用** `-I`：它隐含 `-E` 与 `-s`，会把用户级 site-packages
    和 PYTHON* 变量一起排除掉 —— 实测本机就是靠用户级 site-packages 提供
    pandas 的依赖，加了 `-I` 之后 `import pandas` 直接 ImportError。
    `-P` 只切掉 cwd 这一条路，正好够用，也不碰依赖加载。
    """
    import sys as _sys
    if not is_enabled():
        return [_sys.executable, '-X', 'utf8', str(script_path), *[str(a) for a in extra_args]]
    return [_sys.executable, '-P', '-X', 'utf8', '-c', GUARD_BOOTSTRAP,
            str(script_path), *[str(a) for a in extra_args]]


# ── 第 3 层：限制"同时跑几个" ──────────────────────────────
# 光有单进程上限还不够：2 核机器上十几个请求同时各跑一份 pandas，
# 每个人都变慢、最后一起超时。这里做成"排队"：跑满了就让后来的人
# 稍等几秒，等不到就给一句人话，而不是大家一起卡死。
def _slot_count():
    try:
        return max(1, int(os.environ.get('PYMASTER_MAX_CONCURRENT_RUNS', '4') or 4))
    except ValueError:
        return 4


_EXEC_SLOTS = threading.BoundedSemaphore(_slot_count())


def acquire_exec_slot(timeout=20):
    try:
        return _EXEC_SLOTS.acquire(timeout=timeout)
    except Exception:
        return True


def release_exec_slot():
    try:
        _EXEC_SLOTS.release()
    except Exception:
        pass


BUSY_MESSAGE = ('现在同时在跑的程序有点多，服务器在排队。'
                '请等几秒再点一次「运行」；如果一直这样，说明同一时间用的人比较多。')

