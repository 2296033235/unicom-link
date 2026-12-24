@echo off
setlocal
cd /d "%~dp0"
if not exist "dist\service.cjs" (echo Build missing. Run npm ci and npm run build. & pause & exit /b 1)
set "LINK_NODE=%CD%\runtime\node.exe"
if not exist "%LINK_NODE%" set "LINK_NODE=node.exe"
powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference = 'Stop'; Start-Process -FilePath $env:LINK_NODE -ArgumentList 'dist/service.cjs','--open','--review' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden"
if errorlevel 1 (echo Failed to launch. Please extract the entire folder to a writable location. & pause & exit /b 1)
endlocal
