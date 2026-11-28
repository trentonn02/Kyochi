@echo off
rem Launches the Kyouchi app: starts the local server (if not already running) and opens it in the browser.
title Kyouchi
cd /d "%~dp0.."
set "PATH=%CD%\tools\node;%PATH%"

if not exist "node_modules\vite" (
  echo Installing dependencies for the first run...
  call npm install || goto :fail
)

netstat -ano | findstr /r /c:":5173 .*LISTENING" >nul
if %errorlevel%==0 (
  echo Kyouchi is already running - opening it in your browser.
  start "" http://localhost:5173/
  timeout /t 3 >nul
  exit /b 0
)

echo Starting Kyouchi at http://localhost:5173/  (close this window to stop it)
node node_modules\vite\bin\vite.js --port 5173 --open
goto :eof

:fail
echo.
echo Something went wrong. Press any key to close.
pause >nul
