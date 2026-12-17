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
set "TARGET=dist\StreamWindows-1.1.1-Windows.exe"
"%CSC%" /nologo /optimize+ /target:winexe /win32icon:native\icons\StreamWindows.ico /platform:anycpu /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:System.Net.Http.dll /reference:System.Web.Extensions.dll ^
 /resource:Setup.cmd,SW.Setup.cmd /resource:installer.mjs,SW.installer.mjs /resource:native\worker.mjs,SW.worker.mjs ^
 /resource:streamWindows\index.ts,SW.index.ts /resource:streamWindows\native.ts,SW.native.ts /resource:streamWindows\layout.ts,SW.layout.ts ^
 /resource:streamWindows\ui.tsx,SW.ui.tsx /resource:streamWindows\style.css,SW.style.css ^
 /out:"%TARGET%" native\windows\Installer.cs || exit /b 1
pushd dist || exit /b 1
start "" /wait ".\StreamWindows-1.1.1-Windows.exe" --smoke-test
if errorlevel 1 exit /b 1
popd
echo Created %TARGET%
if /i "%~1"=="--open" start "" "%TARGET%"
popd
