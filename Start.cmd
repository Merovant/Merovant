@echo off
cd /d "%~dp0"
if not exist node_modules\ethers call npm.cmd ci --ignore-scripts --no-audit --no-fund
if errorlevel 1 (pause & exit /b 1)
call npm.cmd start
pause
