[CmdletBinding()]
param(
  [ValidatePattern('^bidmi_phase14_local$|^bidmi_phase5_ui_[a-f0-9]{8}$')]
  [string]$DatabaseName = 'bidmi_phase14_local',
  [switch]$EnableSyntheticBasicTrial,
  [switch]$SyntheticProviderLinkWorkflow,
  [switch]$RazorpayTestReadOnly,
  [switch]$RazorpayTestReadOnlyFromDevelopmentEnv,
  [switch]$EnableLocalEmail
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$backend = Join-Path $root 'backend'
$frontend = Join-Path $root 'frontend'

function Read-LocalMailEnvironment([string]$Path) {
  if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) {
    Stop-Here 'Local email was enabled, but backend/.env.development is missing.'
  }
  $wanted = @('SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_USER','SMTP_PASS','MAIL_FROM_NAME','MAIL_FROM_ADDRESS')
  $values = @{}
  foreach ($line in [System.IO.File]::ReadAllLines($Path)) {
    if ($line -notmatch '^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$') { continue }
    $key = $matches[1]
    if ($key -notin $wanted) { continue }
    $value = $matches[2].Trim()
    if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
      $value = $value.Substring(1, $value.Length - 2)
    } else {
      $commentIndex = $value.IndexOf(' #')
      if ($commentIndex -ge 0) { $value = $value.Substring(0, $commentIndex).TrimEnd() }
    }
    $values[$key] = $value
  }
  foreach ($key in @('SMTP_HOST','SMTP_PORT','SMTP_SECURE','SMTP_USER','SMTP_PASS')) {
    if (-not $values.ContainsKey($key) -or [string]::IsNullOrWhiteSpace([string]$values[$key])) {
      Stop-Here "Local email requires a nonempty $key in backend/.env.development."
    }
  }
  $port = 0
  if (-not [int]::TryParse([string]$values['SMTP_PORT'], [ref]$port) -or $port -lt 1 -or $port -gt 65535) {
    Stop-Here 'Local email requires a valid SMTP_PORT in backend/.env.development.'
  }
  if ([string]$values['SMTP_SECURE'] -notin @('true','false')) {
    Stop-Here 'Local email requires SMTP_SECURE to be true or false in backend/.env.development.'
  }
  if (-not $values.ContainsKey('MAIL_FROM_ADDRESS') -or [string]::IsNullOrWhiteSpace([string]$values['MAIL_FROM_ADDRESS'])) {
    $values['MAIL_FROM_ADDRESS'] = [string]$values['SMTP_USER']
  }
  return $values
}
$runtime = Join-Path $root '.phase14-local'
$statePath = Join-Path $runtime 'local-services.json'
$db = $DatabaseName
if ($SyntheticProviderLinkWorkflow -and $db -notmatch '^bidmi_phase5_ui_[a-f0-9]{8}$') { Stop-Here 'Synthetic provider-link configuration is allowed only on a uniquely named Phase 5 UI database.' }
$role = 'bidmi_phase14'
$pgPort = 55435
$apiPort = 5000
$preferredWebPort = 5174
function Stop-Here([string]$Message) { throw "[BID MI local] $Message" }
function Listeners([int]$Port) { @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) }
function Port-Is-Free([int]$Port) {
  $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
  try { $probe.Start(); return $true } catch { return $false } finally { $probe.Stop() }
}
function Test-LocalHttp([string]$Uri) {
  $request = [System.Net.HttpWebRequest]::Create($Uri)
  $request.Proxy = $null
  $request.Timeout = 2000
  $request.ReadWriteTimeout = 2000
  try {
    $response = $request.GetResponse()
    try { return ([int]$response.StatusCode -ge 200 -and [int]$response.StatusCode -lt 300) }
    finally { $response.Close() }
  } catch [System.Net.WebException] {
    if ($_.Exception.Response) { $_.Exception.Response.Close() }
    return $false
  }
}
function Start-LocalChild([hashtable]$Parameters, [hashtable]$ChildEnvironment) {
  $startProcess = Get-Command Start-Process
  if ($startProcess.Parameters.ContainsKey('Environment')) {
    $Parameters.Environment = $ChildEnvironment
    return Start-Process @Parameters
  }

  # Windows PowerShell 5.1 does not have Start-Process -Environment. Apply
  # the guarded child environment only while creating the child, then restore
  # the parent environment even if process creation fails.
  $previous = @{}
  foreach ($name in $ChildEnvironment.Keys) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
  }
  try {
    foreach ($name in $ChildEnvironment.Keys) {
      [Environment]::SetEnvironmentVariable($name, $ChildEnvironment[$name], 'Process')
    }
    return Start-Process @Parameters
  } finally {
    foreach ($name in $ChildEnvironment.Keys) {
      [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process')
    }
  }
}

