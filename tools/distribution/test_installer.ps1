# Runs only isolated file transactions. Never invokes Setup or writes to Adobe paths.
#Requires -Version 5.1
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$tokens=$null
$errors=$null
$source=Join-Path $PSScriptRoot 'Install-StateMotion.ps1'
$ast=[System.Management.Automation.Language.Parser]::ParseFile($source,[ref]$tokens,[ref]$errors)
if ($errors.Count) { throw ($errors | Out-String) }
foreach ($fn in $ast.FindAll({param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst]},$false)) {
    . ([scriptblock]::Create($fn.Extent.Text))
}
function Assert-NoAdobeHosts {}
# Keep the fixture hermetic, including on a Windows machine with Premiere installed.
function Get-PremiereLocalPluginRoots {return (Split-Path -Parent $local)}
function Assert-TrustedSignature {throw 'test signature rejection'}
function Assert-Fails([scriptblock]$Check,[string]$Message) {
    try { & $Check } catch {
        if ($_.Exception.Message -notlike "*$Message*") {throw}
        return
    }
    throw "Expected failure matching $Message"
}
$dir=Join-Path ([IO.Path]::GetTempPath()) ('statemotion-test-'+[Guid]::NewGuid().ToString('N'))
$Product='StateMotion'
$Match='AE.io.github.anmol2k5.statemotion.effect'
$RequiredFiles=@{native='StateMotion.aex'}
$PublisherThumbprint='A'*40
$root=Join-Path $dir 'MediaCore'
$managed=Join-Path $root 'StateMotion'
$binary=Join-Path $managed 'StateMotion.aex'
$receipt=Join-Path $managed 'installation.json'
$pkg=Join-Path $dir 'package'
$payload=Join-Path $pkg 'StateMotion.aex'
$local=Join-Path $dir 'Adobe Premiere Pro/PlugIns/Common'
$settings=Join-Path $managed 'user-data.txt'
function Fixture($v,$signed) {
    [IO.File]::WriteAllText($payload,"Test payload $v")
    return [pscustomobject]@{ Directory=$pkg; Manifest=[pscustomobject]@{
        version=$v;publisherThumbprint=$signed;source=@{commit=('a'*40)}
        artifacts=@{native=@{sha256=(Get-ExactHash $payload)}}} }
}
try {
    foreach ($folder in @($managed,$pkg,$local)) {$null=[IO.Directory]::CreateDirectory($folder)}
    [IO.File]::WriteAllText($settings,'untouched')
    $v1=Fixture '0.1.0' $null
    Install-Native $managed $binary $receipt $v1 $null
    $owner=Get-OwnedReceipt $receipt $binary
    Assert-NoDuplicateNative @($root) $binary
    $duplicate=Join-Path $local 'StateMotion.aex'
    [IO.File]::Copy($binary,$duplicate)
    Assert-Fails { Assert-NoDuplicateNative @($root) $binary } 'Duplicate/unmanaged'
    if ((Get-ExactHash $duplicate) -ne $owner.nativeSha256) {throw 'Unmanaged duplicate changed'}
    [IO.File]::Delete($duplicate)
    $before=Get-ExactHash $receipt
    $v2=Fixture '0.2.0' $PublisherThumbprint
    Assert-Fails { Install-Native $managed $binary $receipt $v2 $owner } 'previous native state was restored'
    if ((Get-ExactHash $receipt) -ne $before -or (Get-ExactHash $binary) -ne $owner.nativeSha256) {throw 'Rollback mismatch'}
    $v2=Fixture '0.2.0' $null
    # Force a late failure after both files have been replaced.
    & {
        $readOwner=${function:Get-OwnedReceipt}
        function Get-OwnedReceipt($path,$file) {
            $current=& $readOwner $path $file
            if ($current.version -eq '0.2.0') {throw 'test receipt rejection'}
            return $current
        }
        Assert-Fails { Install-Native $managed $binary $receipt $v2 $owner } 'previous native state was restored: test receipt rejection'
    }
    if ((Get-ExactHash $receipt) -ne $before -or (Get-ExactHash $binary) -ne $owner.nativeSha256) {throw 'Late rollback mismatch'}
    Install-Native $managed $binary $receipt $v2 $owner
    $owner=Get-OwnedReceipt $receipt $binary
    Assert-Fails { Install-Native $managed $binary $receipt $v1 $owner } 'Downgrade refused'
    [IO.File]::Delete($binary)
    $null=Assert-RepairReceipt $receipt $binary $v2 'native'
    Repair-ManagedBinary $managed $binary $receipt $v2 'native'
    Uninstall-Native $managed $binary $receipt $owner
    if ([IO.File]::ReadAllText($settings) -ne 'untouched') {throw 'Settings changed'}
    Write-Output 'PASS isolated install, forced rollback, upgrade, downgrade refusal, repair, uninstall and preservation'
} finally {if (Test-Path -LiteralPath $dir) {[IO.Directory]::Delete($dir,$true)}}
