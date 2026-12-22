@echo off
setlocal
title OCI Sandbox Playground
pushd "%~dp0" || (
    echo Could not open the project directory.
    pause
    exit /b 1
)

where.exe uv.exe >nul 2>&1
if errorlevel 1 (
    echo uv was not found on PATH. Install uv and open this file again.
    popd
    pause
    exit /b 1
)

set "PYTHONUTF8=1"
uv.exe run playground %*
set "playground_exit=%errorlevel%"
popd
if not "%playground_exit%"=="0" (
    echo.
    echo Playground exited with code %playground_exit%.
    pause
)
exit /b %playground_exit%
