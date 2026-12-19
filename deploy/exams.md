# 独立云端作业服务

部署在自己的服务器，使用 Python 3.12、HTTPS 反向代理与独立数据库。无需把整套 PyMaster 的桌面端开放到公网。Windows 即用版内已有发布客户端，服务端使用源码包。

1. 在服务端独立环境安装 `python -m pip install -r deploy/requirements-exams.txt`。为服务进程准备可写的数据目录，设 `DATABASE_URL` 为专用数据库的 SQLAlchemy URL，例如 `sqlite:///data/answers.db`。默认 3 个评分线程，共用数据库中的任务队列。
2. 在服务环境生成仅教师掌握的随机 `HOMEWORK_TEACHER_KEY`，至少 40 个 ASCII 字符。主观题需单独配置 `ARK_API_KEY` 或 `PYMASTER_AI_API_KEY`、`PYMASTER_AI_MODEL` 与 `PYMASTER_AI_BASE_URL`。不要提交密钥或把凭据写进前端。
3. 从项目根目录运行 `python -m uvicorn exam_cloud:create_app --factory --host 127.0.0.1 --port 8765 --no-access-log`。用反向代理提供自己的有效 HTTPS 地址，保留 Authorization 和 X-Exam-Owner 请求头。使用操作系统服务管理器安排自启，备份数据库。检查 /health，再用独立测试卷查看回执。
4. 在教师本机为 PyMaster 进程设置环境变量 `PYMASTER_HOMEWORK_URL`（仅 HTTPS 源站地址，无路径）和 `PYMASTER_HOMEWORK_TOKEN`（与服务器教师密钥一致）。未配置时仍使用本机分享。换电脑前迁移自己的发布配置，原浏览器匿名凭据需要另行保留。

不要在真实课堂上执行负载测试。CI 仅在隔离环境运行，模拟题目和作答，不读取服务凭据。模型出错时答卷仍保存在专用数据库中，可在成绩页重试。