if (-not (Get-Command node.exe -ErrorAction SilentlyContinue)) { Stop-Here 'Node.js is unavailable.' }
if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { Stop-Here 'npm is unavailable.' }
if (-not (Test-Path (Join-Path $backend 'node_modules\tsx\dist\loader.mjs'))) { Stop-Here 'Backend dependencies are missing; run npm ci in backend/.' }
if (-not (Test-Path (Join-Path $frontend 'node_modules\vite\bin\vite.js'))) { Stop-Here 'Frontend dependencies are missing; run npm ci in frontend/.' }
if (Test-Path (Join-Path $backend '.env.phase14-local')) { Stop-Here 'backend/.env.phase14-local exists; local startup will not load an unreviewed env file.' }
if (($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) -and $SyntheticProviderLinkWorkflow) { Stop-Here 'Choose either the synthetic provider fixture mode or the real Test Mode read-only mode, never both.' }
if (($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) -and $db -ne 'bidmi_phase5_ui_9fc8c8ad') { Stop-Here 'Razorpay read-only mode is bound to the currently verified disposable database bidmi_phase5_ui_9fc8c8ad; specify it explicitly. Other disposable databases require a separate reviewed runtime binding.' }

$providerCredential = $null
$providerAccountId = ''
if ($RazorpayTestReadOnly) {
  # Credentials are entered by the operator in Windows Credential Manager UI.
  # Generic Credential target: BidMI/Razorpay/TestModeApi; username=Test Key ID,
  # password=Test Key Secret. No credential values are accepted on the command line.
  if (-not ('BidmiCredentialManager.Native' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
namespace BidmiCredentialManager {
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct CREDENTIAL {
    public UInt32 Flags; public UInt32 Type; public IntPtr TargetName; public IntPtr Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten; public UInt32 CredentialBlobSize;
    public IntPtr CredentialBlob; public UInt32 Persist; public UInt32 AttributeCount;
    public IntPtr Attributes; public IntPtr TargetAlias; public IntPtr UserName;
  }
  public static class Native {
    [DllImport("Advapi32.dll", EntryPoint="CredReadW", CharSet=CharSet.Unicode, SetLastError=true)]
    public static extern bool CredRead(string target, UInt32 type, UInt32 flags, out IntPtr credential);
    [DllImport("Advapi32.dll", SetLastError=true)] public static extern void CredFree(IntPtr buffer);
  }
}
'@
  }
  $credentialPointer = [IntPtr]::Zero
  if (-not [BidmiCredentialManager.Native]::CredRead('BidMI/Razorpay/TestModeApi', 1, 0, [ref]$credentialPointer)) {
    Stop-Here 'Windows Credential Manager entry BidMI/Razorpay/TestModeApi is missing. Add a Generic Credential with the Test Key ID as username and Test Key Secret as password.'
  }
  try {
    $stored = [Runtime.InteropServices.Marshal]::PtrToStructure($credentialPointer, [type][BidmiCredentialManager.CREDENTIAL])
    $keyId = [Runtime.InteropServices.Marshal]::PtrToStringUni($stored.UserName)
    if ($stored.Type -ne 1 -or $stored.TargetName -eq [IntPtr]::Zero -or
        [Runtime.InteropServices.Marshal]::PtrToStringUni($stored.TargetName) -ne 'BidMI/Razorpay/TestModeApi' -or
        $stored.CredentialBlobSize -lt 2 -or ($stored.CredentialBlobSize % 2) -ne 0) {
      Stop-Here 'The Windows Credential Manager entry is malformed.'
    }
    $keySecret = [Runtime.InteropServices.Marshal]::PtrToStringUni($stored.CredentialBlob)
    if ($keyId -notmatch '^rzp_test_[A-Za-z0-9]+$' -or $keyId -match '^rzp_live_' -or [string]::IsNullOrWhiteSpace($keySecret)) {
      Stop-Here 'Credential Manager must contain a Razorpay Test Mode Key ID and nonempty secret; Live Mode keys are rejected.'
    }
    $providerCredential = @{ KeyId = $keyId; KeySecret = $keySecret }
  } finally { [BidmiCredentialManager.Native]::CredFree($credentialPointer) }
  $providerAccountId = (Read-Host 'Razorpay Test Mode Account ID (not a secret)').Trim()
  if ($providerAccountId -notmatch '^acc_[A-Za-z0-9]+$') { Stop-Here 'A syntactically valid Razorpay account ID is required for isolated Test Mode.' }
}
if ($RazorpayTestReadOnlyFromDevelopmentEnv) {
  $developmentEnvPath = Join-Path $backend '.env.development'
  if (-not (Test-Path -LiteralPath $developmentEnvPath -PathType Leaf)) { Stop-Here 'backend/.env.development is missing.' }
  $developmentValues = @{}
  foreach ($line in [System.IO.File]::ReadAllLines($developmentEnvPath)) {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$') {
      $name = $matches[1]; $value = $matches[2].Trim()
      if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) { $value = $value.Substring(1, $value.Length - 2) }
      $developmentValues[$name] = $value
    }
  }
  $keyId = [string]$developmentValues['RAZORPAY_KEY_ID']
  $keySecret = [string]$developmentValues['RAZORPAY_KEY_SECRET']
  $providerAccountId = ([string]$developmentValues['RAZORPAY_ACCOUNT_ID']).Trim()
  if ($keyId -notmatch '^rzp_test_[A-Za-z0-9]+$' -or [string]::IsNullOrWhiteSpace($keySecret)) { Stop-Here 'backend/.env.development must contain a Test Mode Key ID and a nonempty Key Secret.' }
  if ($developmentValues['BILLING_PROVIDER_MODE'] -and $developmentValues['BILLING_PROVIDER_MODE'] -notin @('disabled','razorpay_test')) { Stop-Here 'The development environment requests a non-Test billing provider mode.' }
  if ($developmentValues['BILLING_LIVE_MODE_AUTHORIZED'] -eq 'true') { Stop-Here 'Live Mode authorization is forbidden in isolated read-only verification.' }
  if ($providerAccountId -notmatch '^acc_[A-Za-z0-9]+$') { Stop-Here 'A valid Test Mode Account ID must be configured in backend/.env.development.' }
  $providerCredential = @{ KeyId = $keyId; KeySecret = $keySecret }
}

