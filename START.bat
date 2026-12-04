@echo off
cd /d "%~dp0"
echo Starting SchoolDesk. The first time takes a few minutes...
docker compose up --build -d
if errorlevel 1 (
  echo.
  echo Could not start. Make sure Docker Desktop is open and running.
  pause
  exit /b 1
)
echo Waiting for the app...
timeout /t 15 /nobreak >nul
start http://localhost:5273
echo SchoolDesk is running. If the page is blank, wait a moment and refresh.
pause
