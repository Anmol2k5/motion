@echo off
setlocal
echo StateMotion full effect - local development build, Windows x64
echo Requires Git, Node 24, VS 2022 Desktop C++ with Windows SDK, Adobe AE Effect SDK.
where git.exe >nul 2>&1 || goto :failed
where node.exe >nul 2>&1 || goto :failed
if not defined STATEMOTION_SDK set /p "STATEMOTION_SDK=Adobe SDK folder containing Examples (without quotes): "
if not exist "%STATEMOTION_SDK%\Examples\Headers\AE_Effect.h" goto :failed
if not exist "%STATEMOTION_SDK%\Examples\Resources\PiPLTool.exe" goto :failed
if defined VSCMD_VER goto :ready
set "FINDER=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%FINDER%" goto :failed
for /f "usebackq delims=" %%V in (`"%FINDER%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%V"
if not defined VSROOT goto :failed
call "%VSROOT%\Common7\Tools\VsDevCmd.bat" -arch=x64 -host_arch=x64
if errorlevel 1 goto :failed
:ready
set "DIR=%LOCALAPPDATA%\StateMotion\dev-%RANDOM%-%RANDOM%"
git clone --no-checkout https://github.com/Anmol2k5/motion.git "%DIR%" || goto :failed
cd /d "%DIR%" || goto :failed
git checkout --detach 2e17db7497626f6ec278da15bf26870f1af477ba || goto :failed
node tools\build-native.mjs --toolset=v143 || goto :failed
for /d %%D in (build\native-validation\run-*) do if exist "%%D\bin\StateMotion.aex" (
 echo Close Adobe apps, then copy StateMotion.aex to "%ProgramFiles%\Adobe\Common\Plug-ins\7.0\MediaCore" once.
 echo Do not install multiple versions. Restart Premiere and search Effects for StateMotion.
 start "" explorer.exe "%%~fD\bin"
 pause
 exit /b 0
)
:failed
echo Build unavailable. Check the prerequisites and errors above. No plugin installed.
pause
exit /b 1
