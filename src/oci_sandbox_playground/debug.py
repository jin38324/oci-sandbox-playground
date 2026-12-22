"""Use the same model instances for OCI calls and their Python examples."""

import time
from datetime import datetime, timezone
from pathlib import PurePosixPath

import oci
from fastapi import Depends, Request
from fastapi.responses import JSONResponse

from .config import Config, current_config

MASK = "***"
SENSITIVE = {"authorization", "private_key", "key_content", "pass_phrase", "token", "password"}


def redact(value):
    if isinstance(value, dict):
        result = {}
        for key, v in value.items():
            if key.lower() in SENSITIVE:
                v = MASK
            elif key in ("environment_variables", "environmentVariables") and v:
                v = [{"name": var.get("name"), "value": MASK} for var in v]
            result[key] = redact(v)
        return result
    if isinstance(value, list):
        return [redact(v) for v in value]
    return value


def expression(value, indent=4):
    if isinstance(value, list):
        return "[" + ", ".join(expression(v, indent) for v in value) + "]"
    if hasattr(value, "swagger_types"):
        fields = []
        for key in value.swagger_types:
            item = getattr(value, key)
            if item is None:
                continue
            if type(value).__name__ == "EnvironmentVariable" and key == "value":
                item = MASK
            fields.append(" " * (indent + 4) + f"{key}={expression(item, indent+4)},\n")
        return type(value).__name__ + "(\n" + "".join(fields) + " " * indent + ")"
    return repr(value)


def example(method, params):
    lines = []
    for key, value in params.items():
        if key == "write_sandbox_file_content_details":
            name = PurePosixPath(params["file_path"]).name
            text = f"Path({name!r}).read_bytes()"
        else:
            text = expression(value)
        lines.append(f"    {key}={text},")
    tail = "print(response.data)"
    if method == "read_sandbox_file":
        name = PurePosixPath(params["file_path"]).name
        tail = f"Path({name!r}).write_bytes(response.data.content)"
    elif method == "run_sandbox_command_and_stream":
        tail = "for line in response.data.iter_lines(chunk_size=1):\n    if line:\n        print(json.loads(line))"
    return f"response = client.{method}(\n" + "\n".join(lines) + "\n)\n" + tail


def initialization(config):
    return f"""import json
import os
from pathlib import Path
import oci
from oci.generative_ai_sandbox import GenerativeAiSandboxClient
from oci.generative_ai_sandbox.models import *

os.environ["OCI_HEADER_PARSING_ERROR_MAX_RETRIES"] = "0"
config = oci.config.from_file(profile_name={config.profile!r})
config["region"] = {config.region!r}
client = GenerativeAiSandboxClient(
    config=config,
    service_endpoint={config.service_endpoint!r},
    retry_strategy=oci.retry.NoneRetryStrategy(),
)
project_id = {config.project_id!r}"""


class APIError(Exception):
    def __init__(self, status, code, message, debug=None):
        self.status = status
        self.body = {"error": {"code": code, "message": message}, "debug": debug}

    def response(self):
        return JSONResponse(self.body, status_code=self.status)


class Call:
    """Request-scoped context. No client or account state is shared between requests."""

    def __init__(self, request: Request, config: Config = Depends(current_config)):
        self.config = config
        self.factory = request.app.state.client_factory

    def invoke(self, method, *, internal=False, upload_size=None, wait_seconds=0, **params):
        if not self.config.project_id:
            raise APIError(400, "MissingProject", "请在设置中填写 Project OCID")
        self.started = time.perf_counter()
        params = {k: v for k, v in params.items() if v is not None}
        shown = params.copy()
        if upload_size is not None:
            shown["write_sandbox_file_content_details"] = {"bytes": upload_size}
        self.meta = {
            "method": method, "request": redact(oci.util.to_dict(shown)),
            "code": example(method, params), "init": initialization(self.config),
            "timestamp": datetime.now(timezone.utc).isoformat(), "internal": internal,
            "status": None, "request_id": None,
        }
        try:
            client = self.factory(self.config)
        except Exception as exc:
            # SDK configuration exceptions can embed the entire profile.
            raise self.failure(400, type(exc).__name__, "无法加载 OCI 配置，请检查 Profile、私钥和配置文件") from exc
        try:
            if wait_seconds and hasattr(client, "base_client"):
                client.base_client.timeout = (10, wait_seconds + 60)
            response = getattr(client, method)(**params)
        except oci.exceptions.ServiceError as exc:
            self.meta["request_id"] = exc.request_id
            message = exc.message
            for var in getattr(params.get("create_sandbox_details"), "environment_variables", None) or []:
                if var.value:
                    message = message.replace(var.value, MASK)
            raise self.failure(exc.status, exc.code, message) from exc
        except Exception as exc:
            raise self.failure(502, type(exc).__name__, "OCI 请求失败，请检查端点、网络及超时设置") from exc
        self.meta.update(status=response.status, request_id=response.headers.get("opc-request-id"))
        return response

    def debug(self, response):
        return {**self.meta, "response": response,
                "elapsed_ms": round((time.perf_counter() - self.started) * 1000)}

    def failure(self, status, code, message):
        self.meta["status"] = status
        return APIError(status, code, message, self.debug({"code": code, "message": message}))

    def __call__(self, method, **params):
        response = self.invoke(method, **params)
        data = redact(oci.util.to_dict(response.data))
        return {
            "data": data["items"] if isinstance(data, dict) and "items" in data else data,
            "debug": self.debug(data), "next_page": response.headers.get("opc-next-page"),
        }
