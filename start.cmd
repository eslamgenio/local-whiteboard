@echo off
rem Builds Local Whiteboard and opens it in your default browser.
rem Once open, you can install it as an app (Edge: "..." menu > Apps > Install this site as an app).
cd /d "%~dp0"
if not exist node_modules (
  echo Installing dependencies, first run only...
  call npm install || goto :error
)
call npm run app || goto :error
goto :eof

:error
echo.
echo Something went wrong. Check that Node.js is installed (node -v),
echo and that nothing else is using port 5173 (for example "npm run dev").
pause