$pgHome = 'C:\Program Files\PostgreSQL'
$pgVersion = Get-ChildItem $pgHome -Directory -ErrorAction SilentlyContinue | Where-Object Name -Match '^\d+$' | Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1
if (-not $pgVersion) { Stop-Here 'PostgreSQL server binaries are missing from C:\Program Files\PostgreSQL.' }
$pgBin = Join-Path $pgVersion.FullName 'bin'
$initdb = Join-Path $pgBin 'initdb.exe'
$pgCtl = Join-Path $pgBin 'pg_ctl.exe'
$psql = Join-Path $pgBin 'psql.exe'
$createdb = Join-Path $pgBin 'createdb.exe'
$node = (Get-Command node.exe).Source
$commercialPolicyPath = Join-Path $root 'docs\billing\BIDMI_RAZORPAY_TEST_MODE_POLICY.json'
if (-not (Test-Path -LiteralPath $commercialPolicyPath)) { Stop-Here 'The owner-approved isolated Test Mode commercial policy file is missing.' }
$commercialPolicyJson = Get-Content -LiteralPath $commercialPolicyPath -Raw
if ($EnableSyntheticBasicTrial) {
  $localTrialPolicy = ConvertFrom-Json -InputObject $commercialPolicyJson -AsHashtable
  $localTrialPolicy.trial = @{
    approved = $true; decisionRef = 'SYNTHETIC-TRIAL-APPROVAL'; policyVersion = 'basic-free-trial-test-v1'
    enabled = $true; durationDays = 30; perOrganizationLimit = 1; paymentMethodRequired = $false; postExpiryBehavior = 'SUSPEND'
  }
  $localTrialPolicy.entitlementActivation = @{ approved = $true; decisionRef = 'SYNTHETIC-ENTITLEMENT-APPROVAL'; enabled = $true }
  $localTrialPolicy.trialCatalog = @{
    approved = $true; decisionRef = 'SYNTHETIC-CATALOG-APPROVAL'; enabled = $true
    code = 'SYNTHETIC_BASIC_FREE_TRIAL'; version = 1; planCode = 'BASIC'
    decoupledFromPaidPricing = $true; decouplingDecisionRef = 'SYNTHETIC-DECOUPLING-APPROVAL'
  }
  $commercialPolicyJson = ConvertTo-Json -InputObject $localTrialPolicy -Depth 30 -Compress
}
$oldPolicy = [Environment]::GetEnvironmentVariable('BILLING_COMMERCIAL_POLICY_JSON')
$policyValidationPath = Join-Path $backend ".phase14-policy-validation-$([guid]::NewGuid().ToString('N')).mts"
try {
  $env:BILLING_COMMERCIAL_POLICY_JSON = $commercialPolicyJson
  Push-Location $backend
  try {
    $policyValidation = @'
import { readCommercialPolicy } from "./src/modules/billing/domain/commercial-policy-runtime.mts";
const policy = readCommercialPolicy(process.env);
const approved = policy.prices.filter((price) => price.approved && price.approvalRef);
const variants = new Set(approved.map((price) => `${price.planCode}:${price.interval}`));
const expected = new Map([
  ["BASIC:MONTH", [1180000, "plan_Tvc4oiPXLmRGAv"]], ["BASIC:YEAR", [14160000, "plan_Tvc75n4yVR7qjF"]],
  ["BUSINESS:MONTH", [2360000, "plan_Tvc97TN170jln4"]], ["BUSINESS:YEAR", [28320000, "plan_TvcBEI2cTJOFAs"]],
  ["ENTERPRISE:MONTH", [3540000, "plan_TvcE02k1frJswL"]], ["ENTERPRISE:YEAR", [42480000, "plan_TvcGQZNV9Ss9Nc"]],
]);
if (approved.length !== 6 || variants.size !== 6 || policy.checkoutEnabled !== false ||
  policy.subscriptionTerm.approved !== true ||
  policy.subscriptionTerm.decisionRef !== "docs/billing/BIDMI_SUBSCRIPTION_CYCLE_OWNER_APPROVAL_2026-11-08.md" ||
  policy.subscriptionTerm.cycleCounts.MONTH !== 12 || policy.subscriptionTerm.cycleCounts.YEAR !== 1 ||
  policy.tax.approved !== false || policy.invoice.approved !== false ||
  policy.enterpriseSelfService.enabled !== false || approved.some((price) => {
    const entry = expected.get(`${price.planCode}:${price.interval}`);
    return !entry || price.currency !== "INR" || price.amountMinor !== entry[0] || price.razorpayPlanId !== entry[1];
  })) process.exit(2);
console.log(JSON.stringify({ approvedPrices: approved.length, checkoutEnabled: policy.checkoutEnabled,
  cycleCounts: policy.subscriptionTerm.cycleCounts, cycleDecisionRef: policy.subscriptionTerm.decisionRef,
  financePending: !policy.tax.approved && !policy.invoice.approved, enterpriseSelfService: policy.enterpriseSelfService.enabled }));
'@
    [System.IO.File]::WriteAllText($policyValidationPath, $policyValidation, [System.Text.UTF8Encoding]::new($false))
    & $node --import=tsx $policyValidationPath
    if ($LASTEXITCODE -ne 0) { Stop-Here 'The approved six-price policy did not pass runtime validation or a required gate is open.' }
  } finally { Pop-Location }
} finally {
  Remove-Item -LiteralPath $policyValidationPath -Force -ErrorAction SilentlyContinue
  if ($null -eq $oldPolicy) { Remove-Item Env:BILLING_COMMERCIAL_POLICY_JSON -ErrorAction SilentlyContinue } else { $env:BILLING_COMMERCIAL_POLICY_JSON = $oldPolicy }
}

