# 调试与验证

## SDK、命令与文件

- **SDK 详情**可查看 Python 示例、请求参数和响应。复制代码前检查示例中的占位符。调试面板会隐藏敏感环境变量和文件二进制内容，但命令文本、输出或错误信息仍可能包含手动输入的敏感数据，投屏前请检查。
- **命令**按请求独立执行。需要固定工作目录时填写目录字段，或把多行命令放在同一次执行里。命令超时和沙箱有效期相互独立。发生网络中断时先核对历史记录，再决定是否重试。
- **终端**位于「命令 → 终端」。按 Enter 将命令发送到当前 OCI 沙箱并查看流式输出，按 ↑↓ 取回输入历史，按 Ctrl+L 清屏。可使用独立的 `cd` 命令切换目录。每条命令独立执行，Shell 变量和别名只在当前请求中生效。需要持续输入的程序（如 `vim`）不受支持。
- **文件**通过 SDK 读写。浏览目录会在沙箱内执行辅助 Python 命令，因此可能出现在命令历史里。浏览器内编辑支持 UTF-8 文本。超过 5 MB 的文件和不支持的二进制格式请下载后查看。切换沙箱或项目之前请先保存修改。

## 连接和端口故障

- **连接失败**时先查看错误码及 Request ID。认证异常请检查本机 Profile。资源不可见时核对 Region、Project OCID、项目是否已启用 Sandbox 及 IAM 权限。端口无法打开时核对创建时发布的端口、服务监听地址和后台命令状态。

## 本地验证

从项目根目录运行以下命令。测试使用本地替身，无需 OCI 凭证。浏览器测试生成的截图位于 `.test/`。

```powershell
uv run --group dev pytest
uv run --group browser python tests/browser.py
```

若没有可用的 Chromium，可先执行 `uv run --group browser playwright install chromium`。通过本地检查后，还需要在目标项目核实真实权限、资源状态变化、命令事件、文件传输、发布端口访问及快照恢复。

前端使用 Vue 3、Element Plus、Element Plus Icons、Ace 和 Day.js。本地发行文件、版本和许可证位于 [src/oci_sandbox_playground/static/vendor](../src/oci_sandbox_playground/static/vendor)。后端服务启动后可查看 [本地 API 定义](http://127.0.0.1:8765/openapi.json)。

## Oracle 参考资料

[Sandbox 概览](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandboxes.htm) ·
[生命周期](https://docs.oracle.com/en-us/iaas/Content/generative-ai/manage-sandboxes.htm) ·
[命令](https://docs.oracle.com/en-us/iaas/Content/generative-ai/run-sandbox-commands.htm) ·
[文件](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-files.htm) ·
[快照](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-snapshots.htm) ·
[网络与端口](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-networking.htm)
