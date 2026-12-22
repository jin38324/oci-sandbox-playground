import argparse
import asyncio
import os
import socket
import webbrowser
from contextlib import asynccontextmanager
from pathlib import Path

import uvicorn
from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.staticfiles import StaticFiles
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import commands, files, resources
from .config import Config, create_client, load_config
from .debug import APIError, Call


@asynccontextmanager
async def lifespan(app):
    if app.state.browser_url:
        asyncio.get_running_loop().call_later(0.5, webbrowser.open, app.state.browser_url)
    yield


app = FastAPI(title="OCI Sandbox Playground", lifespan=lifespan, docs_url=None, redoc_url=None)
app.state.config_path = Path.cwd() / "config.local.json"
app.state.client_factory = create_client
app.state.browser_url = None
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost", "testserver"])


@app.middleware("http")
async def local_only(request: Request, call_next):
    # Keep unrelated sites from submitting commands or uploads to the local SDK.
    origin = request.headers.get("origin")
    if origin and origin != f"{request.url.scheme}://{request.url.netloc}":
        return APIError(403, "Origin", "仅允许同源请求").response()
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(APIError)
async def api_error(request, exc):
    return exc.response()


@app.exception_handler(HTTPException)
async def http_error(request, exc):
    return APIError(exc.status_code, "RequestError", exc.detail).response()


@app.exception_handler(RequestValidationError)
async def invalid(request, exc):
    first = exc.errors()[0]
    key = ".".join(map(str, first["loc"]))
    return APIError(422, "ValidationError", f"{key} · {first['msg']}").response()


@app.get("/api/config")
def settings(request: Request):
    return {"data": load_config(request.app.state.config_path).public()}


@app.put("/api/config")
def save_settings(request: Request, body: Config):
    try:
        body.save(request.app.state.config_path)
    except OSError as exc:
        raise HTTPException(500, "无法保存 config.local.json，请检查目录写入权限") from exc
    return {"data": body.public()}


@app.post("/api/connection/test")
def connection(request: Request, body: Config | None = None):
    config = body or load_config(request.app.state.config_path)
    return Call(request, config)("list_sandboxes", project_id=config.project_id, limit=1)


for router in (resources.router, commands.router, files.router):
    app.include_router(router, prefix="/api")
app.mount("/", StaticFiles(directory=Path(__file__).resolve().parent / "static", html=True), name="ui")


def available_port(preferred=None):
    candidates = [preferred] if preferred is not None else range(8765, 8795)
    for port in candidates:
        if not 1 <= port <= 65535:
            raise SystemExit("端口必须在 1 至 65535 之间")
        with socket.socket() as probe:
            try:
                probe.bind(("127.0.0.1", port))
            except OSError as exc:
                if preferred is not None:
                    raise SystemExit(f"端口 {port} 不可用，请通过 --port 指定其他端口。{exc}") from exc
            else:
                return port
    raise SystemExit("8765 至 8794 均不可用，请用 --port 指定其他端口")


def main():
    # SDK 2.194 also retries header parsing failures below its normal retry strategy.
    os.environ["OCI_HEADER_PARSING_ERROR_MAX_RETRIES"] = "0"
    parser = argparse.ArgumentParser(description=app.title)
    parser.add_argument("--port", type=int, help="指定端口，默认从 8765 开始选择可用端口")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    args.port = available_port(args.port)
    url = f"http://127.0.0.1:{args.port}"
    app.state.browser_url = None if args.no_browser else url
    print(f"\n{app.title}\n\nLocal     {url}")
    try:
        config = load_config(app.state.config_path)
        print(f"Profile   {config.profile}\nRegion    {config.region}")
    except HTTPException as exc:
        print(exc.detail)
    print("\nPress Ctrl+C to stop.\n", flush=True)
    uvicorn.run(app, host="127.0.0.1", port=args.port, access_log=False)


if __name__ == "__main__":
    main()
