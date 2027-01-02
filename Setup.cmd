@echo off
setlocal EnableExtensions DisableDelayedExpansion
title StreamWindows 1.3.4 - Unified installer
set "NoDefaultCurrentDirectoryInExePath=1"
if not defined LOCALAPPDATA exit /b 1
pushd "%~dp0" || exit /b 1
if not exist "installer.mjs" goto missing
if not exist "plugin-files.txt" goto missing
for /f "usebackq delims=" %%F in ("plugin-files.txt") do if not exist "streamWindows\%%F" goto missing
set "SW_MODE=setup"
if /i "%~1"=="--tools-only" set "SW_MODE=tools"
if /i "%~1"=="--check" set "SW_MODE=check"
set "SW_TARGET="
if /i "%~1"=="--desktop" (
    set "SW_MODE=desktop"
    set "SW_TARGET=Desktop"
    goto cache
)
echo.
echo  StreamWindows 1.3.4    /    Windows desktop
echo  -------------------------------------------
echo  1. Vencord
echo  2. Equicord
echo  Q. Quit
echo.
echo Setup checks Git, Node.js, npm and pnpm. It downloads missing tools.
echo You decide separately whether to apply the build to Discord.
echo.
choice.exe /c 12Q /n /m "Choose a client [1/2/Q] "
if errorlevel 3 goto success
if errorlevel 2 (set "SW_TARGET=Equicord") else if errorlevel 1 (set "SW_TARGET=Vencord") else goto success
:cache
set "SW_CACHE=%LOCALAPPDATA%\StreamWindows\tools"
set "SW_NODE=24.24.0"

set "SW_ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "SW_ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%SW_ARCH%"=="AMD64" goto x64
if /i "%SW_ARCH%"=="ARM64" goto arm64
echo This installer supports Windows x64 and ARM64.
goto failed
:x64
set "SW_ARCH=x64"
set "SW_SHA=97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc"
goto begin
:arm64
set "SW_ARCH=arm64"
set "SW_SHA=e182bd1026a6811c5ef22d8380dcc0bbb78006f752ee911f830f9b418e0da22f"
:begin
set "SW_FOLDER=node-v%SW_NODE%-win-%SW_ARCH%"
set "SW_ZIP=%SW_CACHE%\%SW_FOLDER%.zip"

set "PATH=%SW_CACHE%\%SW_FOLDER%;%PATH%"
set "SW_MISSING="
echo.
echo StreamWindows - %SW_TARGET% prerequisites
echo Portable tools folder: "%SW_CACHE%"
echo.
echo [1/3] Git
git.exe --version 2>nul
if not errorlevel 1 goto node
call :gitpath
git.exe --version 2>nul
if not errorlevel 1 goto node
if /i "%SW_MODE%"=="desktop" if "%SW_ACTION%"=="probe" (
    echo SWPLAN^|git^|%SW_CLIENT%^|^|Unknown^|Install Git for Windows, then reopen the installer.
    goto success
)
if /i "%SW_MODE%"=="desktop" goto giterror
echo Git is missing. Setup uses Windows Package Manager to install Git.Git.
set "SW_MISSING=1"
if /i "%SW_MODE%"=="check" goto node
where.exe winget.exe >nul 2>&1 || goto giterror
winget.exe install --id Git.Git --exact --source winget
if errorlevel 1 goto giterror
call :gitpath
git.exe --version || goto giterror

:node
echo.
echo [2/3] Node.js and npm
call :nodeok
if not errorlevel 1 goto pnpm
if /i "%SW_MODE%"=="desktop" if "%SW_ACTION%"=="probe" (
    echo SWPLAN^|prepare^|%SW_CLIENT%^|^|Unknown^|Setup will download Node.js and verify your selection before building.
    goto success
)
echo A portable copy of Node.js %SW_NODE% with npm is needed.
set "SW_MISSING=1"
if /i "%SW_MODE%"=="check" goto pnpm
if not exist "%SW_CACHE%\" mkdir "%SW_CACHE%"
if not exist "%SW_CACHE%\" goto failed
if not exist "%SW_ZIP%" goto download
call :verify
if not errorlevel 1 goto extract
:download
if /i "%SW_MODE%"=="desktop" echo SWPHASE^|runtime
echo Fetching the Windows %SW_ARCH% archive from nodejs.org ...
"%SystemRoot%\System32\curl.exe" --fail --location --proto "=https" --proto-redir "=https" --retry 2 --connect-timeout 20 --max-time 300 --output "%SW_ZIP%" "https://nodejs.org/download/release/v%SW_NODE%/%SW_FOLDER%.zip"
if errorlevel 1 goto nodeerror
call :verify
if errorlevel 1 goto hasherror
:extract
echo SHA-256 verified. Extracting Node.js ...
"%SystemRoot%\System32\tar.exe" -xf "%SW_ZIP%" -C "%SW_CACHE%"
if errorlevel 1 goto nodeerror
call :nodeok
if errorlevel 1 goto nodeerror

:pnpm
echo.
echo [3/3] Project-specific pnpm
if "%SW_MODE%"=="check" if defined SW_MISSING goto incomplete
if /i "%SW_MODE%"=="desktop" goto desktop
node.exe "%~dp0installer.mjs" "%SW_TARGET%" "%SW_MODE%"
if errorlevel 1 goto failed
pause
goto success
:desktop
node.exe "%~dp0native\worker.mjs"
set "SW_RESULT=%errorlevel%"
popd
exit /b %SW_RESULT%
:success
popd
exit /b 0
:missing
echo Extract the complete ZIP before starting Setup.cmd.
goto failed
:incomplete
echo Missing prerequisites listed above. Run Setup.cmd without --check to install.
goto failed

:gitpath
if exist "%ProgramFiles%\Git\cmd\git.exe" set "PATH=%ProgramFiles%\Git\cmd;%PATH%"
if exist "%LOCALAPPDATA%\Programs\Git\cmd\git.exe" set "PATH=%LOCALAPPDATA%\Programs\Git\cmd;%PATH%"
exit /b 0
:nodeok
node.exe -e "const [major,minor]=process.versions.node.split('.').map(Number); process.exit(major>22 || (major===22 && minor>=13) ? 0 : 1)" >nul 2>&1
if errorlevel 1 exit /b 1
where.exe npm.cmd >nul 2>&1 || exit /b 1
node.exe --version || exit /b 1
if /i "%SW_MODE%"=="desktop" if "%SW_ACTION%"=="probe" exit /b 0
call npm.cmd --version
if errorlevel 1 exit /b 1
exit /b 0
:verify
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $file=[IO.File]::OpenRead($env:SW_ZIP); $hash=[Security.Cryptography.SHA256]::Create(); try { $actual=[BitConverter]::ToString($hash.ComputeHash($file)).Replace('-','') } finally { $file.Dispose(); $hash.Dispose() }; if ($actual -ne $env:SW_SHA) { exit 1 }; exit 0"
exit /b %errorlevel%
:giterror
echo Git installation failed. See https://git-scm.com/install/windows then rerun Setup.cmd.
goto failed
:nodeerror
echo Node.js setup failed. Check nodejs.org access and available disk space.
goto failed
:hasherror
echo Node.js archive checksum mismatch. Nothing was extracted. Check the download source.
goto failed
:failed
echo Setup stopped. Correct the reported issue and try again.
popd
if not "%SW_MODE%"=="desktop" pause
exit /b 1
