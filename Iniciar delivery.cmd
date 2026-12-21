@echo off
setlocal
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>&1
if errorlevel 1 (
  echo Instale o Node.js 24 e abra este arquivo novamente.
  goto :erro
)
if not exist "node_modules\.package-lock.json" (
  call npm.cmd ci
  if errorlevel 1 goto :erro
)
echo Mantenha esta janela aberta enquanto usa o delivery.
call npm.cmd start
if errorlevel 1 goto :erro
exit /b 0
:erro
pause
exit /b 1
