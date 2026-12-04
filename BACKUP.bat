@echo off
cd /d "%~dp0"
if not exist backups mkdir backups
for /f %%i in ('powershell -NoProfile -Command "Get-Date -Format yyyy-MM-dd_HH-mm-ss"') do set STAMP=%%i
docker compose exec -T db sh -c "pg_dump -U $POSTGRES_USER -Fc -f /tmp/backup.dump $POSTGRES_DB"
if errorlevel 1 goto fail
docker compose cp db:/tmp/backup.dump "backups\school_%STAMP%.dump"
if errorlevel 1 goto fail
echo Backup saved in the backups folder.
pause
exit /b 0
:fail
echo Backup failed. Start SchoolDesk first.
pause
