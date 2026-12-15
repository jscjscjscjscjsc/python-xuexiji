# PyMaster · AI 互动学习空间

[访问官网](https://jscjscjscjscjsc.github.io/python-xuexiji/) · [下载 Windows 即用版](https://github.com/jscjscjscjscjsc/python-xuexiji/releases/latest/download/PyMaster-Windows-x64.zip) · [下载源码](https://github.com/jscjscjscjscjsc/python-xuexiji/releases/latest/download/PyMaster-source.zip)

首次启动会播放开场动画，可以跳过或在首页重播。首页直接选三阶段内置教材，打开任意一章无需创建新课。右上角「模型配置」接入云端模型或本机已启动的 Ollama。「AI 生成课件」可独立创建其他主题的书。

将 Windows x64 即用版完整解压到可写目录，双击 `0-启动PyMaster.bat`。包内自带 Python 3.12 和课程依赖，浏览器自动打开本机地址。关闭终端窗口可以停止服务。请勿把开发服务直接暴露到公网。

![学习空间](docs/launch/home.webp)

## 《从 Python 到 Agent 开发》

这是书架里的一本系统教材，共 36 章、244 个知识点。前两个阶段按学习进度推进，只有第三阶段按天安排。

- Python 基础 14 章，从输入与判断，到字典、函数、工具、状态、调试和异步。
- Agent 后端基础 6 章，跟着一笔订单理解接口、幂等、权限和故障恢复。
- Agent 中级 16 天，涵盖模型与提示词、上下文、工具、MCP、两天 RAG、LangChain、LangGraph、人工审批和评测。

进入第三阶段任意一课，用模拟订单 A17、A18、A19、A20 观察工作流。项目只生成内存中的模拟回执，不连接真实支付。见 [order_agent.py](order_agent.py)。

## 开发者运行

使用 Python 3.12，在项目目录下执行以下 PowerShell 命令。

```powershell
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe launch_local.py
```

[版本说明与功能边界](RELEASE-v2.md) · [贡献说明](CONTRIBUTING.md) · [许可](LICENSE)
