#pragma once
#include "lease_verifier.hpp"
#include "pinned_keys.hpp"
#include <filesystem>
#include <fstream>
#include <optional>
#include <thread>
#include <cerrno>
#include <openssl/rand.h>
#if defined(_WIN32)
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <dpapi.h>
#include <shlobj.h>
#else
#include <fcntl.h>
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace statemotion::licensing {
namespace fs = std::filesystem;
struct Installation {
    std::string deviceId;
    std::int64_t highWater = 0;
    std::string lease;
    std::string activationToken;
};
inline std::string encodeState(const Installation& s) {
    return "SMSTATE1\n"+s.deviceId+"\n"+std::to_string(s.highWater)+"\n"+s.lease+"\n"+s.activationToken+"\n";
}
inline bool decodeState(std::string_view bytes, Installation& state) {
    if(bytes.size()>1600 || bytes.substr(0,9)!="SMSTATE1\n") return false;
    bytes.remove_prefix(9);
    std::array<std::string_view,4> f{};
    for(auto& field:f) {
        auto j=bytes.find('\n'); if(j==std::string_view::npos) return false;
        field=bytes.substr(0,j); bytes.remove_prefix(j+1);
    }
    if(!bytes.empty() || !deviceIdValid(f[0]) || f[2].size()>1200 ||
       !parseTime(f[1],state.highWater,true) ||
       (!f[2].empty() && f[2].substr(0,4)!="SM1.") ||
       (!f[3].empty() && (f[3].size()!=48 || f[3].substr(0,5)!="SMA1-" ||
         !std::all_of(f[3].begin()+5,f[3].end(),[](char c){return sextet(c)>=0;})))) return false;
    state.deviceId=f[0]; state.lease=f[2]; state.activationToken=f[3]; return true;
}
inline std::string randomDeviceId() {
    std::array<unsigned char,32> seed{};
    if(RAND_bytes(seed.data(),static_cast<int>(seed.size()))!=1) return {};
    const char* h="0123456789abcdef";
    std::string out; out.reserve(64);
    for(unsigned char c:seed) {out.push_back(h[c>>4]);out.push_back(h[c&15]);}
    return out;
}
// Do not accept an environment override for the commercial native device store.
inline std::optional<fs::path> windowsStoreDir() {
#if defined(_WIN32)
    PWSTR raw=nullptr;
    if(SHGetKnownFolderPath(FOLDERID_LocalAppData,0,nullptr,&raw)!=S_OK || raw==nullptr) {
        if(raw) CoTaskMemFree(raw);
        return std::nullopt;
    }
    fs::path result=fs::path(raw)/L"StateMotion"/L"Licensing";
    CoTaskMemFree(raw); return result;
#else
    return std::nullopt; // non-Windows production host storage requires a port
#endif
}
inline bool protectState(std::string_view plain,std::string& out) {
#if defined(_WIN32)
    DATA_BLOB in{static_cast<DWORD>(plain.size()),reinterpret_cast<BYTE*>(const_cast<char*>(plain.data()))};
    DATA_BLOB result{};
    if(!CryptProtectData(&in,L"StateMotion installation licensing v1",nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&result)) return false;
    out.assign(reinterpret_cast<const char*>(result.pbData),result.cbData);
    LocalFree(result.pbData); return !out.empty() && out.size()<=16384;
#else
    // Only the Linux development CLI uses permission-protected storage.
    // Do not equate it to DPAPI or claim a hardware-bound installation.
    out.assign(plain);return true;
#endif
}
inline bool unprotectState(std::string_view ciphertext,std::string& out) {
#if defined(_WIN32)
    DATA_BLOB in{static_cast<DWORD>(ciphertext.size()),reinterpret_cast<BYTE*>(const_cast<char*>(ciphertext.data()))};
    DATA_BLOB result{};
    if(!CryptUnprotectData(&in,nullptr,nullptr,nullptr,nullptr,CRYPTPROTECT_UI_FORBIDDEN,&result)) return false;
    out.assign(reinterpret_cast<const char*>(result.pbData),result.cbData);
    SecureZeroMemory(result.pbData,result.cbData);LocalFree(result.pbData);return out.size()<=1600;
#else
    out.assign(ciphertext);return true;
#endif
}
enum class LoadResult { Missing, Valid, Invalid };
inline LoadResult readState(const fs::path& dir, Installation& state) {
    const auto path=dir/"installation.dat";
    std::error_code ec;
    const auto kind=fs::symlink_status(path,ec);
    if(kind.type()==fs::file_type::not_found) return LoadResult::Missing;
    if(ec || kind.type()!=fs::file_type::regular) return LoadResult::Invalid;
    const auto size=fs::file_size(path,ec);
    if(ec || size==0 || size>16384) return LoadResult::Invalid;
#if !defined(_WIN32)
    struct stat sb{};
    if(lstat(path.c_str(),&sb)!=0 || (sb.st_mode&0077)!=0 || sb.st_uid!=geteuid() || !S_ISREG(sb.st_mode))
        return LoadResult::Invalid;
#endif
    std::ifstream input(path,std::ios::binary); if(!input) return LoadResult::Invalid;
    std::string contents(static_cast<std::size_t>(size),'\0');
    if(!input.read(contents.data(),static_cast<std::streamsize>(size)) || input.peek()!=std::char_traits<char>::eof()) return LoadResult::Invalid;
    std::string plain;
    if(!unprotectState(contents,plain) || !decodeState(plain,state)) return LoadResult::Invalid;
    return LoadResult::Valid;
}
// Write independently verified state atomically, in the same account directory.
// Caller serializes concurrent read/modify/write operations with StoreLock.
inline bool ensureStoreDir(const fs::path& dir) {
    std::error_code ec; fs::create_directories(dir,ec);
    if(ec) return false;
#if !defined(_WIN32)
    struct stat sb{};
    // The caller's private directory must already be owner-only. Never chmod
    // an arbitrary supplied/symlinked directory to force it into compliance.
    if(lstat(dir.c_str(),&sb)!=0 || !S_ISDIR(sb.st_mode) ||
        (sb.st_mode&0077)!=0 || sb.st_uid!=geteuid()) return false;
#endif
    return true;
}
inline bool writeState(const fs::path& dir,const Installation& state) {
    if(!ensureStoreDir(dir))return false;
    std::string data;
    if(!protectState(encodeState(state),data)) return false;
    const auto nonce=randomDeviceId(); if(nonce.empty()) return false;
    const auto temp=dir/("installation-"+nonce+".tmp"), path=dir/"installation.dat";
#if defined(_WIN32)
    HANDLE h=CreateFileW(temp.c_str(),GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
    if(h==INVALID_HANDLE_VALUE) return false;
    DWORD written=0;
    bool ok=WriteFile(h,data.data(),static_cast<DWORD>(data.size()),&written,nullptr) &&
        written==static_cast<DWORD>(data.size()) && FlushFileBuffers(h);
    ok=CloseHandle(h) && ok;
    if(ok) ok=MoveFileExW(temp.c_str(),path.c_str(),MOVEFILE_REPLACE_EXISTING|MOVEFILE_WRITE_THROUGH)!=0;
    if(!ok) DeleteFileW(temp.c_str());
    return ok;
#else
    int fd=open(temp.c_str(),O_WRONLY|O_CREAT|O_EXCL|O_NOFOLLOW,0600);
    if(fd<0)return false;
    std::size_t offset=0;while(offset<data.size()) {
        const auto n=write(fd,data.data()+offset,data.size()-offset);
        if(n<=0)break;
        offset+=static_cast<std::size_t>(n);
    }
    bool ok=offset==data.size() && fsync(fd)==0;
    ok=close(fd)==0 && ok;
    if(ok) ok=rename(temp.c_str(),path.c_str())==0;
    if(!ok) unlink(temp.c_str());
    return ok;
#endif
}

class StoreLock {
public:
    explicit StoreLock(const fs::path& dir) {
        if(!ensureStoreDir(dir))return;
#if defined(_WIN32)
        const auto p=dir/"installation.lock";
        handle_=CreateFileW(p.c_str(),GENERIC_READ|GENERIC_WRITE,FILE_SHARE_READ|FILE_SHARE_WRITE,
            nullptr,OPEN_ALWAYS,FILE_ATTRIBUTE_NORMAL,nullptr);
        if(handle_==INVALID_HANDLE_VALUE)return;
        for(int attempt=0;attempt<20 && !locked_;++attempt) {
            locked_=LockFileEx(handle_,LOCKFILE_EXCLUSIVE_LOCK|LOCKFILE_FAIL_IMMEDIATELY,0,1,0,&overlap_)!=0;
            if(!locked_) {
                if(GetLastError()!=ERROR_LOCK_VIOLATION)break;
                std::this_thread::sleep_for(std::chrono::milliseconds(25));
            }
        }
#else
        fd_=open((dir/"installation.lock").c_str(),O_RDWR|O_CREAT|O_NOFOLLOW,0600);
        if(fd_<0)return;
        struct flock l{};l.l_type=F_WRLCK;l.l_whence=SEEK_SET;l.l_start=0;l.l_len=1;
        for(int attempt=0;attempt<20 && !locked_;++attempt) {
            locked_=fcntl(fd_,F_SETLK,&l)==0;
            if(!locked_) {
                if(errno!=EACCES && errno!=EAGAIN && errno!=EINTR)break;
                std::this_thread::sleep_for(std::chrono::milliseconds(25));
            }
        }
#endif
    }
    ~StoreLock() {
#if defined(_WIN32)
        if(handle_!=INVALID_HANDLE_VALUE) {
            if(locked_) UnlockFileEx(handle_,0,1,0,&overlap_);
            CloseHandle(handle_);
        }
#else
        if(fd_>=0)close(fd_);
#endif
    }
    StoreLock(const StoreLock&)=delete;StoreLock& operator=(const StoreLock&)=delete;
    explicit operator bool() const {return locked_;}
private:
    bool locked_=false;
#if defined(_WIN32)
    HANDLE handle_=INVALID_HANDLE_VALUE;OVERLAPPED overlap_{};
#else
    int fd_=-1;
#endif
};

// OpenSSL verification and DPAPI read/persist happen only on an explicit host
// lifecycle/activation refresh. No per-frame file or network operations.
inline std::unique_ptr<LeaseGate> loadInstalledGate(const fs::path& dir,const std::vector<Key>& keys,
    std::int64_t wall=wallSeconds()) {
    StoreLock lock(dir);
    Installation state;
    if(!lock || readState(dir,state)!=LoadResult::Valid) return std::make_unique<LeaseGate>(0,wall);
    auto gate=std::make_unique<LeaseGate>(state.highWater,wall);
    if(!state.lease.empty()) gate->install(state.lease,state.deviceId,keys,wall);
    state.highWater=gate->highWater(wall);
    if(!writeState(dir,state)) gate->clear(); // high-water preservation is mandatory
    return gate;
}
inline bool persistInstalledHighWater(const fs::path& dir, LeaseGate& gate) {
    StoreLock lock(dir); Installation state;
    if(!lock || readState(dir,state)!=LoadResult::Valid)return false;
    // The utility may have installed or cleared a lease in another process
    // since this host started. Preserve the current file's lease/identity.
    state.highWater=std::max(state.highWater,gate.highWater());
    return writeState(dir,state);
}
inline bool persistWindowsReleaseHighWater(LeaseGate& gate) {
    const auto dir=windowsStoreDir();return dir && persistInstalledHighWater(*dir,gate);
}
inline std::unique_ptr<LeaseGate> loadWindowsReleaseGate() {
    const auto dir=windowsStoreDir();
    const auto keys=pinnedReleaseKeys();
    if(!dir || keys.empty()) return std::make_unique<LeaseGate>();
    return loadInstalledGate(*dir,keys);
}
} // namespace statemotion::licensing
