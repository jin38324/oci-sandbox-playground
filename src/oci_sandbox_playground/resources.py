from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query
from oci.generative_ai_sandbox import models as sdk
from pydantic import BaseModel, Field

from .debug import Call

router = APIRouter()
OCI = Annotated[Call, Depends(Call)]
Limit = Annotated[int, Query(ge=1)]


class Variable(BaseModel):
    name: str = Field(min_length=1)
    value: str = ""


class Name(BaseModel):
    display_name: str = Field(min_length=1)


class Sandbox(Name):
    runtime: Literal["python-3.11"] = "python-3.11"
    shape: Literal["SMALL", "MEDIUM", "LARGE"] = "SMALL"
    expiration_duration: str = "PT30M"
    publish_ports: list[str] = []
    environment_variables: list[Variable] = []
    snapshot_id: str | None = None


class Extension(BaseModel):
    minutes: int = Field(default=30, gt=0)


class Snapshot(BaseModel):
    sandbox_id: str = Field(min_length=1)
    expiration_duration: str = "P1D"


@router.get("/sandboxes")
def sandboxes(call: OCI, page: str | None = None, limit: Limit = 50):
    return call("list_sandboxes", project_id=call.config.project_id, page=page, limit=limit)


@router.post("/sandboxes")
def create(call: OCI, body: Sandbox):
    details = sdk.CreateSandboxDetails(
        runtime=body.runtime, shape=body.shape, display_name=body.display_name,
        expiration_duration=body.expiration_duration, publish_ports=body.publish_ports or None,
        environment_variables=[
            sdk.EnvironmentVariable(**var.model_dump()) for var in body.environment_variables
        ] or None,
        source=sdk.SandboxSnapshotSource(snapshot_id=body.snapshot_id) if body.snapshot_id else None,
    )
    return call("create_sandbox", project_id=call.config.project_id, create_sandbox_details=details)


@router.get("/sandboxes/{sandbox_id}")
def get(call: OCI, sandbox_id: str):
    return call("get_sandbox", sandbox_id=sandbox_id)


@router.patch("/sandboxes/{sandbox_id}")
def rename(call: OCI, sandbox_id: str, body: Name):
    return call("update_sandbox", sandbox_id=sandbox_id,
                update_sandbox_details=sdk.UpdateSandboxDetails(display_name=body.display_name))


@router.post("/sandboxes/{sandbox_id}/extend")
def extend(call: OCI, sandbox_id: str, body: Extension):
    return call("extend_sandbox", sandbox_id=sandbox_id,
                extend_sandbox_details=sdk.ExtendSandboxDetails(additional_duration=f"PT{body.minutes}M"))


@router.post("/sandboxes/{sandbox_id}/stop")
def stop(call: OCI, sandbox_id: str):
    return call("stop_sandbox", sandbox_id=sandbox_id,
                stop_sandbox_details=sdk.StopSandboxDetails(is_force=False))


@router.delete("/sandboxes/{sandbox_id}")
def delete(call: OCI, sandbox_id: str):
    return call("delete_sandbox", sandbox_id=sandbox_id)


@router.get("/snapshots")
def snapshots(call: OCI, page: str | None = None, limit: Limit = 50, sandbox_id: str | None = None):
    return call("list_sandbox_snapshots", project_id=call.config.project_id,
                sandbox_id=sandbox_id, page=page, limit=limit)


@router.post("/snapshots")
def snapshot(call: OCI, body: Snapshot):
    return call("create_sandbox_snapshot",
                create_sandbox_snapshot_details=sdk.CreateSandboxSnapshotDetails(**body.model_dump()))


@router.get("/snapshots/{snapshot_id}")
def get_snapshot(call: OCI, snapshot_id: str):
    return call("get_sandbox_snapshot", snapshot_id=snapshot_id)


@router.delete("/snapshots/{snapshot_id}")
def delete_snapshot(call: OCI, snapshot_id: str):
    return call("delete_sandbox_snapshot", snapshot_id=snapshot_id)