if ((Listeners $pgPort).Count -eq 0 -and -not (Port-Is-Free $pgPort)) {
  Write-Output "PostgreSQL target port $pgPort is occupied but listener metadata is unavailable; continuing only if its identity matches the marked disposable cluster."
}

New-Item -ItemType Directory -Force -Path $runtime | Out-Null
$clusters = @(Get-ChildItem $runtime -Directory -Filter 'persistent-*' | Where-Object { Test-Path (Join-Path $_.FullName 'BIDMI_PHASE14_DISPOSABLE.marker') })
if ($clusters.Count -gt 1) { Stop-Here 'Multiple marked Phase 14 clusters exist. No database was selected or changed.' }
$freshCluster = $false
if ($clusters.Count -eq 0) {
  $id = [guid]::NewGuid().ToString('N')
  $clusterRoot = Join-Path $runtime "persistent-$id"
  New-Item -ItemType Directory -Path $clusterRoot | Out-Null
  $instanceId = "phase14-$id"
  Set-Content -LiteralPath (Join-Path $clusterRoot 'BIDMI_PHASE14_DISPOSABLE.marker') -Value "instanceId=$instanceId`ndatabase=$db`nrole=$role`nport=$pgPort"
  $dataDir = Join-Path $clusterRoot 'data'
  & $initdb -D $dataDir -U $role --encoding=UTF8 --no-locale --auth-local=trust --auth-host=trust
  if ($LASTEXITCODE -ne 0) { Stop-Here "Fresh cluster init failed; preserve the marked data at $clusterRoot." }
  Add-Content -LiteralPath (Join-Path $dataDir 'postgresql.conf') -Value "`nlisten_addresses = '127.0.0.1'`nport = $pgPort`nbidmi.test_instance = '$instanceId'`n"
  $freshCluster = $true
} else {
  $clusterRoot = $clusters[0].FullName
  $dataDir = Join-Path $clusterRoot 'data'
  if (-not (Test-Path (Join-Path $dataDir 'PG_VERSION'))) { Stop-Here 'Marked PostgreSQL cluster is incomplete; it will not be overwritten.' }
  $marker = Get-Content -LiteralPath (Join-Path $clusterRoot 'BIDMI_PHASE14_DISPOSABLE.marker') -Raw
  $instanceId = [regex]::Match($marker, '(?m)^instanceId=(phase14-[a-f0-9-]+)$').Groups[1].Value
  if (-not $instanceId) { $runId = [regex]::Match($marker, '(?m)^runId=([a-f0-9]+)$').Groups[1].Value; if (-not $runId) { Stop-Here 'Disposable marker is malformed.' }; $instanceId = "phase14-$runId" }
}
if ((Listeners $preferredWebPort).Count -eq 0 -and (Port-Is-Free $preferredWebPort)) {
  $webPort = $preferredWebPort
} else {
  $webPort = 0
  foreach ($candidate in @(5173, 5175) + (5180..5199) + (5200..5210)) {
    if ((Listeners $candidate).Count -eq 0 -and (Port-Is-Free $candidate)) { $webPort = $candidate; break }
  }
  if ($webPort -eq 0) { Stop-Here 'No bindable frontend port was found in the approved local range; no process was stopped.' }
}
if ((Listeners $apiPort).Count -gt 0 -or -not (Port-Is-Free $apiPort)) {
  $listener = (Listeners $apiPort | Select-Object -First 1)
  if ($listener) {
    $owner = Get-Process -Id $listener.OwningProcess -ErrorAction SilentlyContinue
    $ownerName = if ($owner) { $owner.ProcessName } else { 'process details unavailable' }
    Write-Output "Port 5000 is occupied by PID $($listener.OwningProcess) ($ownerName); leaving it untouched."
  }
  $apiPort = 51000
  while ($apiPort -lt 59000 -and -not (Port-Is-Free $apiPort)) { $apiPort++ }
  if ($apiPort -ge 59000) { Stop-Here 'No free isolated API port was found between 51000 and 58999.' }
}

