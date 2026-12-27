// Original native Windows setup front end. No customer compiler or Python.
// Build only from a reviewed package with a generated, independent pin header.
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <shellapi.h>
#include <bcrypt.h>
#include <wintrust.h>
#include <softpub.h>
#include <wincrypt.h>
#include <filesystem>
#include <memory>
#include <string>
#include <stdexcept>
#include <vector>
#include <array>
#include <unordered_set>
#include "setup-package-pins.hpp"
#pragma comment(lib, "bcrypt.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "wintrust.lib")
#pragma comment(lib, "crypt32.lib")
namespace fs = std::filesystem;
namespace {
constexpr wchar_t Title[] = L"StateMotion Setup";
using Handle = std::unique_ptr<void, decltype(&CloseHandle)>;
std::wstring quote(std::wstring value) {
    // Windows file paths cannot contain quotes. Reject rather than create a
    // command parser. Double terminal backslashes for CommandLineToArgvW rules.
    if (value.find(L'"') != std::wstring::npos) throw std::runtime_error("Invalid argument");
    size_t trailing = 0;
    for (auto it = value.rbegin(); it != value.rend() && *it == L'\\'; ++it) ++trailing;
    return L"\"" + value + std::wstring(trailing,L'\\') + L"\"";
}
Handle openLocked(const fs::path& path,bool directory) {
    HANDLE h = CreateFileW(path.c_str(), GENERIC_READ, FILE_SHARE_READ, nullptr, OPEN_EXISTING,
        FILE_FLAG_OPEN_REPARSE_POINT | (directory ? FILE_FLAG_BACKUP_SEMANTICS : FILE_FLAG_SEQUENTIAL_SCAN),nullptr);
    if (h == INVALID_HANDLE_VALUE) throw std::runtime_error("Could not lock the release path. Extract the full package to a new local folder.");
    Handle handle(h, CloseHandle);
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(h,&info) || (info.dwFileAttributes & FILE_ATTRIBUTE_REPARSE_POINT) ||
        (!!(info.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) != directory)) throw std::runtime_error("Links or unexpected file types are not supported.");
    return handle;
}
std::wstring hashFile(HANDLE file) {
    LARGE_INTEGER length{};
    if (!GetFileSizeEx(file,&length) || length.QuadPart<=0 || length.QuadPart>256LL*1024*1024)
        throw std::runtime_error("Unexpected release file size.");
    BCRYPT_ALG_HANDLE alg{}; BCRYPT_HASH_HANDLE hash{};
    if (BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)<0) throw std::runtime_error("Could not initialize SHA-256.");
    struct Cleanup { BCRYPT_ALG_HANDLE& alg; BCRYPT_HASH_HANDLE& hash; ~Cleanup(){ if(hash) BCryptDestroyHash(hash); BCryptCloseAlgorithmProvider(alg,0); } } cleanup{alg,hash};
    DWORD objectSize{}, written{};
    if (BCryptGetProperty(alg,BCRYPT_OBJECT_LENGTH,reinterpret_cast<PUCHAR>(&objectSize),sizeof(objectSize),&written,0)<0 || written!=sizeof(objectSize) || objectSize==0 || objectSize>1024*1024)
        throw std::runtime_error("Could not initialize SHA-256 state.");
    // Destruction order matters: hash handle must be disposed before backing
    // buffer is freed. Explicitly destroy hash after reading or on failure.
    std::vector<UCHAR> storage(objectSize);
    struct HashCleanup { BCRYPT_HASH_HANDLE& value; ~HashCleanup(){ if(value) { BCryptDestroyHash(value);value=nullptr; } } } hashCleanup{hash};
    if (BCryptCreateHash(alg,&hash,storage.data(),objectSize,nullptr,0,0)<0) throw std::runtime_error("Could not create hash.");
    std::array<UCHAR,32768> bytes{}; DWORD count{}; LONGLONG total=0;
    while (ReadFile(file,bytes.data(),static_cast<DWORD>(bytes.size()),&count,nullptr)) {
        if(!count) break;
        total+=count;
        if (total>length.QuadPart || BCryptHashData(hash,bytes.data(),count,0)<0) throw std::runtime_error("Release hash input changed.");
    }
    if(total!=length.QuadPart) throw std::runtime_error("Could not read complete release file.");
    std::array<UCHAR,32> digest{};
    if (BCryptFinishHash(hash,digest.data(),static_cast<DWORD>(digest.size()),0)<0) throw std::runtime_error("Could not finish release hash.");
    constexpr wchar_t hex[]=L"0123456789abcdef"; std::wstring out;
    for (auto b:digest) { out.push_back(hex[b>>4]); out.push_back(hex[b&15]); }
    return out;
}
std::wstring pathOfExecutable() {
    std::vector<wchar_t> path(32768);
    DWORD n=GetModuleFileNameW(nullptr,path.data(),static_cast<DWORD>(path.size()));
    if(!n||n>=path.size()) throw std::runtime_error("Could not determine package folder.");
    return std::wstring(path.data(),n);
}
void assertSignedSetup(const fs::path& ownPath) {
    // Commercial setup must independently verify the running executable's
    // Authenticode chain AND the pinned publisher leaf before requesting UAC.
    // An unsigned host-validation build is separately labelled and never sale.
    auto locked=openLocked(ownPath,false);
    WINTRUST_FILE_INFO file{};file.cbStruct=sizeof(file);file.pcwszFilePath=ownPath.c_str();file.hFile=locked.get();
    GUID policy=WINTRUST_ACTION_GENERIC_VERIFY_V2;
    WINTRUST_DATA data{};data.cbStruct=sizeof(data);data.dwUIChoice=WTD_UI_NONE;
    data.fdwRevocationChecks=WTD_REVOKE_WHOLECHAIN;data.dwUnionChoice=WTD_CHOICE_FILE;data.pFile=&file;data.dwStateAction=WTD_STATEACTION_VERIFY;
    data.dwProvFlags=WTD_REVOCATION_CHECK_CHAIN_EXCLUDE_ROOT;
    const LONG status=WinVerifyTrust(reinterpret_cast<HWND>(INVALID_HANDLE_VALUE),&policy,&data);
    struct TrustState { GUID& policy; WINTRUST_DATA& data; ~TrustState(){ data.dwStateAction=WTD_STATEACTION_CLOSE;WinVerifyTrust(reinterpret_cast<HWND>(INVALID_HANDLE_VALUE),&policy,&data); } } cleanup{policy,data};
    if (status!=ERROR_SUCCESS) throw std::runtime_error("Commercial Setup signature is missing, not trusted, or revocation could not be verified. Obtain the signed release from the publisher.");
    auto provider=WTHelperProvDataFromStateData(data.hWVTStateData);
    auto signer=provider?WTHelperGetProvSignerFromChain(provider,0,FALSE,0):nullptr;
    if(!signer||!signer->csCertChain||!signer->pasCertChain||!signer->pasCertChain[0].pCert)
        throw std::runtime_error("Could not identify the verified Setup publisher.");
    std::array<BYTE,20> sha1{};DWORD bytes=static_cast<DWORD>(sha1.size());
    if(!CertGetCertificateContextProperty(signer->pasCertChain[0].pCert,CERT_SHA1_HASH_PROP_ID,sha1.data(),&bytes)||bytes!=sha1.size())
        throw std::runtime_error("Could not read the verified Setup publisher fingerprint.");
    constexpr wchar_t hex[]=L"0123456789ABCDEF";std::wstring thumb;
    for(auto b:sha1){thumb.push_back(hex[b>>4]);thumb.push_back(hex[b&15]);}
    if(thumb!=setupPins::publisherThumbprint) throw std::runtime_error("Setup signer does not match its independently pinned release publisher.");
}
fs::path powershell() {
    wchar_t path[MAX_PATH]{};
    UINT n=GetSystemDirectoryW(path,MAX_PATH);
    if(!n||n>=MAX_PATH) throw std::runtime_error("Cannot resolve Windows system directory.");
    return fs::path(path)/L"WindowsPowerShell"/L"v1.0"/L"powershell.exe";
}
bool isElevated() {
    HANDLE token{};
    if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token)) throw std::runtime_error("Could not inspect process privileges.");
    Handle scoped(token,CloseHandle); TOKEN_ELEVATION elevation{}; DWORD n{};
    if(!GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&n)) throw std::runtime_error("Could not inspect process privileges.");
    return elevation.TokenIsElevated!=0;
}
void show(const wchar_t* msg,UINT flags=MB_OK|MB_ICONINFORMATION) { MessageBoxW(nullptr,msg,Title,flags); }
bool ask(const wchar_t* msg) { return MessageBoxW(nullptr,msg,Title,MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2)==IDYES; }
struct LockedPackage {
    fs::path dir, script;
    std::vector<Handle> locks;
    explicit LockedPackage(const fs::path& root):dir(root/L"release"),script(dir/L"Install-StateMotion.ps1") {
        // Pin every directory component so a writable extracted folder cannot
        // replace the validated script or manifest while the elevated worker runs.
        auto absolute=fs::absolute(dir);
        if (absolute.root_name().native().size()!=2 || absolute.root_name().native()[1]!=L':') throw std::runtime_error("Use a local Windows drive, not a network path.");
        fs::path current=absolute.root_path();
        if(GetDriveTypeW(current.c_str())!=DRIVE_FIXED) throw std::runtime_error("Extract StateMotion to a local fixed drive.");
        for(const auto& item:absolute.relative_path()) { current/=item; locks.push_back(openLocked(current,true)); }
        std::unordered_set<std::wstring> expected;
        for(const auto& pin:setupPins::files) {
            expected.emplace(pin.name);
            auto file=dir/pin.name;
            auto handle=openLocked(file,false);
            if(hashFile(handle.get())!=pin.sha256) throw std::runtime_error("Package integrity verification failed. Obtain the correct complete archive from the publisher.");
            locks.push_back(std::move(handle));
        }
        for(const auto& entry:fs::directory_iterator(dir)) {
            if(!expected.erase(entry.path().filename().native())) throw std::runtime_error("Unknown or duplicate release payload.");
        }
        if(!expected.empty()) throw std::runtime_error("Incomplete release payload.");
    }
};
bool runWorker(const LockedPackage& package,const wchar_t* action,bool elevate,bool whatIf=false) {
    auto exe=powershell();
    std::wstring args=L"-NoLogo -NoProfile -NonInteractive -File "+quote(package.script.native())+
        L" -Action "+std::wstring(action)+L" -PackageDirectory "+quote(package.dir.native())+
        L" -TrustedManifestSha256 "+std::wstring(setupPins::manifestSha256)+L" -PublisherThumbprint "+std::wstring(setupPins::publisherThumbprint);
    if(setupPins::hostValidation) args+=L" -AllowHostValidation";
    if(whatIf) args+=L" -WhatIf";
    SHELLEXECUTEINFOW exec{}; exec.cbSize=sizeof(exec);exec.fMask=SEE_MASK_NOCLOSEPROCESS|SEE_MASK_FLAG_NO_UI;
    exec.lpVerb=elevate?L"runas":L"open";exec.lpFile=exe.c_str();exec.lpParameters=args.c_str();const auto system=exe.parent_path();exec.lpDirectory=system.c_str();exec.nShow=SW_SHOWNORMAL;
    // Visible only when the user has explicitly selected an installation or
    // validation action. Do not bypass PowerShell policy or UAC.
    if(!ShellExecuteExW(&exec) || !exec.hProcess) return false;
    Handle worker(exec.hProcess,CloseHandle);
    if(WaitForSingleObject(exec.hProcess,INFINITE)!=WAIT_OBJECT_0)return false;
    DWORD code=1;return GetExitCodeProcess(exec.hProcess,&code)&&code==0;
}
}
int WINAPI wWinMain(HINSTANCE,HINSTANCE,PWSTR,int) try {
    if (!SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32)) throw std::runtime_error("Could not restrict setup DLL search.");
    if (isElevated()) { show(L"Open Setup as the normal Premiere user, not as administrator. Setup requests elevation only for native file changes.",MB_OK|MB_ICONWARNING); return 1; }
    auto ownPath=fs::path(pathOfExecutable());
    if(!setupPins::hostValidation) assertSignedSetup(ownPath);
    LockedPackage package(ownPath.parent_path());
    if(setupPins::hostValidation && !ask(L"INTERNAL HOST VALIDATION ONLY. This candidate is not certified for sale. Continue to the local verification and install choices?")) return 1;
    if(!runWorker(package,L"ValidatePackage",false)) { show(L"Package or publisher verification failed. Check the supplied release guide. No installation was started.",MB_OK|MB_ICONERROR); return 1; }
    const int choice=MessageBoxW(nullptr,L"Install or upgrade StateMotion?\n\nYes: install/upgrade native effect and matching panel.\nNo: choose maintenance options.\nCancel: exit without changes.\n\nClose Adobe applications before proceeding.",Title,MB_YESNOCANCEL|MB_ICONQUESTION|MB_DEFBUTTON3);
    if(choice==IDCANCEL) return 0;
    if(choice==IDYES) {
        if(!runWorker(package,L"Install",false,true) || (setupPins::commercialProfile && !runWorker(package,L"InstallActivation",false,true))) { show(L"Installation preflight failed. No installer writes were attempted. See the release guide.",MB_OK|MB_ICONERROR);return 1; }
        if(!runWorker(package,L"Install",true)) { show(L"Native installation did not complete. No panel or activation installation was attempted. Use the release guide to inspect the installation output.",MB_OK|MB_ICONERROR);return 1; }
        if(setupPins::commercialProfile && !runWorker(package,L"InstallActivation",true)) { show(L"Native effect was installed, but activation utility installation did not complete. Retry maintenance with the exact package. No panel installation attempted.",MB_OK|MB_ICONWARNING);return 1; }
        if(!ask(L"Native file checks completed. Install the UXP panel using Adobe Creative Cloud? Adobe may request confirmation.")) return 0;
        if(!runWorker(package,L"InstallPanel",false)) { show(L"Native installation completed, but panel installation did not return success. See Creative Cloud Desktop Manage Plugins and the release guide.",MB_OK|MB_ICONWARNING);return 1; }
        show(L"Installer commands returned success. Verify the panel in Creative Cloud and Premiere; activation and actual host playback/export must be checked separately.");
        return 0;
    }
    const int repair=MessageBoxW(nullptr,L"Repair an exact managed release with missing binaries?\n\nYes: verify/restore exact package.\nNo: choose uninstall.\nCancel: leave everything unchanged.",Title,MB_YESNOCANCEL|MB_ICONQUESTION|MB_DEFBUTTON3);
    if(repair==IDCANCEL)return 0;
    if(repair==IDYES) {
        if(!runWorker(package,L"Repair",false,true) || (setupPins::commercialProfile && !runWorker(package,L"RepairActivation",false,true))) { show(L"Repair preflight failed. No repair writes were attempted.",MB_OK|MB_ICONWARNING);return 1; }
        if(!runWorker(package,L"Repair",true) || (setupPins::commercialProfile && !runWorker(package,L"RepairActivation",true))) { show(L"Exact repair did not complete. Unknown or modified files are not overwritten.",MB_OK|MB_ICONWARNING);return 1; }
        show(L"Managed repair checks completed. Verify the panel separately through Adobe Creative Cloud.");return 0;
    }
    if(!ask(L"Remove the managed native effect and activation utility? Projects, presets and license data are preserved. Remove the UXP panel separately through Creative Cloud's Manage Plugins."))return 0;
    if(!runWorker(package,L"Uninstall",true)||(setupPins::commercialProfile&&!runWorker(package,L"UninstallActivation",true))) { show(L"Managed removal did not completely succeed. Preserve remaining files and consult the release guide.",MB_OK|MB_ICONWARNING);return 1; }
    show(L"Managed native removal verified. Remove the matching UXP panel in Creative Cloud Desktop > Manage Plugins. No entitlement was deactivated.");return 0;
} catch(const std::exception& e) { MessageBoxA(nullptr,e.what(),"StateMotion Setup",MB_OK|MB_ICONERROR);return 1; }
