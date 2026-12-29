@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0..\.." || exit /b 1
set "CSC=%SystemRoot%\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if not exist "%CSC%" set "CSC=%SystemRoot%\Microsoft.NET\Framework\v4.0.30319\csc.exe"
if not exist "%CSC%" (
    echo Install Microsoft .NET Framework 4.8 and try again.
    exit /b 1
)
if not exist dist mkdir dist
set "TARGET=dist\StreamWindows-1.2.12-Windows.exe"
if not exist plugin-files.txt exit /b 1
setlocal EnableDelayedExpansion
set "PLUGIN_RESOURCES="
for /f "usebackq delims=" %%F in ("plugin-files.txt") do set "PLUGIN_RESOURCES=!PLUGIN_RESOURCES! /resource:streamWindows\%%F,SW.%%F"
"%CSC%" /nologo /optimize+ /target:winexe /win32icon:native\icons\StreamWindows.ico /platform:anycpu /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Net.Http.dll /reference:System.Web.Extensions.dll ^
 /win32manifest:native\windows\Installer.manifest ^
 /resource:Setup.cmd,SW.Setup.cmd /resource:installer.mjs,SW.installer.mjs /resource:native\worker.mjs,SW.worker.mjs ^
 /resource:plugin-files.txt,SW.plugin-files.txt !PLUGIN_RESOURCES! ^
 /out:"%TARGET%" native\windows\Installer.cs || exit /b 1
endlocal
pushd dist || exit /b 1
start "" /wait ".\StreamWindows-1.2.12-Windows.exe" --smoke-test
if errorlevel 1 exit /b 1
popd
echo Created %TARGET%
if /i "%~1"=="--open" start "" "%TARGET%"
popd
