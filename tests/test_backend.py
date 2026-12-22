import ast
import json
import os
import shlex
from unittest.mock import Mock
from urllib.parse import unquote

import oci
import pytest
from fastapi.testclient import TestClient
from oci.generative_ai_sandbox import GenerativeAiSandboxClient, models
from oci.response import Response
from starlette.datastructures import State

from oci_sandbox_playground.config import Config
from oci_sandbox_playground.main import app, main


@pytest.fixture
def local(monkeypatch, tmp_path):
    """Run real OCI method validation against a fake transport, with no signer or network."""
    transport = Mock()
    transport.get_preferred_retry_strategy.return_value = oci.retry.NoneRetryStrategy()
    send = transport.call_api
    send.return_value = Response(200, {"opc-request-id": "r1"}, None, None)
    sdk = GenerativeAiSandboxClient.__new__(GenerativeAiSandboxClient)
    sdk.retry_strategy = oci.retry.NoneRetryStrategy()
    sdk.base_client = transport
    config_path = tmp_path / "config.json"
    Config(project_id="demo").save(config_path)
    monkeypatch.setattr(app, "state", State({
        "config_path": config_path, "client_factory": lambda config: sdk, "browser_url": None,
    }))
    monkeypatch.setattr("oci_sandbox_playground.config.Path.home", lambda: tmp_path)
    with TestClient(app) as client:
        yield client, send


def test_config(local, tmp_path):
    api, send = local
    (tmp_path / ".oci").mkdir()
    (tmp_path / ".oci/config").write_text("[ALT]\npass_phrase=hidden\n", encoding="utf-8")
    read = api.get("/api/config")
    assert "hidden" not in read.text
    assert read.json()["data"]["profiles"] == ["DEFAULT", "ALT"]
    config = {"profile": "ALT", "region": "eu-frankfurt-1", "project_id": "test-project",
              "projects": [{"name": "演示", "project_id": "test-project"}]}
    assert api.put("/api/config", json=config).status_code == 200
    assert api.get("/api/config").json()["data"]["projects"] == config["projects"]
    assert api.put("/api/config", json={"endpoint": "https://u:pass@example.com"}).status_code == 422
    assert api.post("/api/connection/test").status_code == 200
    assert send.call_args.kwargs["query_params"]["projectId"] == "test-project"
    assert api.post("/api/connection/test", json={"project_id": "other"}).status_code == 200
    assert send.call_args.kwargs["query_params"]["projectId"] == "other"


def test_missing_config_and_external_submit(local):
    api, send = local
    app.state.config_path.unlink()
    assert api.get("/api/config").json()["data"]["project_id"] == ""
    assert api.get("/api/sandboxes").status_code == 400
    assert api.post("/api/sandboxes", headers={"Origin": "https://example.com"}).status_code == 403
    send.assert_not_called()


@pytest.mark.parametrize("args,port,opens", [([], 8765, True), (["--port", "9000", "--no-browser"], 9000, False)])
def test_cli(monkeypatch, tmp_path, args, port, opens):
    monkeypatch.setenv("OCI_HEADER_PARSING_ERROR_MAX_RETRIES", "2")
    monkeypatch.setattr(app, "state", State({"config_path": tmp_path / "cfg.json"}))
    monkeypatch.setattr("sys.argv", ["playground", *args])
    monkeypatch.setattr("oci_sandbox_playground.main.available_port", lambda preferred: preferred or 8765)
    server = Mock()
    monkeypatch.setattr("oci_sandbox_playground.main.uvicorn.run", server)
    main()
    assert os.environ["OCI_HEADER_PARSING_ERROR_MAX_RETRIES"] == "0"
    server.assert_called_once_with(app, host="127.0.0.1", port=port, access_log=False)
    assert app.state.browser_url == ("http://127.0.0.1:8765" if opens else None)


