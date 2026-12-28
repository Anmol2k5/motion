@echo off
setlocal
cd /d "%~dp0"
set "PROFILE="
if /i "%~1"=="--qa-2602" set "PROFILE=--qa-2602"
if /i "%VSCMD_ARG_TGT_ARCH%"=="x64" goto build
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" goto novs
for /f "usebackq tokens=*" %%i in (`"%VSWHERE%" -latest -products * -version "[17.0,18.0)" -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%i"
if not defined VSROOT goto novs
call "%VSROOT%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64
if errorlevel 1 goto failed
:build
cd /d "%~dp0"
where py.exe >nul 2>nul
if errorlevel 1 goto python
py -3 tools\distribution\windows_build.py %PROFILE%
goto result
:python
python tools\distribution\windows_build.py %PROFILE%
:result
if errorlevel 1 goto failed
pause
exit /b 0
:novs
echo Install Visual Studio 2022 Desktop development with C++ and the Windows SDK.
:failed
echo Setup build failed. See the error above.
pause
exit /b 1
