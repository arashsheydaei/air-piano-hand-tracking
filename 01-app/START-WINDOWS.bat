@echo off
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8094"
  node serve.cjs
  goto :eof
)
where py >nul 2>nul
if %errorlevel%==0 (
  start "" /b cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8094"
  py -m http.server 8094 --bind 127.0.0.1
  goto :eof
)
echo Install Node.js from https://nodejs.org then try again.
pause