def test_busy_port(monkeypatch):
    from oci_sandbox_playground.main import available_port
    socket = Mock()
    probe = socket.return_value.__enter__ = Mock()
    socket.return_value.__exit__ = Mock(return_value=False)
    probe.return_value.bind.side_effect = [OSError("busy"), None, OSError("busy")]
    monkeypatch.setattr("oci_sandbox_playground.main.socket.socket", socket)
    assert available_port() == 8766
    with pytest.raises(SystemExit, match="8765 不可用"):
        available_port(8765)


def test_client_creation(local, monkeypatch):
    from oci_sandbox_playground.config import create_client

    read_config = Mock(return_value={"region": "original"})
    build = Mock()
    monkeypatch.setattr("oci_sandbox_playground.config.oci.config.from_file", read_config)
    monkeypatch.setattr("oci_sandbox_playground.config.GenerativeAiSandboxClient", build)
    create_client(Config(profile="ALT", region="us-chicago-1"))
    read_config.assert_called_once_with(profile_name="ALT")
    client = build.call_args.kwargs
    assert client["config"]["region"] == "us-chicago-1"
    assert client["service_endpoint"] == "https://inference.generativeai.us-chicago-1.oci.oraclecloud.com"
    assert isinstance(client["retry_strategy"], oci.retry.NoneRetryStrategy)


def test_credential_error(local):
    api, send = local
    app.state.client_factory = Mock(side_effect=ValueError("private config"))
    response = api.get("/api/sandboxes")
    assert response.status_code == 400
    assert "private config" not in response.text
    send.assert_not_called()


def test_list(local):
    api, send = local
    send.return_value.data = models.SandboxCollection(items=[
        models.SandboxSummary(id="sbx-1", lifecycle_state="RUNNING")
    ])
    send.return_value.headers["opc-next-page"] = "page2"
    result = api.get("/api/sandboxes?page=page1&limit=5").json()
    assert result["data"][0]["lifecycle_state"] == "RUNNING"
    assert result["next_page"] == "page2"
    assert send.call_args.kwargs["query_params"]["page"] == "page1"
    assert result["debug"]["request_id"] == "r1"


def test_create_and_restore(local):
    api, send = local
    send.return_value.data = models.Sandbox(id="sbx-1", environment_variables=[
        models.EnvironmentVariable(name="SECRET", value="hidden")
    ])
    body = {"display_name": "恢复", "publish_ports": ["8080"], "snapshot_id": "snap-1",
            "environment_variables": [{"name": "SECRET", "value": "hidden"}]}
    response = api.post("/api/sandboxes", json=body)
    assert response.status_code == 200
    assert "hidden" not in response.text
    details = send.call_args.kwargs["body"]
    assert details.source.snapshot_id == "snap-1"
    assert details.environment_variables[0].value == "hidden"
    assert details.publish_ports == ["8080"]
    debug = response.json()["debug"]
    assert "SandboxSnapshotSource" in debug["code"]
    assert debug["request"]["create_sandbox_details"]["source"]["source_type"] == "SNAPSHOT"
    ast.parse(debug["init"] + "\n" + debug["code"])
    api.post("/api/sandboxes", json={"display_name": "demo"})
    assert send.call_args.kwargs["body"].source is None


@pytest.mark.parametrize("method,path,body,operation", [
    ("GET", "sandboxes/s", None, "get_sandbox"),
    ("PATCH", "sandboxes/s", {"display_name": "new"}, "update_sandbox"),
    ("POST", "sandboxes/s/extend", {"minutes": 10}, "extend_sandbox"),
    ("POST", "sandboxes/s/stop", {}, "stop_sandbox"),
    ("DELETE", "sandboxes/s", None, "delete_sandbox"),
    ("GET", "snapshots?sandbox_id=s", None, "list_sandbox_snapshots"),
    ("POST", "snapshots", {"sandbox_id": "s"}, "create_sandbox_snapshot"),
    ("GET", "snapshots/p", None, "get_sandbox_snapshot"),
    ("DELETE", "snapshots/p", None, "delete_sandbox_snapshot"),
    ("GET", "sandboxes/s/commands", None, "list_sandbox_command"),
    ("GET", "sandboxes/s/commands/c", None, "get_sandbox_command"),
    ("GET", "sandboxes/s/commands/c/output", None, "get_sandbox_command_output"),
    ("POST", "sandboxes/s/commands/c/cancel", {}, "cancel_sandbox_command"),
    ("POST", "sandboxes/s/commands", {"command": "ls"}, "run_sandbox_command_and_wait"),
    ("POST", "sandboxes/s/commands", {"command": "ls", "mode": "background"}, "run_sandbox_command"),
])
def test_sdk_operation(local, method, path, body, operation):
    api, send = local
    response = api.request(method, "/api/" + path, json=body)
    assert response.status_code == 200, response.text
    assert send.call_args.kwargs["operation_name"] == operation
    debug = response.json()["debug"]
    assert debug["method"] == operation
    ast.parse(debug["code"])


