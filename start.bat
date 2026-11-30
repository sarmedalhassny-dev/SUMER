@echo off
setlocal
cd /d "%~dp0server"

where /q dotnet
if not %errorlevel%==0 (
  echo .NET SDK was not found. Install it from https://dotnet.microsoft.com/download
  pause
  exit /b 1
)

echo Starting SUMER at http://localhost:8000  (admin: http://localhost:8000/admin/)
start "" cmd /c "timeout /t 4 >nul & start http://localhost:8000/"
dotnet run --launch-profile http