$postgresAlreadyListening = (Listeners $pgPort).Count -gt 0
$identitySql = "SELECT regexp_replace(inet_server_addr()::text, '/(32|128)$', '') || '|' || current_user || '|' || inet_server_port()::text || '|' || (SELECT system_identifier::text FROM pg_control_system()) || '|' || current_setting('bidmi.test_instance',true)"
if (-not $postgresAlreadyListening) {
  $log = Join-Path $runtime 'logs\postgres.log'
  & $pgCtl -D $dataDir -l $log -o "-p $pgPort" -w -t 30 start
  if ($LASTEXITCODE -ne 0) {
    $existingIdentity = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d postgres -v ON_ERROR_STOP=1 -At -c $identitySql) -join ''
    $existingIdentityParts = $existingIdentity.Trim().Split('|')
    if ($LASTEXITCODE -ne 0 -or $existingIdentityParts.Count -ne 5 -or $existingIdentityParts[0] -ne '127.0.0.1' -or $existingIdentityParts[1] -ne $role -or [int]$existingIdentityParts[2] -ne $pgPort -or $existingIdentityParts[4] -ne $instanceId) {
      Stop-Here "PostgreSQL could not be started or verified; inspect $log."
    }
    Write-Output 'PostgreSQL was already reachable; its disposable cluster identity was verified.'
  }
}
$identity = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d postgres -v ON_ERROR_STOP=1 -At -c $identitySql) -join ''
if ($LASTEXITCODE -ne 0) { Stop-Here 'PostgreSQL identity could not be checked; no migrations were run.' }
$identityParts = $identity.Trim().Split('|')
if ($identityParts.Count -ne 5 -or $identityParts[0] -ne '127.0.0.1' -or $identityParts[1] -ne $role -or [int]$identityParts[2] -ne $pgPort -or $identityParts[4] -ne $instanceId) { Stop-Here 'Database identity mismatch; no migrations were run.' }
$systemId = $identityParts[3]

$exists = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d postgres -v ON_ERROR_STOP=1 -At -c "SELECT 1 FROM pg_database WHERE datname='$db'") -join ''
if ($LASTEXITCODE -ne 0) { Stop-Here 'Could not safely inspect the database catalog.' }
$freshDatabase = -not $exists
if ($freshDatabase) { & $createdb -h 127.0.0.1 -p $pgPort -U $role $db; if ($LASTEXITCODE -ne 0) { Stop-Here 'Could not create the new isolated Phase 14 database.' } }
$targetIdentity = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d $db -v ON_ERROR_STOP=1 -At -c "SELECT current_database() || '|' || current_user || '|' || regexp_replace(inet_server_addr()::text, '/(32|128)$', '') || '|' || inet_server_port()::text || '|' || current_setting('bidmi.test_instance',true)") -join ''
if ($LASTEXITCODE -ne 0 -or $targetIdentity.Trim() -ne "$db|$role|127.0.0.1|$pgPort|$instanceId") { Stop-Here 'Target database identity mismatch; refusing Prisma.' }

$prismaCli = Join-Path $backend 'node_modules\prisma\build\index.js'
$oldEnv = @{}
foreach ($name in @('NODE_ENV','DATABASE_URL')) { $oldEnv[$name] = [Environment]::GetEnvironmentVariable($name) }
try {
  $env:NODE_ENV = 'test'
  $env:DATABASE_URL = "postgresql://${role}@127.0.0.1:${pgPort}/${db}"
  Push-Location $backend
  try {
    if ($freshCluster -or $freshDatabase) { & $node $prismaCli migrate deploy; if ($LASTEXITCODE -ne 0) { Stop-Here 'Fresh isolated database migration failed.' } }
    else { & $node $prismaCli migrate status; if ($LASTEXITCODE -ne 0) { Stop-Here 'Migrations are pending on the existing Phase 14 database; startup will not migrate an existing database.' } }
  } finally { Pop-Location }
} finally {
  if ($null -eq $oldEnv.NODE_ENV) { Remove-Item Env:NODE_ENV -ErrorAction SilentlyContinue } else { $env:NODE_ENV = $oldEnv.NODE_ENV }
  if ($null -eq $oldEnv.DATABASE_URL) { Remove-Item Env:DATABASE_URL -ErrorAction SilentlyContinue } else { $env:DATABASE_URL = $oldEnv.DATABASE_URL }
}

