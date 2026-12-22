# OCI Sandbox Playground

**English** · [简体中文](README.zh-CN.md)

Run code in a real OCI sandbox, inspect the results, and use the same APIs to build the workflow into your application.

[Quick start](#quick-start) · [10–15 minute demo (Chinese)](docs/demo.md) · [OCI Sandbox documentation](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandboxes.htm)

## What is OCI Sandbox Playground?

When an AI agent generates Python code or a business workflow needs to turn a CSV into a downloadable report, it needs a place to run the code, receive inputs, and return files. OCI Generative AI Sandbox provides managed, temporary Linux workspaces on demand. An application can reuse a workspace across API calls using its sandbox ID, retrieve the files it produces, and stop the sandbox when the job is done.

Sandbox Playground is an open-source web app that runs locally and connects to your OCI project. Walk through a task in the browser, then open **SDK Debug Details** (「SDK 调试详情」) to see Python SDK examples alongside the request parameters and responses. Use the examples as a starting point for a proof of concept or an integration with your application.

## What you can try

| What you want to evaluate | What you can do in Playground |
| --- | --- |
| Provision a workspace for each task | Create a sandbox, choose its compute shape and lifetime, check its status, and extend or stop it as needed. |
| Run scripts and diagnose failures | Run shell commands in the terminal or use the Debug view for shell and Python. Compare synchronous, streaming, and background execution. Inspect standard error and exit codes, and cancel a running command if needed. |
| Hand results to a downstream workflow | Upload files, process them in the sandbox, then preview or download generated CSV, JSON, or other output files. |
| Reuse a prepared workspace | Snapshot the workspace files and use the snapshot to create another sandbox. A snapshot preserves filesystem contents. Start any required processes again after restoring. See the [snapshot documentation](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-snapshots.htm). |
| Share a temporary web preview | Publish a port when creating the sandbox, run the sample HTTP server, and open the URL returned by OCI. Treat that URL as sensitive. See the [networking documentation](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-networking.htm). |

## Screenshots

| Sandbox management | Command execution |
| :---: | :---: |
| [![Sandbox list showing a running sandbox](docs/screenshot/ScreenShot_sandbox.png)](docs/screenshot/ScreenShot_sandbox.png) | [![Command editor with execution output and history](docs/screenshot/ScreenShot_command.png)](docs/screenshot/ScreenShot_command.png) |
| **Workspace files** | **Snapshots** |
| [![Workspace file browser with a Python file preview](docs/screenshot/ScreenShot_file.png)](docs/screenshot/ScreenShot_file.png) | [![Snapshot list with restore and delete actions](docs/screenshot/ScreenShot_snapshot.png)](docs/screenshot/ScreenShot_snapshot.png) |

## Quick start

Install [uv](https://docs.astral.sh/uv/) and set up an OCI API signing profile on your machine. You also need an OCI Generative AI project with Sandbox enabled in a [supported region](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-regions.htm). Have your **Profile**, **Region**, and **Project OCID** ready. See [Local setup and configuration (Chinese)](docs/operations.md).

Clone or download the repository, then run this command from its root directory. On Windows, you can also double-click [Start Playground.cmd](Start%20Playground.cmd).

```bash
uv run playground
```

The app starts locally and opens in your browser. The interface uses Chinese labels. Open Settings (「设置」), enter your connection details, and click **Save and connect** (「保存并连接」).

### Run your first experiment

1. In **Sandboxes** (「沙箱」), create a **SMALL** sandbox with a **30-minute** lifetime and wait for it to reach `RUNNING`.
2. Open **Commands → Debug** (「命令 → 调试」). Select **Generate CSV and JSON** (「生成 CSV 和 JSON」) and run it. The command output names the generated files.
3. Open **Files** (「文件」), click **Load directory** (「加载目录」), and preview or download `revenue.csv` and `revenue.json`. Use **SDK Debug Details** to inspect the calls for running the command and reading the files.

Stop the sandbox when you finish and clean up your test resources. The [10–15 minute demo (Chinese)](docs/demo.md) also covers live streaming, canceling background commands, web previews, and restoring snapshots.

### Evaluate it with your own workload

Replace the example with a representative script and sanitized test data. Check how long it takes to see the first output, whether logs and exit codes give you enough information to diagnose failures, and whether your downstream process can consume the output files. Then use the SDK examples to automate the same workflow in a small proof of concept. Create a sandbox, upload inputs, execute the script, and collect the results. This is a practical starting point for evaluating agent-generated code execution, on-demand data processing, or report generation.

When you're ready to scope a wider rollout, bring your expected concurrency, task duration, output volume, and target region to a conversation about compute shapes, service limits, and pricing. [Contact Oracle Cloud Sales](https://www.oracle.com/cloud/#contact-sales).

## Documentation

| Guide | Covers |
| --- | --- |
| [Local setup and configuration (Chinese)](docs/operations.md) | Startup, OCI connection settings, ports, and resource cleanup |
| [10–15 minute demo (Chinese)](docs/demo.md) | Sandbox creation, file generation, web previews, and snapshot restore |
| [Debugging and verification (Chinese)](docs/debugging.md) | SDK inspection, terminal and file handling, troubleshooting, and local tests |

The project is available under the [MIT License](LICENSE). Cloud resources are provisioned in your OCI project and are subject to applicable OCI charges.
