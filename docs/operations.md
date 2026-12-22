# 本地运行与配置

在浏览器中管理 OCI Generative AI Sandbox，运行 Shell 和 Python、传输工作区文件、保存快照，并查看每一步对应的 Python SDK 调用。

**应用运行在本机，沙箱和命令运行在真实 OCI 项目中。** 打开首页不会自动请求 OCI。点击「连接项目」「测试连接」或「保存并连接」才会发起云端查询。创建沙箱和快照可能产生费用。关闭浏览器或本地服务不会停止云端资源。

## 启动

在 Windows 上，双击项目根目录的 [Start Playground.cmd](../Start%20Playground.cmd) 即可启动并打开浏览器。启动失败时，窗口会保留错误信息。

也可以在项目目录中用 [uv](https://docs.astral.sh/uv/) 从终端启动。

```powershell
uv run playground
```

首次运行由 uv 准备 Python 3.12 和锁定的依赖，需要能访问对应的软件源。默认打开 [本地工作台](http://127.0.0.1:8765)。如果端口已被占用，会从 8765 至 8794 选择首个可用端口，请以终端显示的地址为准。前端库随项目提供，无需 Node.js 或前端编译。按 `Ctrl+C` 退出本地服务。

需要更换端口或手动打开浏览器时，可以这样启动。

```powershell
uv run playground --port 9000 --no-browser
```

## 连接项目

1. 在本机准备 OCI Python SDK 可读取的 API 签名配置。Windows 上的默认文件为 `$HOME\.oci\config`。确认所选 Profile 的私钥路径、用户、租户和指纹有效。参见 [OCI SDK 配置文件](https://docs.oracle.com/en-us/iaas/Content/API/Concepts/sdkconfig.htm)。
2. 选择已启用 Sandbox 的 Generative AI Project，确认所在 Region 和当前用户的[资源权限](https://docs.oracle.com/en-us/iaas/Content/generative-ai/sandbox-permissions.htm)。创建项目、开通功能和 IAM 配置在 OCI 控制台中完成。
3. 打开「设置」，检查 Profile、Region 与 Project OCID。可以保存项目别名，方便演示时切换。默认使用 `DEFAULT` 和 `us-chicago-1`。Service Endpoint 留空时按 Region 生成，只有在知道目标地址时才填写可信的 HTTPS 服务地址。
4. 点击「保存并连接」。已有正确配置时，可在首页直接点击「连接项目」。先核对项目，再创建沙箱。

设置保存在项目根目录的 `config.local.json`，格式见 [config.example.json](../config.example.json)。新副本没有本机配置时，可直接从设置面板填写。应用不依赖原始 Notebook。私钥由后端 OCI SDK 读取，请勿把密钥放入项目文件或示例脚本。

## 运行与资源清理

- 从项目根目录运行 `uv run playground`。Windows 双击脚本会自动切换到该目录。程序从启动目录读取和保存 `config.local.json`。
- 本地服务监听 `127.0.0.1`。完成演示后，先下载需要保留的结果，再停止并清理云端沙箱和快照。
- 查阅[调试与验证](debugging.md)了解连接错误和命令问题的排查方法。
