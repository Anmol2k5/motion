#define NOMINMAX
#include <windows.h>
#include <commdlg.h>
#include <shellapi.h>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
namespace fs=std::filesystem;
using std::wstring;
static fs::path env(const wchar_t* name){
 wchar_t value[32768]={};
 return GetEnvironmentVariableW(name,value,32768)?fs::path(value):fs::path();
}
static void openFile(const fs::path& file){
 ShellExecuteW(nullptr,L"open",file.c_str(),nullptr,nullptr,SW_SHOWNORMAL);
}
static bool yes(const wstring& s){
 return MessageBoxW(nullptr,s.c_str(),L"StateMotion  |  Windows development build",MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2)==IDYES;
}
static bool valid(const fs::path& p){
 return p.is_absolute() && fs::is_regular_file(p/L"Examples/Headers/AE_Effect.h") &&
 fs::is_regular_file(p/L"Examples/Resources/PiPLTool.exe") && fs::is_directory(p/L"Examples/Util");
}
static fs::path sdkPath(){
 auto home=env(L"USERPROFILE");
 for(auto p:{env(L"STATEMOTION_SDK"),home/L"Downloads",home/L"Documents",fs::path(L"C:\\SDKs"),fs::path(L"D:\\SDKs")}){
   if(valid(p))return p;
   std::error_code ec;
   for(auto& item:fs::directory_iterator(p,ec)){
      if(valid(item.path()))return item.path();
   }
 }
 wchar_t file[MAX_PATH]={};
 OPENFILENAMEW dialog{};
 dialog.lStructSize=sizeof(dialog);dialog.lpstrFile=file;dialog.nMaxFile=MAX_PATH;
 dialog.lpstrFilter=L"Adobe Effect SDK - PiPLTool.exe\0PiPLTool.exe\0\0";
 dialog.lpstrTitle=L"Select your Adobe Effect SDK > Examples > Resources > PiPLTool.exe";
 dialog.Flags=OFN_FILEMUSTEXIST|OFN_NOCHANGEDIR|OFN_PATHMUSTEXIST;
 if(!GetOpenFileNameW(&dialog))return {};
 return fs::path(file).parent_path().parent_path().parent_path();
}
static bool isEffect(const fs::path& file){
 std::ifstream stream(file,std::ios::binary);
 IMAGE_DOS_HEADER dos{}; IMAGE_NT_HEADERS64 nt{};
 stream.read((char*)&dos,sizeof dos);
 if(!stream || dos.e_magic!=IMAGE_DOS_SIGNATURE || dos.e_lfanew<0)return false;
 stream.seekg(dos.e_lfanew);stream.read((char*)&nt,sizeof nt);
 return stream && nt.Signature==IMAGE_NT_SIGNATURE && nt.FileHeader.Machine==IMAGE_FILE_MACHINE_AMD64 &&
 (nt.FileHeader.Characteristics&IMAGE_FILE_DLL) && nt.OptionalHeader.Magic==IMAGE_NT_OPTIONAL_HDR64_MAGIC;
}
int wmain() try {
 wchar_t path[MAX_PATH]={};
 if(GetModuleFileNameW(nullptr,path,MAX_PATH)>=MAX_PATH)throw std::runtime_error("Extract to a shorter path.");
 auto root=fs::path(path).parent_path();fs::current_path(root);
 if(!fs::exists("build.cmd") || !fs::exists("src/statemotion/adobe/statemotion_effect.vcxproj"))
    throw std::runtime_error("Extract the entire ZIP first.");
 auto sdk=sdkPath();
 if(!valid(sdk))throw std::runtime_error("Select PiPLTool.exe from the official Adobe Effect SDK.");
 if(!yes(L"Use this Adobe SDK and Visual Studio 2022 to compile StateMotion?\n\n"+sdk.wstring()+L"\n\nContinue only if you recognize this SDK. Close Premiere and Media Encoder first."))return 1;
 SetEnvironmentVariableW(L"STATEMOTION_SDK",sdk.c_str());
 auto out=root/L"result/StateMotion.aex";
 if(fs::exists(out))throw std::runtime_error("A previous build exists. Extract to a new folder.");
 std::cout<<"Compiling the Premiere effect. See Build.log for progress."<<std::endl;
 wchar_t cmd[]=L"cmd.exe /d /v:off /c call build.cmd > Build.log 2>&1";
 STARTUPINFOW si{};si.cb=sizeof(si); PROCESS_INFORMATION pi{};
 auto shell=env(L"SystemRoot")/L"System32/cmd.exe";
 if(!CreateProcessW(shell.c_str(),cmd,nullptr,nullptr,FALSE,0,nullptr,nullptr,&si,&pi))
    throw std::runtime_error("Could not start Windows command processor.");
 WaitForSingleObject(pi.hProcess,INFINITE);
 DWORD code=1;GetExitCodeProcess(pi.hProcess,&code);CloseHandle(pi.hThread);CloseHandle(pi.hProcess);
 if(code || !isEffect(out)){
    openFile(root/L"Build.log");
    throw std::runtime_error("Build failed. See Build.log. No effect installed.");
 }
 auto dest=env(L"ProgramFiles")/L"Adobe/Common/Plug-ins/7.0/MediaCore";
 dest.make_preferred();out.make_preferred();
 openFile(out.parent_path());
 if(fs::is_directory(dest) && !fs::exists(dest/out.filename()) &&
    yes(L"Build succeeded. Copy StateMotion.aex to\n"+dest.wstring()+L"?\n\nChoose No if another version is already installed in any Adobe folder.")){
    wstring from=out.wstring(),to=dest.wstring();from.push_back(0);to.push_back(0);
    SHFILEOPSTRUCTW op{};op.wFunc=FO_COPY;op.pFrom=from.c_str();op.pTo=to.c_str();
    if(SHFileOperationW(&op)||op.fAnyOperationsAborted)openFile(dest);
 }
 const bool installed=fs::is_regular_file(dest/out.filename());
 if(yes(wstring(installed?L"An effect file is present in MediaCore.":L"Copy the built file manually to\n"+dest.wstring())+
    L"\n\nOpen the companion panel package in Creative Cloud? Requires Premiere 26.3+. Alternatively use UXP Developer Tool with panel/manifest.json."))openFile(root/L"StateMotion.ccx");
 return 0;
} catch(const std::exception& e){
 MessageBoxA(nullptr,e.what(),"StateMotion",MB_OK|MB_ICONERROR);return 1;
}
