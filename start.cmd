@echo off
rem Starts Local Whiteboard and opens it in your default browser.
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install || goto :error
)
call npm run dev -- --open
goto :eof

:error
echo.
echo Something went wrong. Check that Node.js is installed: node -v
pause
