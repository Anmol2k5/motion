#Requires -Version 5.1
<#
StateMotion Windows x64 release installer (native effect + separate Adobe UXP install action).
Use an independently obtained manifest SHA-256 and publisher thumbprint. Do not bypass
PowerShell execution policy. This script never downloads assets, activates licenses,
launches host applications, or changes Adobe installation databases directly.
#>
[CmdletBinding(SupportsShouldProcess=$true, ConfirmImpact='Medium')]
param(
    [ValidateSet('ValidatePackage','Status','Install','Repair','Uninstall','InstallPanel','CheckPanel','InstallBundle','InstallActivation','RepairActivation','UninstallActivation')]
    [string]$Action = 'Status',
    [string]$PackageDirectory = $PSScriptRoot,
    [Parameter(Mandatory=$true)]
    [ValidatePattern('^[A-Fa-f0-9]{64}$')][string]$TrustedManifestSha256,
    [ValidatePattern('^[A-Fa-f0-9]{40}$')][string]$PublisherThumbprint,
    [string]$MediaCorePath,
    [switch]$AllowHostValidation
)
$ErrorActionPreference = 'Stop'
# Process-local only: avoid loading PowerShell modules from writable user paths
# in an elevated installer worker. No global execution-policy/settings changes.
$env:PSModulePath = Join-Path $PSHOME 'Modules'
Set-StrictMode -Version Latest
$Product = 'StateMotion'
$Match = 'AE.io.github.anmol2k5.statemotion.effect'
$PanelId = 'io.github.anmol2k5.statemotion.panel'
$RequiredFiles = [ordered]@{
    native = 'StateMotion.aex'; panel = 'StateMotion.ccx'; installer = 'Install-StateMotion.ps1';
    panelEvidence = 'panel-evidence.json'; nativeEvidence = 'native-evidence.json'; hostEvidence = 'host-evidence.json';
    activation = 'StateMotion-License.exe'; activationEvidence = 'activation-evidence.json'; thirdPartyNotices = 'THIRD-PARTY-NOTICES.txt';
    eula = 'EULA.txt'; privacy = 'PRIVACY.txt'; installationGuide = 'INSTALLATION.txt'
}
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitProcess -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'StateMotion release installer requires native x64 Windows PowerShell.'
}
function Get-ExactHash([string]$File) {
    $item = Get-Item -LiteralPath $File -Force
    if ($item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -le 0) {
        throw "Expected a nonempty regular file: $File"
    }
    return (Get-FileHash -Algorithm SHA256 -LiteralPath $item.FullName).Hash.ToLowerInvariant()
}
function Assert-NoReparse([string]$Path) {
    $full = [IO.Path]::GetFullPath($Path)
    if ($full -notmatch '^[A-Za-z]:\\') { throw 'Network/device paths are not supported.' }
    $cursor = $full
    while ($cursor) {
        if (Test-Path -LiteralPath $cursor) {
            $item = Get-Item -LiteralPath $cursor -Force
            if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Reparse point rejected: $cursor" }
        }
        $up = [IO.Path]::GetDirectoryName($cursor)
        if ($up -eq $cursor) { break }
        $cursor = $up
    }
    return $full
}
function Assert-TrustedSignature([string]$File, [string]$Thumbprint) {
    $sig = Get-AuthenticodeSignature -LiteralPath $File
    if ($sig.Status -ne [System.Management.Automation.SignatureStatus]::Valid -or $null -eq $sig.SignerCertificate -or
        $sig.SignerCertificate.Thumbprint -ne $Thumbprint) { throw "Untrusted code signature: $File" }
}
function Assert-ReleasePackage {
    $package = Assert-NoReparse $PackageDirectory
    if (-not (Test-Path -LiteralPath $package -PathType Container)) { throw 'Release directory missing.' }
    $manifestPath = Join-Path $package 'release.json'
    # Hash the exact bytes that will be decoded, never hash a path and then
    # independently re-read it. This prevents manifest substitution between checks.
    $null = Assert-NoReparse $manifestPath
    $manifestFile = [IO.File]::Open($manifestPath,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
    try {
        if ($manifestFile.Length -le 0 -or $manifestFile.Length -gt 1048576) { throw 'Unexpected release manifest length.' }
        $bytes = New-Object byte[] ([int]$manifestFile.Length)
        $offset = 0
        while ($offset -lt $bytes.Length) {
            $read = $manifestFile.Read($bytes,$offset,$bytes.Length-$offset)
            if ($read -le 0) { throw 'Incomplete release manifest.' }
            $offset += $read
        }
        $hasher = [Security.Cryptography.SHA256]::Create()
        try { $digest = ([BitConverter]::ToString($hasher.ComputeHash($bytes))).Replace('-','').ToLowerInvariant() } finally { $hasher.Dispose() }
        if ($digest -cne $TrustedManifestSha256.ToLowerInvariant()) { throw 'Release manifest hash mismatch.' }
        $manifest = ([Text.UTF8Encoding]::new($false,$true)).GetString($bytes) | ConvertFrom-Json
    } finally { $manifestFile.Dispose() }
    if ($manifest.panelProfile -eq 'internal-2602') {
        if (-not $AllowHostValidation -or $manifest.channel -ne 'host-validation' -or
            $manifest.licenseProfile -ne 'development' -or $manifest.minimumPremiere -ne '26.0.2') {
            throw 'Internal 26.0.2 testing requires a dedicated development package.'
        }
        $PanelId = 'io.github.anmol2k5.statemotion.internalqa2602'
    }
    if ($manifest.schemaVersion -ne 1 -or $manifest.product -ne $Product -or $manifest.target -ne 'windows-x64' -or
        $manifest.effectMatchName -ne $Match -or $manifest.panelId -ne $PanelId -or
        $manifest.version -notmatch '^((0|[1-9][0-9]{0,5})\.){2}(0|[1-9][0-9]{0,5})$' -or
        $manifest.panelVersion -notmatch '^((0|[1-9][0-9]{0,5})\.){2}(0|[1-9][0-9]{0,5})$' -or
        $manifest.minimumPremiere -notmatch '^\d+\.\d+\.\d+$' -or $manifest.source.commit -notmatch '^[0-9a-f]{40}$' -or $manifest.source.dirty -ne $false -or
        $manifest.contract.schemaVersion -ne 1 -or $manifest.contract.bindingRevision -lt 1 -or $manifest.contract.parameterCount -lt 1 -or
        $manifest.contract.sha256 -notmatch '^[0-9a-f]{64}$') { throw 'Invalid StateMotion release identity/provenance.' }
    if ($manifest.licenseProfile -notin @('commercial','development') -or $manifest.channel -notin @('commercial','host-validation')) { throw 'Unknown release channel.' }
    if ($manifest.channel -eq 'host-validation' -and -not $AllowHostValidation) { throw 'Not a commercial release. Controlled QA requires explicit -AllowHostValidation.' }
    if ($manifest.channel -eq 'commercial' -and ($manifest.licenseProfile -ne 'commercial' -or $manifest.hostValidation -ne 'operator-certified' -or
        $null -eq $manifest.nativeComponentVersion -or $manifest.nativeComponentVersion.stage -ne 'release' -or
        -not $PublisherThumbprint -or $manifest.publisherThumbprint -ne $PublisherThumbprint)) { throw 'Commercial package requires the exact independently trusted publisher thumbprint.' }
    $expectedKeys = @('native','panel','installer','panelEvidence','nativeEvidence')
    if ($manifest.channel -eq 'commercial') { $expectedKeys += @('hostEvidence','eula','privacy','installationGuide') }
    if ($manifest.licenseProfile -eq 'commercial') { $expectedKeys += @('activation','activationEvidence','thirdPartyNotices') }
    $actualKeys = @($manifest.artifacts.PSObject.Properties.Name | Sort-Object)
    if (($actualKeys -join ',') -ne (($expectedKeys | Sort-Object) -join ',')) { throw 'Unexpected artifact inventory.' }
    $expectedNames = @('release.json','SHA256SUMS.txt') + @($expectedKeys | ForEach-Object { $RequiredFiles[$_] })
    $actualNames = @(Get-ChildItem -LiteralPath $package -Force | ForEach-Object { $_.Name })
    if ((($actualNames | Sort-Object) -join ',') -cne (($expectedNames | Sort-Object) -join ',')) { throw 'Release directory has unexpected/missing files.' }
    foreach ($kind in $expectedKeys) {
        $record = $manifest.artifacts.$kind
        if ($record.file -cne $RequiredFiles[$kind] -or $record.sha256 -notmatch '^[0-9a-f]{64}$' -or $record.bytes -le 0) { throw "Invalid artifact record: $kind" }
        $file = Join-Path $package $RequiredFiles[$kind]
        if ((Get-ExactHash $file) -ne $record.sha256 -or (Get-Item -LiteralPath $file).Length -ne $record.bytes) { throw "Artifact checksum/length mismatch: $kind" }
    }
    # Do not run a differently signed copy of the installer from another package.
    if ((Get-ExactHash $PSCommandPath) -ne $manifest.artifacts.installer.sha256) { throw 'Installer script differs from release inventory.' }
    if ($manifest.publisherThumbprint) {
        if (-not $PublisherThumbprint -or $manifest.publisherThumbprint -ne $PublisherThumbprint) { throw 'Signed package requires the matching independent publisher thumbprint.' }
        Assert-TrustedSignature $PSCommandPath $PublisherThumbprint
        Assert-TrustedSignature (Join-Path $package $RequiredFiles.native) $PublisherThumbprint
        if ($manifest.licenseProfile -eq 'commercial') { Assert-TrustedSignature (Join-Path $package $RequiredFiles.activation) $PublisherThumbprint }
    }
    return [pscustomobject]@{ Directory = $package; Manifest = $manifest }
}
function Assert-Administrator {
    $principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
    if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw 'Run native installation from an administrator PowerShell. Do not change ACLs.' }
}
function Assert-NoAdobeHosts {
    $active = @(Get-Process | Where-Object { $_.ProcessName -in @('Adobe Premiere Pro','Adobe Media Encoder','AfterFX','Adobe Audition','Adobe Premiere Pro (Beta)','Adobe Media Encoder (Beta)') })
    if ($active.Count -gt 0) { throw 'Close Premiere, Media Encoder, After Effects, and Audition before changing MediaCore.' }
}
function Get-MediaCoreCandidates {
    $paths = @()
    $key = 'HKLM:\SOFTWARE\Adobe\Premiere Pro'
    if (Test-Path -LiteralPath $key) {
        foreach ($versionKey in (Get-ChildItem -LiteralPath $key)) {
            $value = $versionKey.GetValue('CommonPluginInstallPath')
            if ($value -is [string] -and $value.Trim()) { $paths += [Environment]::ExpandEnvironmentVariables($value) }
        }
    }
    $paths += (Join-Path $env:ProgramFiles 'Adobe\Common\Plugins\7.0\MediaCore')
    $paths += (Join-Path $env:ProgramFiles 'Adobe\Common\Plug-ins\7.0\MediaCore')
    # Only Adobe-provided registry hints and conventional existing paths are accepted.
    $results = @()
    foreach ($entry in $paths) {
        if (-not [IO.Path]::IsPathRooted($entry)) { continue }
        $entry = [IO.Path]::GetFullPath($entry).TrimEnd('\')
        if ((Split-Path -Leaf $entry) -ine 'MediaCore') { continue }
        if (Test-Path -LiteralPath $entry -PathType Container) { $results += (Assert-NoReparse $entry) }
    }
    return @($results | Sort-Object -Unique)
}
function Assert-VisualCppRuntime($Package) {
    # This is a prerequisite discovery, not proof of exact DLL ABI compatibility.
    # Actual clean-machine test is required before commercial certification.
    $runtimeKeys = @('HKLM:\SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64',
                     'HKLM:\SOFTWARE\WOW6432Node\Microsoft\VisualStudio\14.0\VC\Runtimes\x64')
    $available = $false
    foreach ($key in $runtimeKeys) {
        if (Test-Path -LiteralPath $key) {
            $registryItem = Get-Item -LiteralPath $key
            if ($registryItem.GetValue('Installed',0) -eq 1 -and $registryItem.GetValue('Version','') -match '^v?14\.') { $available = $true }
        }
    }
    if (-not $available) { throw 'Install/update the official Microsoft Visual C++ v14 x64 Redistributable, then retry. See the installation guide.' }
    $nativeReceipt = Get-Content -LiteralPath (Join-Path $Package.Directory $RequiredFiles.nativeEvidence) -Raw -Encoding UTF8 | ConvertFrom-Json
    $imports = @()
    if ($nativeReceipt.PSObject.Properties.Name -contains 'imports') { $imports += @($nativeReceipt.imports) }
    if ($Package.Manifest.licenseProfile -eq 'commercial') {
        $activationReceipt = Get-Content -LiteralPath (Join-Path $Package.Directory $RequiredFiles.activationEvidence) -Raw -Encoding UTF8 | ConvertFrom-Json
        $imports += @($activationReceipt.imports)
    }
    foreach ($module in @($imports | Where-Object { $_ -match '^(?:msvcp140|vcruntime140|concrt140|ucrtbase)[a-z0-9_]*\.dll$' } | Sort-Object -Unique)) {
        if (-not (Test-Path -LiteralPath (Join-Path ([Environment]::SystemDirectory) $module) -PathType Leaf)) { throw "Microsoft runtime dependency $module missing. Update the official VC x64 Redistributable." }
    }
}

function Get-PremiereExecutables {
    $executables = @()
    $appKey = 'HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\Adobe Premiere Pro.exe'
    if (Test-Path -LiteralPath $appKey) {
        $value = (Get-Item -LiteralPath $appKey).GetValue('')
        if ($value -is [string]) { $executables += $value.Trim('"') }
    }
    $adobe = Join-Path $env:ProgramFiles 'Adobe'
    if (Test-Path -LiteralPath $adobe -PathType Container) {
        foreach ($directory in (Get-ChildItem -LiteralPath $adobe -Directory | Where-Object { $_.Name -like 'Adobe Premiere Pro*' })) {
            $executables += (Join-Path $directory.FullName 'Adobe Premiere Pro.exe')
        }
    }
    return @($executables | Sort-Object -Unique)
}
function Get-PremiereLocalPluginRoots {
    # App-local folders are discovery only. Never install into these paths.
    $roots = @()
    foreach ($exe in (Get-PremiereExecutables)) {
        if (-not [IO.Path]::IsPathRooted($exe)) { continue }
        foreach ($folder in @('PlugIns','Plug-ins')) {
            $roots += Join-Path (Split-Path -Parent $exe) $folder
        }
    }
    $key = 'HKLM:\SOFTWARE\Adobe\Premiere Pro'
    if (Test-Path -LiteralPath $key) {
        foreach ($versionKey in (Get-ChildItem -LiteralPath $key)) {
            $value = $versionKey.GetValue('PluginInstallPath')
            if ($value -is [string] -and $value.Trim()) {
                $roots += [Environment]::ExpandEnvironmentVariables($value)
            }
        }
    }
    foreach ($root in ($roots | Sort-Object -Unique)) {
        if ([IO.Path]::IsPathRooted($root) -and (Test-Path -LiteralPath $root -PathType Container)) {
            Assert-NoReparse $root
        }
    }
}
function Assert-HostVersion([version]$Minimum) {
    foreach ($exe in (Get-PremiereExecutables)) {
        if (Test-Path -LiteralPath $exe -PathType Leaf) {
            $item = Get-Item -LiteralPath (Assert-NoReparse $exe)
            if ($item.Name -ine 'Adobe Premiere Pro.exe') { continue }
            $version = $item.VersionInfo.ProductVersion
            if ($version -match '^\s*(\d+\.\d+\.\d+(?:\.\d+)?)') {
                if ([version]$Matches[1] -ge $Minimum) { return }
            }
        }
    }
    throw "Cannot confirm installed Premiere Pro version $Minimum or newer. Use Creative Cloud Desktop to install/verify a supported host."
}
function Read-OwnedReceipt([string]$Receipt) {
    $null = Get-ExactHash $Receipt
    $owner = Get-Content -LiteralPath $Receipt -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($owner.schemaVersion -ne 1 -or $owner.product -ne $Product -or $owner.matchName -ne $Match -or
        $owner.version -notmatch '^((0|[1-9][0-9]{0,5})\.){2}(0|[1-9][0-9]{0,5})$' -or
        $owner.sourceCommit -notmatch '^[0-9a-f]{40}$' -or $owner.nativeSha256 -notmatch '^[0-9a-f]{64}$') {
        throw 'Unrecognized installation receipt. Refusing to overwrite/remove it.'
    }
    return $owner
}
function Get-OwnedReceipt([string]$Receipt, [string]$Binary) {
    $receiptPresent = Test-Path -LiteralPath $Receipt
    $binaryPresent = Test-Path -LiteralPath $Binary
    if (-not ($receiptPresent -or $binaryPresent)) { return $null }
    if (-not ($receiptPresent -and $binaryPresent)) { throw 'Incomplete prior installation. Preserve files and inspect manually, or use Repair for a missing exact-package binary.' }
    $owner = Read-OwnedReceipt $Receipt
    if ((Get-ExactHash $Binary) -ne $owner.nativeSha256) { throw 'Externally modified installation. Refusing to overwrite/remove it.' }
    return $owner
}
function Test-SameOwner($First,$Second) {
    if ($null -eq $First -or $null -eq $Second) { return ($null -eq $First -and $null -eq $Second) }
    return ($First.nativeSha256 -ceq $Second.nativeSha256 -and $First.version -ceq $Second.version -and $First.sourceCommit -ceq $Second.sourceCommit)
}
function Assert-RepairReceipt([string]$Receipt,[string]$Binary,$Package,[string]$Kind) {
    if (Test-Path -LiteralPath $Binary) { return (Get-OwnedReceipt $Receipt $Binary) }
    if (-not (Test-Path -LiteralPath $Receipt)) { throw 'No existing managed receipt to repair. Use Install for a new installation.' }
    $owner = Read-OwnedReceipt $Receipt
    if ($owner.version -ne $Package.Manifest.version -or $owner.sourceCommit -ne $Package.Manifest.source.commit -or
        $owner.nativeSha256 -ne $Package.Manifest.artifacts.$Kind.sha256) {
        throw 'Repair requires the exact original release matching the intact receipt.'
    }
    return $owner
}
function Repair-ManagedBinary([string]$Directory,[string]$Binary,[string]$Receipt,$Package,[string]$Kind) {
    $owner = Assert-RepairReceipt $Receipt $Binary $Package $Kind
    if ($owner.version -ne $Package.Manifest.version -or $owner.sourceCommit -ne $Package.Manifest.source.commit -or
        $owner.nativeSha256 -ne $Package.Manifest.artifacts.$Kind.sha256) { throw 'Repair requires the exact installed release.' }
    if (Test-Path -LiteralPath $Binary) {
        if ($Package.Manifest.publisherThumbprint) { Assert-TrustedSignature $Binary $PublisherThumbprint }
        Write-Output 'Managed binary already matches the exact verified package.'; return
    }
    $stage = Join-Path $Directory ("repair.$([Guid]::NewGuid().ToString('N')).pending")
    $moved = $false
    try {
        [IO.File]::Copy((Join-Path $Package.Directory $RequiredFiles[$Kind]),$stage,$false)
        if ((Get-ExactHash $stage) -ne $owner.nativeSha256) { throw 'Repair staging checksum mismatch.' }
        Assert-NoAdobeHosts
        $fresh = Assert-RepairReceipt $Receipt $Binary $Package $Kind
        if (-not (Test-SameOwner $fresh $owner) -or (Test-Path -LiteralPath $Binary)) { throw 'Repair state changed before commit.' }
        [IO.File]::Move($stage,$Binary)
        $moved = $true
        $verified = Get-OwnedReceipt $Receipt $Binary
        if ($verified.nativeSha256 -ne $owner.nativeSha256) { throw 'Repair verification failed.' }
        if ($Package.Manifest.publisherThumbprint) { Assert-TrustedSignature $Binary $PublisherThumbprint }
    } catch {
        # Remove only the file this operation created, and only if it still has
        # the known digest; retain evidence rather than delete unknown bytes.
        if ($moved -and (Get-ExactHash $Binary) -eq $owner.nativeSha256) { [IO.File]::Delete($Binary) }
        throw
    } finally {
        if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Force -ErrorAction Continue }
    }
    Write-Output 'Missing managed binary restored from the exact verified release. Actual Adobe host behavior is not yet proven.'
}
function Assert-NoDuplicateNative($Paths, [string]$Allowed) {
    # Enumerate without following junctions or links. If a plugin subtree cannot
    # be inspected safely, stop; do not pretend duplicates have been excluded.
    $visited = 0
    $scanPaths = @($Paths) + @(Get-PremiereLocalPluginRoots)
    foreach ($base in ($scanPaths | Sort-Object -Unique)) {
        $dirs = New-Object 'System.Collections.Generic.Stack[string]'
        $dirs.Push($base)
        while ($dirs.Count) {
            $visited += 1
            if ($visited -gt 10000) { throw 'Plugin scan exceeds safety bound; inspect manually.' }
            $dir = $dirs.Pop()
            foreach ($item in (Get-ChildItem -LiteralPath $dir -Force)) {
                if ($item.PSIsContainer) {
                    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Cannot inspect linked plugin folder: $($item.FullName)" }
                    $dirs.Push($item.FullName)
                } elseif ($item.Name -ieq 'StateMotion.aex' -and $item.FullName -ine $Allowed) {
                    throw "Duplicate/unmanaged StateMotion effect: $($item.FullName). Remove or back up manually before installation."
                }
            }
        }
    }
}
function Install-Native([string]$Directory, [string]$Binary, [string]$Receipt, $Package, $Owner, [string]$Kind = 'native') {
    $manifest = $Package.Manifest
    $nativeHash = $manifest.artifacts.$Kind.sha256
    if ($null -ne $Owner) {
        if ([version]$Owner.version -gt [version]$manifest.version) { throw 'Downgrade refused; uninstall deliberately if rollback is needed.' }
        if ([version]$Owner.version -eq [version]$manifest.version) {
            if ($Owner.nativeSha256 -eq $nativeHash) {
                if ($manifest.publisherThumbprint) { Assert-TrustedSignature $Binary $PublisherThumbprint }
                Write-Output 'Exact managed release already installed. Adobe host behavior has not been verified.'; return
            }
            throw 'Different binaries claim the same version. Publish a new version instead.'
        }
    }
    $stamp = [Guid]::NewGuid().ToString('N')
    $stageNative = Join-Path $Directory ("native.$stamp.pending")
    $stageReceipt = Join-Path $Directory ("receipt.$stamp.pending")
    $backupNative = Join-Path $Directory ("native.$stamp.rollback")
    $backupReceipt = Join-Path $Directory ("receipt.$stamp.rollback")
    $nativeChanged = $false; $receiptChanged = $false; $complete = $false; $rollbackVerified = $false
    try {
        [IO.File]::Copy((Join-Path $Package.Directory $RequiredFiles[$Kind]), $stageNative, $false)
        if ((Get-ExactHash $stageNative) -ne $nativeHash) { throw 'Native payload changed during staging.' }
        $data = [ordered]@{schemaVersion=1; product=$Product; matchName=$Match; version=$manifest.version; sourceCommit=$manifest.source.commit; nativeSha256=$nativeHash}
        $newStream = [IO.File]::Open($stageReceipt, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
        try { $bytes = [Text.Encoding]::UTF8.GetBytes(($data | ConvertTo-Json -Compress)); $newStream.Write($bytes,0,$bytes.Length); $newStream.Flush($true) } finally { $newStream.Dispose() }
        Assert-NoAdobeHosts
        # Revalidate prior ownership immediately before the atomic replacement.
        $now = Get-OwnedReceipt $Receipt $Binary
        if (-not (Test-SameOwner $Owner $now)) { throw 'Installed binary changed before commit.' }
        if ($null -eq $Owner) { [IO.File]::Move($stageNative,$Binary) }
        else { [IO.File]::Replace($stageNative,$Binary,$backupNative) }
        $nativeChanged = $true
        if ((Get-ExactHash $Binary) -ne $nativeHash) { throw 'Final native file checksum mismatch.' }
        if ($manifest.publisherThumbprint) { Assert-TrustedSignature $Binary $PublisherThumbprint }
        if ($null -eq $Owner) { [IO.File]::Move($stageReceipt,$Receipt) }
        else { [IO.File]::Replace($stageReceipt,$Receipt,$backupReceipt) }
        $receiptChanged = $true
        $verified = Get-OwnedReceipt $Receipt $Binary
        if ($verified.nativeSha256 -ne $nativeHash -or $verified.version -ne $manifest.version) { throw 'Installation receipt verification failed.' }
        $complete = $true
    } catch {
        $problem = $_.Exception.Message
        try {
            if ($receiptChanged) {
                if (Test-Path -LiteralPath $backupReceipt) { [IO.File]::Replace($backupReceipt,$Receipt,[System.Management.Automation.Language.NullString]::Value) }
                elseif ($null -eq $Owner) { [IO.File]::Delete($Receipt) }
            }
            if ($nativeChanged) {
                if (Test-Path -LiteralPath $backupNative) { [IO.File]::Replace($backupNative,$Binary,[System.Management.Automation.Language.NullString]::Value) }
                elseif ($null -eq $Owner -and (Get-ExactHash $Binary) -eq $nativeHash) { [IO.File]::Delete($Binary) }
            }
            $restored = Get-OwnedReceipt $Receipt $Binary
            if (-not (Test-SameOwner $restored $Owner)) { throw 'Rollback verification failed.' }
            $rollbackVerified = $true
        } catch { throw "Installation failed: $problem. Rollback incomplete; preserve rollback files and seek support. $($_.Exception.Message)" }
        throw "Installation failed and previous native state was restored: $problem"
    } finally {
        if ($complete -or $rollbackVerified) {
            foreach ($temporary in @($stageNative,$stageReceipt)) { if (Test-Path -LiteralPath $temporary) { Remove-Item -LiteralPath $temporary -Force -ErrorAction Continue } }
        }
        if ($complete) {
            foreach ($backup in @($backupNative,$backupReceipt)) { if (Test-Path -LiteralPath $backup) { Remove-Item -LiteralPath $backup -Force -ErrorAction Continue } }
        }
    }
    if ($Kind -eq 'native') { Write-Output 'Native effect installed and file checksum verified. Run InstallPanel separately; test actual Premiere and export before relying on the release.' }
    else { Write-Output 'Managed activation utility installed and checksum verified. Run it as the actual non-elevated Premiere user. No license was activated.' }
}
function Uninstall-Native([string]$Directory,[string]$Binary,[string]$Receipt,$Owner,[string]$Kind = 'native') {
    if ($null -eq $Owner) { Write-Output 'No managed StateMotion native effect present.'; return }
    Assert-NoAdobeHosts
    $current = Get-OwnedReceipt $Receipt $Binary
    if (-not (Test-SameOwner $current $Owner)) { throw 'Installed binary or receipt changed before removal.' }
    $stamp = [Guid]::NewGuid().ToString('N')
    $backupNative = Join-Path $Directory ("uninstall.$stamp.native.rollback")
    $backupReceipt = Join-Path $Directory ("uninstall.$stamp.receipt.rollback")
    [IO.File]::Move($Binary,$backupNative)
    try { [IO.File]::Move($Receipt,$backupReceipt) }
    catch { [IO.File]::Move($backupNative,$Binary); throw }
    # The original installed paths are now absent; only our two uniquely named
    # backup files are removed. Leave user presets, licenses and project files alone.
    if ((Test-Path -LiteralPath $Binary) -or (Test-Path -LiteralPath $Receipt)) { throw 'Native uninstall could not confirm absence. Preserve rollback files.' }
    Remove-Item -LiteralPath $backupNative,$backupReceipt -Force -ErrorAction Stop
    if ($Kind -eq 'native') { Write-Output 'Managed native effect removed. Remove the StateMotion panel through Creative Cloud Desktop > Manage Plugins. User data was not removed.' }
    else { Write-Output 'Managed activation utility removed. Licensing state, preferences and project files were not removed.' }
}

$package = Assert-ReleasePackage
if ($Action -eq 'ValidatePackage') { Write-Output "Package inventory verified: $($package.Manifest.version) ($($package.Manifest.channel)); no host operation performed."; return }
# Keep both machine-wide operations in one UAC session. The separate
# Adobe operation must run under the original Premiere user's identity.
if ($Action -eq 'InstallBundle') {
    $options = @{
        PackageDirectory = $package.Directory
        TrustedManifestSha256 = $TrustedManifestSha256
        PublisherThumbprint = $PublisherThumbprint
        AllowHostValidation = $AllowHostValidation
    }
    if ($MediaCorePath) { $options.MediaCorePath = $MediaCorePath }
    $steps = @('Install')
    if ($package.Manifest.licenseProfile -eq 'commercial') { $steps += 'InstallActivation' }
    foreach ($step in $steps) { & $PSCommandPath @options -Action $step -WhatIf }
    if ($WhatIfPreference) { return }
    Assert-Administrator
    foreach ($step in $steps) { & $PSCommandPath @options -Action $step }
    return
}
if ($Action -in @('CheckPanel','InstallPanel')) {
    Assert-HostVersion ([version]$package.Manifest.minimumPremiere)
    Assert-NoAdobeHosts
    $upia = Join-Path $env:CommonProgramFiles 'Adobe\Adobe Desktop Common\RemoteComponents\UPI\UnifiedPluginInstallerAgent\UnifiedPluginInstallerAgent.exe'
    if (-not (Test-Path -LiteralPath $upia -PathType Leaf)) { throw 'Adobe UPIA missing. Update Creative Cloud Desktop and run Setup again.' }
    $upia = Assert-NoReparse $upia
    $upiaSignature = Get-AuthenticodeSignature -LiteralPath $upia
    if ($upiaSignature.Status -ne [System.Management.Automation.SignatureStatus]::Valid -or $null -eq $upiaSignature.SignerCertificate -or
        $upiaSignature.SignerCertificate.Subject -notmatch '(?i)(?:^|,\s*)(?:O|CN)=Adobe (?:Inc\.?|Systems Incorporated)(?:,|$)') { throw 'Adobe UPIA signature not verified. Use the official Creative Cloud Desktop installation flow instead.' }
    if ($Action -eq 'CheckPanel') { return }
    $panelCandidates = @(Get-MediaCoreCandidates)
    $matchingNative = @()
    foreach ($candidate in $panelCandidates) {
        $dir = Assert-NoReparse (Join-Path $candidate 'StateMotion')
        $candidateBinary = Join-Path $dir 'StateMotion.aex'
        $candidateReceipt = Join-Path $dir 'installation.json'
        if ((Test-Path -LiteralPath $candidateBinary) -or (Test-Path -LiteralPath $candidateReceipt)) {
            $native = Get-OwnedReceipt $candidateReceipt $candidateBinary
            if ($null -ne $native -and $native.version -eq $package.Manifest.version -and
                $native.nativeSha256 -eq $package.Manifest.artifacts.native.sha256) { $matchingNative += $candidateBinary }
        }
    }
    if ($matchingNative.Count -ne 1) { throw 'Install the matching verified native effect first.' }
    Assert-NoDuplicateNative $panelCandidates $matchingNative[0]
    $panel = Join-Path $package.Directory $RequiredFiles.panel
    if ($PSCmdlet.ShouldProcess($panel,'Invoke Adobe UPIA /install (may ask for confirmation)')) {
        $panelLock = [IO.File]::Open($panel,[IO.FileMode]::Open,[IO.FileAccess]::Read,[IO.FileShare]::Read)
        try {
            if ((Get-ExactHash $panel) -ne $package.Manifest.artifacts.panel.sha256) { throw 'Panel package changed before dispatch.' }
            & $upia '/install' $panel
            if ($LASTEXITCODE -ne 0) { throw "Adobe UPIA install returned $LASTEXITCODE. Inspect Adobe's install logs." }
        } finally { $panelLock.Dispose() }
        Write-Output 'Adobe installer returned success. Verify the StateMotion panel in Creative Cloud Desktop > Manage Plugins and Premiere Window > UXP Plugins. Host compatibility and actual panel installation are not proven by this exit code.'
    }
    return
}
if ($Action -in @('InstallActivation','RepairActivation','UninstallActivation')) {
    if ($package.Manifest.licenseProfile -ne 'commercial') { throw 'This package does not include the commercial activation utility.' }
    $owned = Assert-NoReparse (Join-Path $env:ProgramFiles 'StateMotion')
    $binary = Join-Path $owned $RequiredFiles.activation
    $receipt = Join-Path $owned 'activation-installation.json'
    if ($Action -eq 'RepairActivation') { $owner = Assert-RepairReceipt $receipt $binary $package 'activation' }
    else { $owner = Get-OwnedReceipt $receipt $binary }
    if ($Action -eq 'UninstallActivation' -and $null -eq $owner) { Write-Output 'No managed activation utility present.'; return }
    if ($Action -ne 'UninstallActivation') { Assert-VisualCppRuntime $package }
    Assert-NoAdobeHosts
    if (-not $PSCmdlet.ShouldProcess($binary, $Action)) { return }
    Assert-Administrator
    if (-not (Test-Path -LiteralPath $owned -PathType Container)) { $null = [IO.Directory]::CreateDirectory($owned) }
    $null = Assert-NoReparse $owned
    $lockPath = Assert-NoReparse (Join-Path $owned 'installation.lock')
    $lock = [IO.File]::Open($lockPath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
    try {
        if (@(Get-ChildItem -LiteralPath $owned -Force | Where-Object { $_.Name -match '\.(?:pending|rollback)$' }).Count -gt 0) { throw 'Interrupted activation installation. Preserve transaction evidence.' }
        if ($Action -eq 'RepairActivation') { Repair-ManagedBinary $owned $binary $receipt $package 'activation' }
        else {
            $owner = Get-OwnedReceipt $receipt $binary
            if ($Action -eq 'InstallActivation') { Install-Native $owned $binary $receipt $package $owner 'activation' }
            else { Uninstall-Native $owned $binary $receipt $owner 'activation' }
        }
    } finally { $lock.Dispose() }
    return
}
$candidates = @(Get-MediaCoreCandidates)
if ($candidates.Count -eq 0) { throw 'Cannot locate an existing Adobe MediaCore folder.' }
if ($MediaCorePath) {
    $chosen = (Assert-NoReparse $MediaCorePath).TrimEnd('\')
    if ($chosen -notin $candidates) { throw 'Choose one of the detected Adobe MediaCore folders.' }
} elseif ($candidates.Count -eq 1) { $chosen = $candidates[0] }
else { throw ('Multiple Adobe MediaCore candidates. Choose -MediaCorePath explicitly: ' + ($candidates -join '; ')) }
$ownedDirectory = Assert-NoReparse (Join-Path $chosen 'StateMotion')
$binary = Join-Path $ownedDirectory 'StateMotion.aex'
$receipt = Join-Path $ownedDirectory 'installation.json'
$owner = if ($Action -eq 'Repair') { Assert-RepairReceipt $receipt $binary $package 'native' } else { Get-OwnedReceipt $receipt $binary }
if ($Action -eq 'Status') {
    Assert-NoDuplicateNative $candidates $binary
    if ($null -eq $owner) { Write-Output 'No managed StateMotion native effect found.' }
    else { Write-Output "Verified installed native checksum for version $($owner.version). Panel status requires Creative Cloud Desktop." }
    return
}
if ($Action -in @('Install','Repair')) { Assert-HostVersion ([version]$package.Manifest.minimumPremiere); Assert-VisualCppRuntime $package }
Assert-NoAdobeHosts
Assert-NoDuplicateNative $candidates $binary
if ($Action -eq 'Uninstall' -and $null -eq $owner) { Write-Output 'No managed StateMotion native effect present.'; return }
if (-not $PSCmdlet.ShouldProcess($binary, "$Action verified StateMotion native effect")) { return }
Assert-Administrator
if (-not (Test-Path -LiteralPath $ownedDirectory -PathType Container)) { $null = [IO.Directory]::CreateDirectory($ownedDirectory) }
$null = Assert-NoReparse $ownedDirectory
$lockPath = Join-Path $ownedDirectory 'installation.lock'
$null = Assert-NoReparse $lockPath
$lock = [IO.File]::Open($lockPath,[IO.FileMode]::OpenOrCreate,[IO.FileAccess]::ReadWrite,[IO.FileShare]::None)
try {
    if (@(Get-ChildItem -LiteralPath $ownedDirectory -Force | Where-Object { $_.Name -match '\.(?:pending|rollback)$' }).Count -gt 0) { throw 'Interrupted transaction evidence found. Inspect and recover before retrying.' }
    if ($Action -eq 'Repair') {
        Assert-NoDuplicateNative $candidates $binary
        Repair-ManagedBinary $ownedDirectory $binary $receipt $package 'native'
        return
    }
    $owner = Get-OwnedReceipt $receipt $binary
    Assert-NoDuplicateNative $candidates $binary
    if ($Action -eq 'Install') { Install-Native $ownedDirectory $binary $receipt $package $owner }
    elseif ($Action -eq 'Uninstall') { Uninstall-Native $ownedDirectory $binary $receipt $owner }
} finally { $lock.Dispose() }
