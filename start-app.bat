@echo off
setlocal
rem Runs the SUMER server on your home network AND starts the phone app (Expo).
rem Scan the QR code that appears with the "Expo Go" app on Android or iPhone.

where /q dotnet
if not %errorlevel%==0 (
  echo .NET SDK was not found. Install it from https://dotnet.microsoft.com/download
  pause
  exit /b 1
)
where /q npm
if not %errorlevel%==0 (
  echo Node.js was not found. Install the LTS version from https://nodejs.org
  pause
  exit /b 1
)

echo Starting the SUMER server for phones on this Wi-Fi (port 8000)...
start "SUMER server" /d "%~dp0server" cmd /c "dotnet run --launch-profile http --urls http://0.0.0.0:8000"

cd /d "%~dp0mobile"
if not exist node_modules (
  echo Installing the app packages for the first time...
  call npm install
)
call npx expo start
