# 10–15 分钟演示

开始前按[本地运行与配置](operations.md)连接已启用 Sandbox 的 OCI 项目。

以下流程可在一个新建的 SMALL 沙箱中完成，恢复快照时会创建第二个沙箱。需要演示 HTTP 服务时，在第 2 步的「web发布」区添加端口。无需公开端口时留空并跳过第 8 步。

| 步骤 | 操作和观察点 |
|---|---|
| 1 · 连接 | 核对 Project 和 Region，连接后展开 SDK 调试详情，查看 `list_sandboxes` 的参数、响应、耗时和 Request ID。 |
| 2 · 创建 | 在「基础配置」中输入 `web-sandbox`，使用 Python 3.11、SMALL 和 30 分钟有效期。在「web发布」添加 8080 端口。提交后等状态变成 `RUNNING`。 |
| 3 · 环境 | 进入「命令 → 调试」，选择「环境信息」和「等待完成」。按 `Ctrl+Enter`，确认当前目录为 `/workspace`，查看 Python 版本和退出码。 |
| 4 · 流式 | 用「流式执行」运行「实时输出」，观察每秒新增的输出和原始事件。也可运行「标准错误和退出码」，对比 STDERR 与退出码 2。 |
| 5 · 后台 | 选择「后台任务与取消」，点击「提交命令」并查看 Command ID。再点击「获取输出」，在 SDK 调试详情里比较提交和获取输出两个请求。也可以从命令历史重新查看结果或在任务仍运行时取消。 |
| 6 · 文件 | 将下方代码保存为本机的 `demo.py`。在文件页点击「加载目录」，将脚本上传至 `/workspace`。预览后点击「运行脚本」，检查预填命令并主动执行。 |
| 7 · 结果 | 回到文件页并点击「刷新目录」。打开 `result.json`，查看中文内容并下载。也可以运行 Python 示例「生成 CSV 和 JSON」，比较两个输出文件。 |
| 8 · Web | 选择「Web 服务 · 端口 8080」，后台运行。在沙箱详情中打开 OCI 返回的 URL，看到示例页后取消服务命令。示例只发布专用目录。请把 URL 视为敏感信息，避免放入公开材料。 |
| 9 · 恢复 | 在源沙箱仍运行时创建快照，默认保留一天。等到 `ACTIVE` 后用它创建新沙箱。对比新旧 ID，在新沙箱中查看 `result.json`。快照保留文件，不保留进程、内存或命令执行状态。 |
| 10 · 清理 | 下载需要保留的结果，核对两个演示沙箱的 ID，逐一停止。等待 `STOPPED` 后删除沙箱记录，并单独删除本次演示创建的快照。 |

用于第 6 步的 `demo.py` 只依赖 Python 标准库。

```python
import json
from pathlib import Path

output = Path("/workspace/result.json")
report = {"message": "沙箱运行成功", "sum": sum(range(1, 101))}
output.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
print(output, report)
```