$baseEnv = @{}
foreach ($item in Get-ChildItem Env:) { $baseEnv[$item.Name] = $null }
foreach ($key in @('PATH','Path','SystemRoot','WINDIR','ComSpec','TEMP','TMP','APPDATA','LOCALAPPDATA','USERPROFILE')) {
  $value = [Environment]::GetEnvironmentVariable($key); if ($value) { $baseEnv[$key] = $value }
}
$runId = [guid]::NewGuid().ToString('N')
$webOrigin = "http://127.0.0.1:$webPort"
$apiApplicationName = "bidmi-phase14-api-$runId"
$providerMode = 'disabled'
$providerKeyId = ''
$providerKeySecret = ''
$billingControlEnvironment = ''
$externalVerificationAuthorized = 'false'
$externalVerificationApprovalRef = ''
$networkGuard = ''
if ($SyntheticProviderLinkWorkflow) {
  $providerMode = 'razorpay_test'
  $providerKeyId = "rzp_test_phase5_$($runId.Substring(0, 12))"
  $secretBytes = New-Object byte[] 48
  $secretRng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $secretRng.GetBytes($secretBytes) } finally { $secretRng.Dispose() }
  $providerKeySecret = [Convert]::ToBase64String($secretBytes)
  $providerAccountId = 'acc_phase5_local_synthetic'
  $billingControlEnvironment = 'phase5-local'
  $externalVerificationAuthorized = 'true'
  $externalVerificationApprovalRef = 'docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md'
  $networkGuard = "--require=$(Join-Path $backend 'test\block-external-network.cjs')"
}
if ($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) {
  $providerMode = 'razorpay_test'
  $providerKeyId = $providerCredential.KeyId
  $providerKeySecret = $providerCredential.KeySecret
  $billingControlEnvironment = 'phase14-local'
  # Only the six read-only GET /v1/plans/{approved-id} requests are permitted.
  $networkGuard = "--require=$(Join-Path $backend 'scripts\razorpay-plan-readonly-network-guard.cjs')"
}
$jwtBytes = New-Object byte[] 48
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($jwtBytes) } finally { $rng.Dispose() }
$jwt = [Convert]::ToBase64String($jwtBytes)
$localMailEnvironment = @{}
if ($EnableLocalEmail) {
  $localMailEnvironment = Read-LocalMailEnvironment (Join-Path $backend '.env.development')
}
$mfaKeyPath = Join-Path $runtime 'mfa-encryption-key'
if (Test-Path -LiteralPath $mfaKeyPath) {
  $mfaEncryptionKey = (Get-Content -LiteralPath $mfaKeyPath -Raw).Trim()
} else {
  $mfaBytes = New-Object byte[] 32
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($mfaBytes) } finally { $rng.Dispose() }
  $mfaEncryptionKey = [BitConverter]::ToString($mfaBytes).Replace('-', '')
  [System.IO.File]::WriteAllText($mfaKeyPath, $mfaEncryptionKey, [System.Text.Encoding]::ASCII)
  $fileAcl = New-Object System.Security.AccessControl.FileSecurity
  $fileAcl.SetAccessRuleProtection($true, $false)
  $currentUser = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $fileAcl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($currentUser, 'FullControl', 'Allow')))
  Set-Acl -LiteralPath $mfaKeyPath -AclObject $fileAcl
}
if ($mfaEncryptionKey -notmatch '^[0-9A-F]{64}$') { Stop-Here 'The local MFA encryption key is malformed; it was not replaced.' }
$backendEnv = @{} + $baseEnv
foreach ($pair in @{
  NODE_ENV='phase14-local'; DATABASE_URL="postgresql://${role}@127.0.0.1:${pgPort}/${db}?application_name=$apiApplicationName"; PGAPPNAME=$apiApplicationName; PORT="$apiPort"; HOST='127.0.0.1'; PHASE14_RUN_ID=$runId
  JWT_SECRET=$jwt; MFA_ENCRYPTION_KEY=$mfaEncryptionKey
  BILLING_COMMERCIAL_POLICY_JSON=$commercialPolicyJson
  BILLING_MODE='disabled'; BILLING_TRIAL_CATALOG_ENABLED=$(if ($EnableSyntheticBasicTrial) { 'true' } else { 'false' })
  BILLING_TRIAL_ENTITLEMENT_BRIDGE_ENABLED=$(if ($EnableSyntheticBasicTrial) { 'true' } else { 'false' })
  CUSTOMER_REGISTRATION_ENABLED=$(if ($EnableSyntheticBasicTrial) { 'true' } else { 'false' })
  EMAIL_OUTBOX_ENABLED=$(if ($EnableSyntheticBasicTrial) { 'true' } else { 'false' })
  CORS_ORIGIN=$webOrigin; FRONTEND_URL=$webOrigin; SMTP_HOST=''; SMTP_PORT=''; SMTP_USER=''; SMTP_PASS=''; SMTP_SECURE='false'
  RAZORPAY_KEY_ID=$providerKeyId; RAZORPAY_KEY_SECRET=$providerKeySecret; RAZORPAY_WEBHOOK_SECRET=''; RAZORPAY_WEBHOOK_SECRET_PREVIOUS=''; BILLING_PROVIDER_MODE=$providerMode
  RAZORPAY_ACCOUNT_ID=$providerAccountId; BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED=$externalVerificationAuthorized
  BILLING_CONTROL_ENVIRONMENT=$billingControlEnvironment
  BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF=$externalVerificationApprovalRef; BILLING_LIVE_MODE_AUTHORIZED='false'; BILLING_LIVE_MODE_APPROVAL_REF=''
  BILLING_RAZORPAY_TEST_CHECKOUT_ENABLED='false'; BILLING_RAZORPAY_TEST_APPROVED='false'; BILLING_RAZORPAY_WEBHOOK_ENABLED='false'; BILLING_ENTITLEMENT_BRIDGE_ENABLED='false'
  BILLING_RAZORPAY_TEST_APPROVAL_REF=''; BILLING_RAZORPAY_TEST_ACTIVATION_APPROVAL_REF=''; NODE_OPTIONS=$networkGuard
  DISABLE_BIDDING_TIMER_CRON='true'; DISABLE_PRICE_REVISION_CRON='true'; DISABLE_CLOSING_REMINDER_CRON='true'; APM_ENABLED='false'; SENTRY_DSN=''
  HTTP_PROXY=''; HTTPS_PROXY=''; ALL_PROXY=''; NO_PROXY='*'
}.GetEnumerator()) { $backendEnv[$pair.Key] = $pair.Value }
if ($EnableLocalEmail) {
  foreach ($key in $localMailEnvironment.Keys) { $backendEnv[$key] = $localMailEnvironment[$key] }
}
if ($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) {
  $backendEnv['BILLING_COMMERCIAL_POLICY_JSON'] = $commercialPolicyJson
}
if ($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) {
  $backendEnv['RAZORPAY_KEY_ID'] = $providerCredential.KeyId
  $backendEnv['RAZORPAY_KEY_SECRET'] = $providerCredential.KeySecret
  $backendEnv['RAZORPAY_ACCOUNT_ID'] = $providerAccountId
  $backendEnv['BILLING_PROVIDER_MODE'] = 'razorpay_test'
  $backendEnv['BILLING_CONTROL_ENVIRONMENT'] = 'phase14-local'
  $backendEnv['BILLING_RAZORPAY_EXTERNAL_VERIFICATION_AUTHORIZED'] = 'true'
  $backendEnv['BILLING_RAZORPAY_EXTERNAL_VERIFICATION_APPROVAL_REF'] = 'docs/billing/BIDMI_RAZORPAY_TEST_MODE_OWNER_AUTHORIZATION.md'
  $backendEnv['BIDMI_RAZORPAY_READONLY_NETWORK_GUARD'] = 'true'
}
$frontendEnv = @{} + $baseEnv
$emptyEnv = Join-Path $runtime 'vite-empty-env'
New-Item -ItemType Directory -Force -Path $emptyEnv | Out-Null
if (@(Get-ChildItem -LiteralPath $emptyEnv -Force).Count -ne 0) { Stop-Here 'The dedicated Vite env directory is not empty; refusing to load unreviewed settings.' }
foreach ($pair in @{ NODE_ENV='development'; VITE_BASE_URL="http://127.0.0.1:$apiPort/api/v1"; BIDMI_LOCAL_API_ORIGIN="http://127.0.0.1:$apiPort"; BIDMI_TEST_VITE_ENV_DIR=$emptyEnv; HTTP_PROXY=''; HTTPS_PROXY=''; ALL_PROXY=''; NO_PROXY='*' }.GetEnumerator()) { $frontendEnv[$pair.Key] = $pair.Value }

