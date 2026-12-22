import codecs
import json
from typing import Literal

from fastapi import APIRouter
from fastapi.responses import StreamingResponse
from oci.generative_ai_sandbox import models as sdk
from pydantic import BaseModel, Field
from starlette.background import BackgroundTask

from .resources import OCI, Limit

router = APIRouter(prefix="/sandboxes/{sandbox_id}/commands")


class Command(BaseModel):
    command: str = Field(min_length=1)
    cwd: str = "/workspace"
    timeout: int = Field(default=60, gt=0)
    mode: Literal["wait", "background", "stream"] = "wait"

    def arguments(self, sandbox_id):
        return {
            "sandbox_id": sandbox_id, "wait_seconds": self.timeout,
            "run_sandbox_command_details": sdk.RunSandboxCommandDetails(
                command=self.command, cwd=self.cwd, timeout=f"PT{self.timeout}S",
            ),
        }


@router.get("")
def history(call: OCI, sandbox_id: str, page: str | None = None, limit: Limit = 30):
    return call("list_sandbox_command", sandbox_id=sandbox_id, page=page, limit=limit,
                sort_by="timeCreated", sort_order="DESC")


@router.post("")
def run(call: OCI, sandbox_id: str, body: Command):
    method = "run_sandbox_command" if body.mode == "background" else "run_sandbox_command_and_wait"
    return call(method, **body.arguments(sandbox_id))


def parse_events(chunks):
    decoder = codecs.getincrementaldecoder("utf-8")()
    pending = ""
    for chunk in chunks:
        pending += decoder.decode(chunk)
        while "\n" in pending:
            line, pending = pending.split("\n", 1)
            if line.strip():
                yield json.loads(line)
    pending += decoder.decode(b"", final=True)
    if pending.strip():
        yield json.loads(pending)


def ndjson(value):
    return json.dumps(value, ensure_ascii=False) + "\n"


def stream_events(call, raw):
    count = 0
    final = None
    try:
        # A chunked HTTP response can flush each event long before the command exits.
        chunks = raw.iter_content(chunk_size=None) if hasattr(raw, "iter_content") else raw
        for event in parse_events(chunks):
            count += 1
            if event["event"] == "FINISHED":
                final = event
            yield ndjson(event)
        if final is None:
            raise EOFError("FINISHED")
    except Exception as exc:
        failure = call.failure(502, type(exc).__name__, "命令事件流中断，云端命令可能仍在运行，请查看命令历史")
        yield ndjson({"event": "ERROR", **failure.body})
        return
    yield ndjson({"event": "DEBUG", "debug": call.debug({"events": count, "finished": final})})


@router.post("/stream")
def stream(call: OCI, sandbox_id: str, body: Command):
    response = call.invoke("run_sandbox_command_and_stream", **body.arguments(sandbox_id))
    raw = response.data
    return StreamingResponse(
        stream_events(call, raw), media_type="application/x-ndjson",
        headers={"Cache-Control": "no-store"},
        background=BackgroundTask(raw.close) if hasattr(raw, "close") else None,
    )


@router.get("/{command_id}")
def command(call: OCI, sandbox_id: str, command_id: str):
    return call("get_sandbox_command", sandbox_id=sandbox_id, command_id=command_id)


@router.get("/{command_id}/output")
def output(call: OCI, sandbox_id: str, command_id: str):
    return call("get_sandbox_command_output", sandbox_id=sandbox_id, command_id=command_id)


@router.post("/{command_id}/cancel")
def cancel(call: OCI, sandbox_id: str, command_id: str):
    return call("cancel_sandbox_command", sandbox_id=sandbox_id, command_id=command_id,
                cancel_sandbox_command_details=sdk.CancelSandboxCommandDetails(signal="SIGTERM"))
