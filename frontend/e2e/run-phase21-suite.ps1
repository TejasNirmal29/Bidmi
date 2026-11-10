[CmdletBinding()]
param([ValidateRange(1, 3)][int]$Repeat = 2)

$ErrorActionPreference = 'Stop'
if ($PSVersionTable.PSVersion.Major -lt 7) { throw 'Run this suite with PowerShell 7 (pwsh).' }
$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$frontend = Join-Path $root 'frontend'
$fixture = Join-Path $root '.phase14-local\phase14-test-accounts.json'
$billingStateDirectory = Join-Path $root '.phase14-local\playwright-billing'
$statePath = Join-Path $root '.phase14-local\local-services.json'
$pwsh = Join-Path $PSHOME 'pwsh.exe'
$results = [System.Collections.Generic.List[object]]::new()

function Stop-Phase21Runtime {
  if (Test-Path $statePath) {
    & $pwsh -NoProfile -File (Join-Path $root 'scripts\stop-local.ps1')
    if ($LASTEXITCODE -ne 0) { throw 'Guarded stop-local verification failed; no unverified process will be stopped.' }
  }
}

if (-not (Test-Path $fixture)) { throw 'Guarded synthetic Phase 14 account fixture is missing.' }
Stop-Phase21Runtime

try {
  for ($run = 1; $run -le $Repeat; $run++) {
    $specs = @(
      @{ name = 'authenticated-local'; path = 'e2e/phase14-authenticated-local.spec.js'; fixtureIndex = $null },
      @{ name = 'procurement-tenant-0'; path = 'e2e/procurement-workflow.spec.js'; fixtureIndex = 0 },
      @{ name = 'procurement-tenant-1'; path = 'e2e/procurement-workflow.spec.js'; fixtureIndex = 1 },
      @{ name = 'procurement-tenant-2'; path = 'e2e/procurement-workflow.spec.js'; fixtureIndex = 2 },
      @{ name = 'pricing-responsive'; path = 'e2e/phase9-pricing-responsive.spec.js'; fixtureIndex = $null },
      @{ name = 'public-plan-selection'; path = 'e2e/public-plan-selection.spec.js'; fixtureIndex = $null },
      @{ name = 'vendor-portal'; path = 'e2e/vendor-portal.spec.js'; fixtureIndex = $null },
      @{ name = 'billing-management'; path = 'e2e/billing-management.spec.js'; fixtureIndex = $null }
    )
    foreach ($spec in $specs) {
      Write-Host "Run $run/$Repeat — starting isolated runtime for $($spec.name)"
      & $pwsh -NoProfile -File (Join-Path $root 'scripts\start-local.ps1')
      if ($LASTEXITCODE -ne 0) { throw 'Guarded start-local failed.' }
      if (-not (Test-Path $statePath)) { throw 'Guarded runtime record was not created.' }
      $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
      if ($state.database -ne 'bidmi_phase14_local' -or $state.role -ne 'bidmi_phase14' -or $state.instanceId -notlike 'phase14-*') {
        throw 'Runtime did not match the guarded synthetic Phase 14 database identity.'
      }

      $env:PLAYWRIGHT_NO_WEB_SERVER = '1'
      $env:PLAYWRIGHT_BASE_URL = "http://127.0.0.1:$($state.webPort)"
      $env:BIDMI_E2E_BACKEND_URL = "http://127.0.0.1:$($state.apiPort)"
      $env:PHASE14_API_BASE = "$($env:BIDMI_E2E_BACKEND_URL)/api/v1"
      $env:PHASE14_FIXTURE_FILE = $fixture
      if ($null -ne $spec.fixtureIndex) { $env:PHASE19_FIXTURE_INDEX = [string]$spec.fixtureIndex }
      else { Remove-Item Env:PHASE19_FIXTURE_INDEX -ErrorAction SilentlyContinue }
      if ($spec.name -eq 'billing-management') {
        $env:PHASE21_BILLING_STATE_DIRECTORY = $billingStateDirectory
        Push-Location $frontend
        try {
          & node e2e/create-billing-storage-states.mjs
          if ($LASTEXITCODE -ne 0) { throw 'Could not create guarded synthetic billing browser states.' }
        } finally { Pop-Location }
        $env:PLAYWRIGHT_BILLING_BUYER_STATE = Join-Path $billingStateDirectory 'buyer-admin.json'
        $env:PLAYWRIGHT_BILLING_BUYER_STAFF_STATE = Join-Path $billingStateDirectory 'buyer-staff.json'
        $env:PLAYWRIGHT_BILLING_PLATFORM_STATE = Join-Path $billingStateDirectory 'platform-admin.json'
        $fixtureData = Get-Content -LiteralPath $fixture -Raw | ConvertFrom-Json
        $env:PLAYWRIGHT_BILLING_FOREIGN_OPERATION_ID = [string]$fixtureData.foreignCheckoutOperationId
      }

      $testCode = 1
      Push-Location $frontend
      try {
        Write-Host "Run $run/$Repeat — Playwright $($spec.name)"
        & npm.cmd run test:e2e -- $spec.path --reporter=list
        $testCode = $LASTEXITCODE
      } finally {
        Pop-Location
        if ($spec.name -eq 'billing-management') {
          foreach ($stateFile in @('buyer-admin.json','buyer-staff.json','platform-admin.json')) {
            Remove-Item -LiteralPath (Join-Path $billingStateDirectory $stateFile) -ErrorAction SilentlyContinue
          }
        }
        foreach ($name in @('PLAYWRIGHT_NO_WEB_SERVER','PLAYWRIGHT_BASE_URL','BIDMI_E2E_BACKEND_URL','PHASE14_API_BASE','PHASE14_FIXTURE_FILE','PHASE19_FIXTURE_INDEX','PHASE21_BILLING_STATE_DIRECTORY','PLAYWRIGHT_BILLING_BUYER_STATE','PLAYWRIGHT_BILLING_BUYER_STAFF_STATE','PLAYWRIGHT_BILLING_PLATFORM_STATE','PLAYWRIGHT_BILLING_FOREIGN_OPERATION_ID')) {
          Remove-Item "Env:$name" -ErrorAction SilentlyContinue
        }
        Stop-Phase21Runtime
      }
      $results.Add([pscustomobject]@{ run = $run; group = $spec.name; exitCode = $testCode })
    }
  }
} finally {
  foreach ($name in @('PLAYWRIGHT_NO_WEB_SERVER','PLAYWRIGHT_BASE_URL','BIDMI_E2E_BACKEND_URL','PHASE14_API_BASE','PHASE14_FIXTURE_FILE','PHASE19_FIXTURE_INDEX','PHASE21_BILLING_STATE_DIRECTORY','PLAYWRIGHT_BILLING_BUYER_STATE','PLAYWRIGHT_BILLING_BUYER_STAFF_STATE','PLAYWRIGHT_BILLING_PLATFORM_STATE','PLAYWRIGHT_BILLING_FOREIGN_OPERATION_ID')) {
    Remove-Item "Env:$name" -ErrorAction SilentlyContinue
  }
  Stop-Phase21Runtime
}

$results | Format-Table -AutoSize
$failed = @($results | Where-Object exitCode -ne 0).Count
Write-Output "Suite groups: $($results.Count - $failed) passed, $failed failed. See individual Playwright summaries above for test/skip totals."
if ($failed) { exit 1 }