$logs = Join-Path $runtime "logs\run-$runId"
New-Item -ItemType Directory -Force -Path $logs | Out-Null
$backendArgs = @('--import=tsx', 'src/index.mts', "--phase14-run-id=$runId")
$backendProcessParameters = @{
  FilePath=$node; ArgumentList=$backendArgs; WorkingDirectory=$backend; WindowStyle='Hidden'; PassThru=$true
  RedirectStandardOutput=(Join-Path $logs 'backend.stdout.log'); RedirectStandardError=(Join-Path $logs 'backend.stderr.log')
}
$backendProc = Start-LocalChild -Parameters $backendProcessParameters -ChildEnvironment $backendEnv
if ($RazorpayTestReadOnly -or $RazorpayTestReadOnlyFromDevelopmentEnv) {
  $providerCredential.KeySecret = ''
  $providerKeySecret = ''
  $backendEnv['RAZORPAY_KEY_SECRET'] = ''
  $keySecret = ''
}
$viteArgs = @('node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', "$webPort", '--strictPort', '--mode', 'phase14-local')
$frontendProcessParameters = @{
  FilePath=$node; ArgumentList=$viteArgs; WorkingDirectory=$frontend; WindowStyle='Hidden'; PassThru=$true
  RedirectStandardOutput=(Join-Path $logs 'frontend.stdout.log'); RedirectStandardError=(Join-Path $logs 'frontend.stderr.log')
}
$viteProc = Start-LocalChild -Parameters $frontendProcessParameters -ChildEnvironment $frontendEnv
Write-Output "Started owned local API PID $($backendProc.Id) on 127.0.0.1:$apiPort and frontend PID $($viteProc.Id) on 127.0.0.1:$webPort."
$ready = $false
for ($i=0; $i -lt 30; $i++) {
  if ($backendProc.HasExited -or $viteProc.HasExited) { break }
  if ((Test-LocalHttp "http://127.0.0.1:$apiPort/api/v1/health") -and (Test-LocalHttp "http://127.0.0.1:$webPort/auth/platform")) { $ready = $true; break }
  Start-Sleep -Seconds 1
}
if (-not $ready -or $backendProc.HasExited -or $viteProc.HasExited) {
  $backendProc.Refresh()
  $viteProc.Refresh()
  Write-Output "Startup process status: API exited=$($backendProc.HasExited) exitCode=$($backendProc.ExitCode); frontend exited=$($viteProc.HasExited) exitCode=$($viteProc.ExitCode)."
  foreach ($logName in @('backend.stdout.log', 'backend.stderr.log', 'frontend.stdout.log', 'frontend.stderr.log')) {
    $logPath = Join-Path $logs $logName
    if (Test-Path -LiteralPath $logPath) {
      Write-Output "--- $logName ---"
      Get-Content -LiteralPath $logPath -Tail 30
    }
  }
  foreach ($item in @(@{ Process=$viteProc; Marker='node_modules/vite/bin/vite.js' }, @{ Process=$backendProc; Marker="phase14-run-id=$runId" })) {
    $recorded = Get-CimInstance Win32_Process -Filter "ProcessId=$($item.Process.Id)" -ErrorAction SilentlyContinue
    if ($recorded -and $recorded.ExecutablePath -eq $node -and $recorded.CommandLine -like "*$($item.Marker)*") { Stop-Process -Id $item.Process.Id }
  }
  Stop-Here "API or frontend did not become ready. Inspect logs at $logs; no unrelated process was stopped."
}

