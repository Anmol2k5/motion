@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0"
set "FINDER=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%FINDER%" goto missing
set "VSROOT="
"%FINDER%" -products * -version "[17.0,18.0)" -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -latest -property installationPath > vs-location.txt
if errorlevel 1 goto missing
set /p "VSROOT="<vs-location.txt
if not defined VSROOT goto missing
call "%VSROOT%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64
if errorlevel 1 exit /b 2
cd /d "%~dp0"
msbuild.exe src\statemotion\adobe\statemotion_effect.vcxproj /t:Rebuild /p:Configuration=Release /p:Platform=x64 /p:PlatformToolset=v143 /p:SMCommercialLicense=false /p:OutDir="%CD%\result\\" /p:IntDir="%CD%\obj\\" /nologo
if errorlevel 1 exit /b 3
dumpbin.exe /exports result\StateMotion.aex | findstr /C:"EntryPointFunc"
if errorlevel 1 exit /b 4
exit /b 0
:missing
echo Install Visual Studio 2022 Desktop development with C++, MSVC v143 and Windows SDK.
exit /b 1
