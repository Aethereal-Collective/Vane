# Deploy Vane Router + 3 Yield Venue Adapters to Stellar Testnet (Protocol 30)
# Usage: .\scripts\deploy_testnet.ps1
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$wasmDir = Join-Path $repoRoot "contracts\target\wasm32v1-none\release"
$routerWasm = Join-Path $wasmDir "vane_router.wasm"
$adapterWasm = Join-Path $wasmDir "vane_adapter.wasm"

if (-not (Test-Path $routerWasm) -or -not (Test-Path $adapterWasm)) {
  throw "WASM artifacts not found. Run 'stellar contract build' inside contracts/ first."
}

Write-Host "=== 1. Ensuring funded Testnet identity (vane-deployer) ==="
$existingKeys = stellar keys ls 2>$null
if ($existingKeys -notmatch "vane-deployer") {
  stellar keys generate vane-deployer --network testnet --fund
}
$deployer = (stellar keys address vane-deployer).Trim()
Write-Host "Deployer address: $deployer"

# Native XLM SAC on Stellar Testnet (every Friendbot wallet holds 10,000 XLM out of the box)
$assetId = (stellar contract id asset --asset native --network testnet).Trim()
Write-Host "Asset SAC (Native XLM): $assetId"

Write-Host "`n=== 2. Deploying vane-router ==="
$rolesFile = Join-Path $env:TEMP "vane_roles.json"
@{
  owner = $deployer
  curator = $deployer
  allocator = $deployer
  guardian = $deployer
  fee_receiver = $deployer
  protocol_treasury = $deployer
} | ConvertTo-Json -Compress | Set-Content -Path $rolesFile -Encoding ascii

$routerId = (stellar contract deploy `
  --wasm $routerWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --asset $assetId `
  --roles-file-path $rolesFile `
  --performance_fee_bps 1000 `
  --idle_buffer_bps 1000).Trim()
Remove-Item -Path $rolesFile -ErrorAction SilentlyContinue
Write-Host "vane-router deployed: $routerId"

Write-Host "`n=== 3. Deploying 3 Yield Venue Adapters ==="
$blendAdapterId = (stellar contract deploy `
  --wasm $adapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --name "Blend FixedV2 Pool" `
  --protocol_tag blend `
  --risk_tier 1 `
  --apy_bps 720 `
  --utilization_bps 6400 `
  --backstop_bps 1850).Trim()
Write-Host "Blend Adapter: $blendAdapterId"

$defindexAdapterId = (stellar contract deploy `
  --wasm $adapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --name "DeFindex Autocompound Vault" `
  --protocol_tag defindex `
  --risk_tier 1 `
  --apy_bps 580 `
  --utilization_bps 5100 `
  --backstop_bps 2400).Trim()
Write-Host "DeFindex Adapter: $defindexAdapterId"

$spectraAdapterId = (stellar contract deploy `
  --wasm $adapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --name "Spectra Fixed-Rate RWA" `
  --protocol_tag spectra `
  --risk_tier 2 `
  --apy_bps 840 `
  --utilization_bps 4200 `
  --backstop_bps 1500).Trim()
Write-Host "Spectra Adapter: $spectraAdapterId"

Write-Host "`n=== 4. Whitelisting Adapters & Setting Risk Caps ==="
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- add_adapter --adapter $blendAdapterId --risk_tier 1 --max_util_bps 9000
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- add_adapter --adapter $defindexAdapterId --risk_tier 1 --max_util_bps 9000
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- add_adapter --adapter $spectraAdapterId --risk_tier 2 --max_util_bps 8500

stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $blendAdapterId --max_allocation_bps 5000 --max_absolute_cap 500000000000 --status 0
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $defindexAdapterId --max_allocation_bps 4000 --max_absolute_cap 400000000000 --status 0
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $spectraAdapterId --max_allocation_bps 3000 --max_absolute_cap 300000000000 --status 0

Write-Host "`n=== 5. Executing Live Seed Deposit (1000 XLM) + Rebalance ==="
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit --user $deployer --amount 10000000000
stellar contract invoke --id $blendAdapterId --source vane-deployer --network testnet -- fund_yield --funder $deployer --amount 500000000
stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $blendAdapterId --to_adapter $defindexAdapterId --amount 1000000000

Write-Host "`n=== 6. Writing web/.env ==="
$envContent = @"
VITE_VANE_ROUTER_ID=$routerId
VITE_VANE_ASSET_ID=$assetId
VITE_ADAPTER_BLEND_ID=$blendAdapterId
VITE_ADAPTER_DEFINDEX_ID=$defindexAdapterId
VITE_ADAPTER_SPECTRA_ID=$spectraAdapterId
"@
Set-Content -Path (Join-Path $repoRoot "web\.env") -Value $envContent -Encoding utf8

Write-Host "`n=== DEPLOYMENT COMPLETE ==="
Write-Host $envContent
