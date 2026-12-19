# PyMaster · AI 互动学习空间

[访问官网](https://jscjscjscjscjsc.github.io/python-xuexiji/) · [下载 Windows 即用版](https://github.com/jscjscjscjscjsc/python-xuexiji/releases/latest/download/PyMaster-Windows-x64.zip) · [下载源码](https://github.com/jscjscjscjscjsc/python-xuexiji/releases/latest/download/PyMaster-source.zip)

首次启动会播放开场动画，可以跳过或在首页重播。首页直接选三阶段内置教材，打开任意一章无需创建新课。右上角「模型配置」接入云端模型或本机已启动的 Ollama。「AI 生成课件」可独立创建其他主题的书。

将 Windows x64 即用版完整解压到可写目录，双击 `0-启动PyMaster.bat`。包内自带 Python 3.12 和课程依赖，浏览器自动打开本机地址。启动器退出后服务在后台运行，再次双击可重播开场动画。请勿把开发服务直接暴露到公网。

![学习空间](docs/launch/home.webp)

## 《从 Python 到 Agent 开发》

这是书架里的一本系统教材，共 36 章、354 个知识点。前两个阶段按学习进度推进，只有第三阶段按天安排。

- Python 基础 14 章，从输入与判断，到字典、函数、工具、状态、调试和异步。
- Agent 后端基础 6 章，跟着一笔订单理解接口、幂等、权限和故障恢复。
- Agent 中级 16 天，涵盖模型与提示词、上下文、工具、MCP、两天 RAG、LangChain、LangGraph、人工审批和评测。

进入第三阶段任意一课，用模拟订单 A17、A18、A19、A20 观察工作流。项目只生成内存中的模拟回执，不连接真实支付。见 [order_agent.py](order_agent.py)。

## AI 出卷与发布

首页点击「AI 出卷」，输入要求或导入文字版试卷，检查题目、分值与评分依据后发布。选择题和判断题按标准答案评分，编程与简答题由配置的模型分析，重要成绩需老师复核。答题端不要求安装 PyMaster。

- 本机版可用局域网和临时公网分享。临时公网隧道依赖 OpenSSH、已核对的主机密钥和本机持续在线。
- 独立部署使用源码中的 `exam_cloud.py`，参见 [云端部署说明](deploy/exams.md)。教师在本机配置自己的 HTTPS 服务及凭据，才会显示「一键云端发布」。公开下载不包含作者的服务器访问权、模型密钥、任何用户记录或答卷。
- 发布后在「我的试卷」查看成绩与答卷。游客发布记录与浏览器凭据绑定，勿清除站点数据。提交时代号来自学生自行填写，不提供实名验证。

## 持续集成与发布

[GitHub Actions](https://github.com/jscjscjscjscjsc/python-xuexiji/actions/workflows/verify.yml) 在独立的 Windows 运行器测试，使用临时数据和本地模拟模型。推送到 main 时若 VERSION 对应的版本尚未发布，测试通过后自动创建含 Windows 即用版、源码和 SHA256SUMS.txt 的正式 Release。压缩包中的 REVISION.txt 记录源提交。官网始终链接到最新正式版。流程不部署或重启教师端和考试服务器。

## 开发者运行

使用 Python 3.12，在项目目录下执行以下 PowerShell 命令。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe launch_local.py
```

[版本说明与功能边界](RELEASE-v2.md) · [贡献说明](CONTRIBUTING.md) · [许可](LICENSE)
