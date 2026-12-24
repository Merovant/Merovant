@echo off
rem Gives MCP a public HTTPS address while this window is open. Start.cmd must be running.
ngrok http 48163 --inspect=false
pause