$matchingApiListener = @(Listeners $apiPort | Where-Object { $_.OwningProcess -eq $backendProc.Id })
 $allApiListeners = @(Listeners $apiPort)
if ($allApiListeners.Count -gt 0 -and $matchingApiListener.Count -eq 0) {
  $listenerSummary = @($allApiListeners | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort)/pid$($_.OwningProcess)" }) -join ', '
  $activitySql = "SELECT datname || '|' || usename || '|' || client_addr::text || '|' || application_name FROM pg_stat_activity WHERE datname='$db' ORDER BY backend_start DESC LIMIT 5"
  $activitySummary = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d $db -v ON_ERROR_STOP=1 -At -c $activitySql) -join '; '
  Write-Output "API identity diagnostic: launchedPid=$($backendProc.Id), expectedPort=$apiPort, listeners=[$listenerSummary], databaseSessions=[$activitySummary]"
  if (Test-Path -LiteralPath (Join-Path $logs 'backend.stderr.log')) { Get-Content -LiteralPath (Join-Path $logs 'backend.stderr.log') -Tail 20 }
  Stop-Process -Id $viteProc.Id -ErrorAction SilentlyContinue
  Stop-Process -Id $backendProc.Id -ErrorAction SilentlyContinue
  Stop-Here 'The health response did not come from the API process started by this run; owned API and frontend processes were stopped.'
}
if ($allApiListeners.Count -eq 0) { Write-Output 'Windows listener ownership metadata is unavailable in this execution boundary; requiring the direct no-proxy health response and unique PostgreSQL application_name session below.' }
$apiConnectionSql = "SELECT datname || '|' || usename || '|' || host(client_addr) || '|' || application_name FROM pg_stat_activity WHERE datname='$db' AND usename='$role' AND host(client_addr)='127.0.0.1' AND application_name='$apiApplicationName' LIMIT 1"
$apiConnection = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d $db -v ON_ERROR_STOP=1 -At -c $apiConnectionSql) -join ''
if ($LASTEXITCODE -ne 0 -or $apiConnection.Trim() -ne "$db|$role|127.0.0.1|$apiApplicationName") {
  $activitySql = "SELECT datname || '|' || usename || '|' || COALESCE(client_addr::text,'local') || '|' || application_name || '|' || state FROM pg_stat_activity WHERE datname='$db' ORDER BY backend_start DESC LIMIT 8"
  $activity = (& $psql -X -h 127.0.0.1 -p $pgPort -U $role -d $db -v ON_ERROR_STOP=1 -At -c $activitySql) -join '; '
  Write-Output "API database-session diagnostic: expectedAppName=$apiApplicationName, sessions=[$activity]"
  Stop-Process -Id $viteProc.Id -ErrorAction SilentlyContinue
  Stop-Process -Id $backendProc.Id -ErrorAction SilentlyContinue
  Stop-Here 'API health succeeded but its live PostgreSQL connection did not match the verified disposable database identity; the owned API and frontend processes were stopped.'
}

[ordered]@{
  runId=$runId; instanceId=$instanceId; systemId=$systemId; database=$db; role=$role; postgresPort=$pgPort; apiPort=$apiPort; webPort=$webPort; apiApplicationName=$apiApplicationName
  commercialPolicyLoaded=$true; approvedPriceCount=6; checkoutEnabled=$false; financeTaxApproved=$false; financeInvoiceApproved=$false; subscriptionCycleCountsApproved=$true
  dataDir=$dataDir; clusterRoot=$clusterRoot; nodePath=$node; logsPath=$logs
  backendPid=$backendProc.Id; backendStartedAt=$backendProc.StartTime.ToUniversalTime().ToString('o')
  frontendPid=$viteProc.Id; frontendStartedAt=$viteProc.StartTime.ToUniversalTime().ToString('o')
} | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8
Write-Output 'BID MI local application is ready.'
Write-Output "Frontend: http://127.0.0.1:$webPort"
Write-Output "Backend:  http://127.0.0.1:$apiPort/api/v1/health"
Write-Output "Database: $db at 127.0.0.1:$pgPort (verified isolated)"
Write-Output "API DB connection: $apiConnection (matched to the verified isolated cluster)"
Write-Output 'Commercial policy: six Test Mode price mappings and approved finite cycle counts (MONTH=12, YEAR=1) loaded; Finance policy pending; checkout disabled.'
if ($EnableSyntheticBasicTrial) { Write-Output 'Synthetic Basic trial: enabled for this isolated local run only; paid billing, provider calls, webhooks, and paid entitlements remain disabled.' }
if ($SyntheticProviderLinkWorkflow) { Write-Output 'Provider-link testing: isolated synthetic Test Mode config only; external network blocked; checkout/webhook/entitlements/Live Mode disabled.' }
if ($RazorpayTestReadOnlyFromDevelopmentEnv) { Write-Output 'Provider mode: Test Mode credentials loaded from backend/.env.development; only approved plan GET requests are permitted; checkout/webhook/entitlements/Live Mode disabled.' }
Write-Output 'Synthetic accounts are not created by startup; use backend/test/phase14-create-synthetic-fixtures.mjs with the verified disposable database. Account credentials are kept out of startup output.'
Write-Output 'Stop with: pwsh -File scripts/stop-local.ps1'