@pytest.mark.parametrize("status", [401, 403, 404, 429, 500, 504])
def test_service_errors(local, status):
    api, send = local
    send.side_effect = oci.exceptions.ServiceError(status, "code", {"opc-request-id": "abc"}, "message")
    response = api.post("/api/sandboxes", json={"display_name": "demo"})
    assert response.status_code == status
    assert response.json()["error"] == {"code": "code", "message": "message"}
    assert response.json()["debug"]["request_id"] == "abc"
    send.assert_called_once()


def test_timeout_and_no_retry(local):
    api, send = local
    send.side_effect = TimeoutError("sensitive content")
    response = api.post("/api/sandboxes/s/commands", json={"command": "pwd", "timeout": 12})
    assert response.status_code == 502
    assert "sensitive content" not in response.text
    assert send.call_args.kwargs["body"].timeout == "PT12S"
    send.assert_called_once()


def test_stream(local):
    api, send = local
    stream = Mock()
    raw = '{"event":"STDOUT","data":"中文"}\r\n\n{"event":"STDERR","data":"!"}\n{"event":"FINISHED","exitCode":1}'.encode()
    split = raw.index("文".encode()) + 1
    stream.iter_content.return_value = [raw[:split], raw[split:]]
    send.return_value.data = stream
    response = api.post("/api/sandboxes/s/commands/stream", json={"command": "pwd"})
    events = [json.loads(line) for line in response.iter_lines()]
    assert [row["event"] for row in events] == ["STDOUT", "STDERR", "FINISHED", "DEBUG"]
    assert events[0]["data"] == "中文"
    assert events[-1]["debug"]["response"]["finished"]["exitCode"] == 1
    stream.close.assert_called_once()


def test_stream_interrupted(local):
    api, send = local
    send.return_value.data = [b'{"event":"STARTED"}\n']
    response = api.post("/api/sandboxes/s/commands/stream", json={"command": "ls"})
    assert json.loads(response.text.splitlines()[-1])["event"] == "ERROR"
    send.assert_called_once()


def test_file_roundtrip(local):
    api, send = local
    path = "/workspace/图 片.png"
    content = b"\x00\xff\xfehidden"
    result = api.post("/api/sandboxes/s/files", data={"path": path}, files={"file": ("file", content)})
    assert result.status_code == 200
    assert "hidden" not in result.text
    assert result.json()["debug"]["request"]["write_sandbox_file_content_details"]["bytes"] == len(content)
    assert send.call_args.kwargs["query_params"]["filePath"] == path
    send.return_value.data = Mock(content=content)
    result = api.get("/api/sandboxes/s/files/content", params={"path": path})
    assert result.content == content
    assert json.loads(unquote(result.headers["X-Debug"]))["response"]["file_path"] == path


def test_directory(local):
    api, send = local
    send.return_value.data = models.SandboxCommand(exit_code=0, output=models.SandboxCommandOutput(
        stdout='[{"name":"中文.txt","is_dir":false}]'))
    path = "/workspace/测试 ' 空格"
    result = api.get("/api/sandboxes/s/files", params={"path": path}).json()
    assert result["data"][0]["name"] == "中文.txt"
    assert result["debug"]["internal"]
    assert shlex.split(send.call_args.kwargs["body"].command, comments=True)[-1] == path
    assert api.get("/api/sandboxes/s/files?path=/workspace/../etc").status_code == 400
    send.assert_called_once()
