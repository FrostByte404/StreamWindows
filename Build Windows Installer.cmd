@echo off
pushd "%~dp0" || exit /b 1
call native\windows\package.cmd --open
if errorlevel 1 pause
popd
