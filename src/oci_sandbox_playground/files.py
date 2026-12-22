import json
import shlex
from pathlib import PurePosixPath
from urllib.parse import quote

from fastapi import APIRouter, Form, Response, UploadFile
from oci.generative_ai_sandbox.models import RunSandboxCommandDetails

from .debug import APIError
from .resources import OCI

router = APIRouter(prefix="/sandboxes/{sandbox_id}/files")

# This program runs inside OCI, never on the machine serving the playground.
LIST_DIRECTORY = """
import json, os, sys
rows = []
with os.scandir(sys.argv[1]) as entries:
    for item in entries:
        try:
            info = item.stat(follow_symlinks=False)
        except FileNotFoundError:
            continue
        rows.append(dict(name=item.name, is_dir=item.is_dir(follow_symlinks=False),
                         size=info.st_size, mtime=info.st_mtime))
print(json.dumps(rows, separators=(',', ':')))
""".strip()


def workspace_path(path: str):
    value = PurePosixPath(path)
    if not value.is_relative_to("/workspace") or ".." in value.parts or "\x00" in path:
        raise APIError(400, "InvalidPath", "请使用 /workspace 下的绝对路径")
    return str(value)


@router.get("")
def directory(call: OCI, sandbox_id: str, path: str = "/workspace"):
    command = "# Playground: list directory\n" + shlex.join(
        ["python3", "-c", LIST_DIRECTORY, workspace_path(path)]
    )
    result = call(
        "run_sandbox_command_and_wait", sandbox_id=sandbox_id, internal=True,
        run_sandbox_command_details=RunSandboxCommandDetails(command=command, timeout="PT30S"),
    )
    data = result["data"]
    output = data.get("output") or {}
    if data.get("exit_code") != 0:
        raise APIError(400, "DirectoryError", output.get("stderr") or "无法读取目录", result["debug"])
    try:
        result["data"] = json.loads(output["stdout"])
    except (ValueError, KeyError, TypeError) as exc:
        raise APIError(502, "InvalidListing", "目录输出不完整或格式异常", result["debug"]) from exc
    return result


@router.post("")
def write(call: OCI, sandbox_id: str, file: UploadFile, path: str = Form(...)):
    return call("write_sandbox_file", sandbox_id=sandbox_id, file_path=workspace_path(path),
                write_sandbox_file_content_details=file.file, upload_size=file.size or 0)


@router.get("/content")
def read(call: OCI, sandbox_id: str, path: str):
    result = call.invoke("read_sandbox_file", sandbox_id=sandbox_id, file_path=workspace_path(path))
    try:
        content = result.data.content
    except Exception as exc:
        raise call.failure(502, type(exc).__name__, "下载文件时连接中断") from exc
    finally:
        if hasattr(result.data, "close"):
            result.data.close()
    debug = call.debug({"file_path": path, "bytes": len(content)})
    return Response(content, media_type="application/octet-stream", headers={
        "X-Debug": quote(json.dumps(debug, ensure_ascii=False)),
        "Content-Disposition": "attachment; filename*=UTF-8''" + quote(PurePosixPath(path).name),
        "X-Content-Type-Options": "nosniff",
    })
