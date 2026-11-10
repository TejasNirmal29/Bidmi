[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$runtime = Join-Path $root '.phase14-local'
$statePath = Join-Path $runtime 'local-services.json'
if (-not (Test-Path $statePath)) { throw '[BID MI local] No Phase 14 service record exists; no process was stopped.' }
$state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
$pgHome = 'C:\Program Files\PostgreSQL'
$pgVersion = Get-ChildItem $pgHome -Directory | Where-Object Name -Match '^\d+$' | Sort-Object { [int]$_.Name } -Descending | Select-Object -First 1
if (-not $pgVersion) { throw '[BID MI local] PostgreSQL binaries are missing; no process was stopped.' }
$pgBin = Join-Path $pgVersion.FullName 'bin'
$psql = Join-Path $pgBin 'psql.exe'
$pgCtl = Join-Path $pgBin 'pg_ctl.exe'
$identitySql = "SELECT regexp_replace(inet_server_addr()::text, '/(32|128)$', '') || '|' || current_user || '|' || inet_server_port()::text || '|' || (SELECT system_identifier::text FROM pg_control_system()) || '|' || current_setting('bidmi.test_instance',true)"
$identity = (& $psql -X -h 127.0.0.1 -p $state.postgresPort -U $state.role -d postgres -v ON_ERROR_STOP=1 -At -c $identitySql) -join ''
$expected = "127.0.0.1|$($state.role)|$($state.postgresPort)|$($state.systemId)|$($state.instanceId)"
if ($LASTEXITCODE -ne 0 -or $identity.Trim() -ne $expected) { throw '[BID MI local] Database identity mismatch; no process was stopped.' }

function Stop-RecordedNode([int]$ProcessId, [string]$CommandMarker, [object]$StartedAt, [string]$Label) {
  $process = Get-CimInstance Win32_Process -Filter "ProcessId=$ProcessId" -ErrorAction SilentlyContinue
  if (-not $process) { return }
  if ($process.ExecutablePath -ne $state.nodePath -or $process.CommandLine -notlike "*$CommandMarker*") { throw "[BID MI local] Recorded $Label process no longer matches its Node command; it was not stopped." }
  $actual = Get-Process -Id $ProcessId -ErrorAction SilentlyContinue
  if (-not $actual) { return }
  $recordedStart = if ($StartedAt -is [datetime]) {
    $StartedAt.ToUniversalTime()
  } elseif ($StartedAt -is [datetimeoffset]) {
    $StartedAt.UtcDateTime
  } else {
    [datetimeoffset]::Parse([string]$StartedAt, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::RoundtripKind).UtcDateTime
  }
  if ([math]::Abs(($actual.StartTime.ToUniversalTime() - $recordedStart).TotalSeconds) -gt 3) { throw "[BID MI local] Recorded $Label PID was reused; it was not stopped." }
  Stop-Process -Id $ProcessId
}

Stop-RecordedNode $state.frontendPid 'node_modules/vite/bin/vite.js' $state.frontendStartedAt 'frontend'
Stop-RecordedNode $state.backendPid "phase14-run-id=$($state.runId)" $state.backendStartedAt 'backend'
& $pgCtl -D $state.dataDir -m fast -w -t 30 stop
if ($LASTEXITCODE -ne 0) { throw '[BID MI local] PostgreSQL did not stop; its cluster data was preserved.' }
Remove-Item -LiteralPath $statePath
Write-Output 'Stopped the recorded Phase 14 frontend, backend, and verified isolated PostgreSQL server. Database files and synthetic fixtures were preserved.'
