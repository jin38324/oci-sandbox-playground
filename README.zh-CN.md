# OCI Sandbox Playground

[English](README.md) · **简体中文**

当 AI Agent 生成了一段 Python，或业务流程需要把一份 CSV 转成可下载的报表，接下来就需要一个能运行代码、接收输入文件并交回结果的环境。

OCI Generative AI Sandbox 提供可按需创建的托管临时 Linux 工作区。应用可以用沙箱 ID 在多次 API 调用中使用同一个工作区，任务完成后收回产物并停止沙箱。

**Sandbox Playground** 是一个开源的本地浏览器工作台，用你自己的 OCI 项目体验这些能力。

你可以先在界面里走通一条任务链路，再在「SDK 调试详情」查看对应的 Python SDK 示例、请求参数和响应，作为编写验证脚本或接入现有应用的起点。

[快速开始](#快速开始) 
[10–15 分钟演示](docs/demo.md) 
[OCI Sandbox 产品文档](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandboxes.htm)


## 功能概览

| 你想验证什么 | 可以在 Playground 里做什么 |
| --- | --- |
| 给每次任务分配工作环境 | 创建沙箱，选择计算规格和有效期，查看运行状态，按需延长或停止。 |
| 执行脚本并处理失败 | 在终端执行 Shell 命令，或在「调试」中运行 Shell 和 Python。对比等待完成、流式输出和后台执行，检查 STDERR 与退出码，必要时取消任务。 |
| 让业务流程拿到结果 | 上传输入文件，在沙箱中处理数据，再预览或下载生成的 CSV、JSON 等文件。 |
| 复用一份实验环境 | 将工作区文件保存为快照，并从快照创建新沙箱。快照保留文件系统内容，恢复后可以重新启动所需进程。详见 [快照文档](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-snapshots.htm)。 |
| 给同事看一个临时 Web 预览 | 创建沙箱时配置发布端口，运行示例 HTTP 服务并打开返回的 URL。发布链接应按敏感地址处理。详见 [网络与发布端口](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-networking.htm)。 |

## 界面截图

| 沙箱管理 | 命令执行 |
| :---: | :---: |
| [![显示运行中资源的沙箱列表](docs/screenshot/ScreenShot_sandbox.png)](docs/screenshot/ScreenShot_sandbox.png) | [![显示执行输出和历史记录的命令调试页](docs/screenshot/ScreenShot_command.png)](docs/screenshot/ScreenShot_command.png) |
| **工作区文件** | **快照管理** |
| [![显示 Python 文件预览的工作区文件页](docs/screenshot/ScreenShot_file.png)](docs/screenshot/ScreenShot_file.png) | [![提供恢复和删除操作的快照列表](docs/screenshot/ScreenShot_snapshot.png)](docs/screenshot/ScreenShot_snapshot.png) |

## 快速开始

准备已安装 [uv](https://docs.astral.sh/uv/) 的电脑、本机 OCI API 签名配置，以及一个在支持区域内已启用 Sandbox 的 OCI Generative AI Project。连接时需要 **Profile、Region 和 Project OCID**。配置步骤见 [本地运行与配置](docs/operations.md)，区域可查阅 [Oracle 支持区域列表](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-regions.htm)。

克隆或下载仓库后，在项目根目录运行以下命令。Windows 也可以双击 [Start Playground.cmd](Start%20Playground.cmd)。

```bash
uv run playground
```

应用会在本机启动并打开浏览器。进入「设置」填写连接信息，然后点击 **保存并连接**。

### 跑通第一个实验

1. 在「沙箱」中创建一个 **SMALL**、有效期 **30 分钟**的沙箱，等状态变为 `RUNNING`。
2. 打开「命令 → 调试」，选择 **生成 CSV 和 JSON** 示例并运行。命令输出会显示生成文件的名称。
3. 打开「文件」，点击 **加载目录**，预览或下载 `revenue.csv` 和 `revenue.json`。打开「SDK 调试详情」，查看这次执行及文件读取分别如何调用 OCI。

用完后可以停止沙箱并清理实验资源。要继续体验实时输出、取消后台任务、Web 预览和快照恢复，可沿着 [10–15 分钟演示](docs/demo.md) 操作。

### 用自己的任务做验证

把内置示例换成一段你正在评估的脚本和一份脱敏数据。观察首次输出需要多久、失败时能否从日志和退出码定位问题、产物能否被下游直接使用。再用调试面板里的 SDK 示例，将「创建沙箱 → 上传输入 → 执行 → 回收产物」串成一个小型 PoC。这条链路适合用来评估 Agent 代码执行、按需数据处理或报表生成。

准备评估团队用量时，可以带上预期并发任务数、单任务时长、输出体量和目标 Region，向 Oracle 咨询适用的资源规格、配额与费用。[联系 Oracle Cloud 销售团队](https://www.oracle.com/cloud/#contact-sales)

## 文档导航

| 文档 | 适合查阅的内容 |
| --- | --- |
| [本地运行与配置](docs/operations.md) | 启动、OCI 连接、端口与资源清理 |
| [10–15 分钟演示](docs/demo.md) | 从新建沙箱到文件产出、Web 预览和快照恢复的完整流程 |
| [调试与验证](docs/debugging.md) | SDK 调试、终端和文件的使用边界、故障排查与本地测试 |

项目采用 [MIT 许可证](LICENSE)。云端资源由你的 OCI 项目提供，实际使用按适用的 OCI 条款计费。
