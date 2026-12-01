@echo off
rem Builds Local Whiteboard and opens it in your default browser.
rem Once open, you can install it as an app (Edge: "..." menu > Apps > Install this site as an app).
cd /d "%~dp0"

rem If an earlier Local Whiteboard server (e.g. "npm run dev" or a previous start.cmd) is still
rem running on port 5173, stop it so the fresh build can start. Other programs are left alone.
powershell -NoProfile -Command "Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { $p = Get-CimInstance Win32_Process -Filter ('ProcessId=' + $_.OwningProcess); if ($p.CommandLine -like '*local-whiteboard*vite*') { Write-Host 'Stopping the previous Local Whiteboard server...'; Stop-Process -Id $p.ProcessId -Force; Start-Sleep -Milliseconds 500 } }"

if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install || goto :error
)
call npm run app || goto :error
goto :eof

:error
echo.
echo Something went wrong. Check that Node.js is installed (node -v),
echo and that no other program is using port 5173.
pause
