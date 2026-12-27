StateMotion Windows x64 development build | Native and panel source 2e17db7

This is a local compiler launcher, unsigned and untested in Premiere.
Requires Visual Studio 2022 Desktop development with C++, Windows SDK
and the official After Effects Effect SDK. No Git, npm or Node required.
Extract the entire ZIP into a short writable path such as C:\SMTest.
Close Premiere and Media Encoder, then run Build-StateMotion.exe as a normal user.
Select the official SDK's Examples\Resources\PiPLTool.exe when prompted.
Check that the SDK path is yours before approving the build.

MSBuild creates result\StateMotion.aex. Build.log contains the build output.
The launcher checks the DLL architecture and EntryPointFunc export.
If requested, Windows Explorer can copy it to
C:\Program Files\Adobe\Common\Plug-ins\7.0\MediaCore\
Keep only one version in Adobe's plug-in folders. If copy is declined,
install manually from result. Restart Premiere and search for StateMotion
in Effects. Test on a disposable project and edit A/B in Effect Controls.
To remove it, close Adobe applications and remove only the file you installed.

The optional companion panel needs Premiere 26.3 or later.
Try StateMotion.ccx in Creative Cloud Desktop. If development packaging
is rejected, load panel\manifest.json in Adobe UXP Developer Tool.
Select one clip and try a preset. Check playback and export separately.
On failure, save Build.log and note the Premiere version. No host certification.
