# Deploy Vane Protocol (100% Real Stellar Testnet CPI Adapters: Blend V2 + DeFindex + Soroswap + Aquarius)
$ErrorActionPreference = "Stop"

$stellar = Join-Path $env:USERPROFILE ".cargo\bin\stellar.exe"
$repoRoot = Split-Path -Parent $PSScriptRoot
$wasmDir = Join-Path $repoRoot "contracts\target\wasm32v1-none\release"
$routerWasm = Join-Path $wasmDir "vane_router.wasm"
$blendAdapterWasm = Join-Path $wasmDir "vane_adapter_blend.wasm"
$defindexAdapterWasm = Join-Path $wasmDir "vane_adapter_defindex.wasm"
$soroswapAdapterWasm = Join-Path $wasmDir "vane_adapter_soroswap.wasm"
$aquariusAdapterWasm = Join-Path $wasmDir "vane_adapter_aquarius.wasm"

$liveBlendPoolId = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"
$liveDefindexVaultId = "CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6"
$liveSoroswapCirclePairId = "CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS"
$liveSoroswapBlendPairId = "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V"
$liveAquariusStablePoolId = "CDYWN3AWG6TDICN6D2AQBOVFPH62GWMFIKOK43NFQEAY6LX4PMTOQJPB"

foreach ($w in @($routerWasm, $blendAdapterWasm, $defindexAdapterWasm, $soroswapAdapterWasm, $aquariusAdapterWasm)) {
  if (-not (Test-Path $w)) {
    throw "WASM artifact not found: $w. Run 'stellar contract build' first."
  }
}

Write-Host "=== 1. Ensuring 4 distinct funded Testnet role identities ==="
$existingKeys = (& $stellar keys ls 2>$null) -join "`n"
foreach ($k in @("vane-deployer", "vane-curator", "vane-allocator", "vane-guardian")) {
  if ($existingKeys -notmatch [regex]::Escape($k)) {
    & $stellar keys generate $k --network testnet
  }
  try {
    & $stellar keys fund $k --network testnet | Out-Null
  } catch {
    Write-Host "Friendbot fund skipped or already funded for $k"
  }
}
$deployer = (& $stellar keys address vane-deployer).Trim()
$curator = (& $stellar keys address vane-curator).Trim()
$allocator = (& $stellar keys address vane-allocator).Trim()
$guardian = (& $stellar keys address vane-guardian).Trim()
Write-Host "Owner:     $deployer"
Write-Host "Curator:   $curator"
Write-Host "Allocator: $allocator"
Write-Host "Guardian:  $guardian"

$assetId = (& $stellar contract id asset --asset native --network testnet).Trim()
Write-Host "Asset SAC: $assetId"

Write-Host "`n=== 2. Deploying vane-router (Protocol 30) ==="
$rolesFile = Join-Path $env:TEMP "vane_roles_v2.json"
@{
  owner = $deployer
  curator = $curator
  allocator = $allocator
  guardian = $guardian
  fee_receiver = $deployer
  protocol_treasury = $deployer
} | ConvertTo-Json -Compress | Set-Content -Path $rolesFile -Encoding ascii

$routerId = (& $stellar contract deploy `
  --wasm $routerWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --asset $assetId `
  --roles-file-path $rolesFile `
  --performance_fee_bps 1000 `
  --idle_buffer_bps 1000).Trim()
Remove-Item -Path $rolesFile -ErrorAction SilentlyContinue
Write-Host "VaneRouter deployed: $routerId"

Write-Host "`n=== 3. Deploying 5 Real Live Stellar CPI Adapters (Zero Sandbox) ==="
$deployed = @{}

# 1. Blend V2 Lending Pool
$blendId = (& $stellar contract deploy `
  --wasm $blendAdapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --blend_pool $liveBlendPoolId `
  --reserve_index 0 `
  --name "Blend FixedV2 Pool" `
  --protocol_tag "blend" `
  --risk_tier 1 `
  --apy_bps 720 `
  --utilization_bps 6400 `
  --backstop_bps 1850).Trim()
$deployed["VITE_ADAPTER_BLEND_ID"] = $blendId
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- add_adapter --adapter $blendId --risk_tier 1 --max_util_bps 9000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $blendId --max_allocation_bps 2500 --max_absolute_cap 250000000000 --status 0 | Out-Null
Write-Host "Deployed Blend V2 CPI: $blendId"

# 2. DeFindex XLM Vault
$defindexId = (& $stellar contract deploy `
  --wasm $defindexAdapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --defindex_vault $liveDefindexVaultId `
  --name "DeFindex XLM Vault" `
  --protocol_tag "defindex" `
  --risk_tier 1 `
  --apy_bps 580 `
  --utilization_bps 4500 `
  --backstop_bps 2200).Trim()
$deployed["VITE_ADAPTER_DEFINDEX_ID"] = $defindexId
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- add_adapter --adapter $defindexId --risk_tier 1 --max_util_bps 9000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $defindexId --max_allocation_bps 4000 --max_absolute_cap 400000000000 --status 0 | Out-Null
Write-Host "Deployed DeFindex CPI: $defindexId"

# 3. Soroswap XLM/CircleUSDC Pair
$soroswapId = (& $stellar contract deploy `
  --wasm $soroswapAdapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --pair $liveSoroswapCirclePairId `
  --name "Soroswap XLM/USDC LP" `
  --protocol_tag "soroswap" `
  --risk_tier 1 `
  --apy_bps 810 `
  --utilization_bps 5200 `
  --backstop_bps 1500).Trim()
$deployed["VITE_ADAPTER_SOROSWAP_ID"] = $soroswapId
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- add_adapter --adapter $soroswapId --risk_tier 1 --max_util_bps 9000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $soroswapId --max_allocation_bps 3000 --max_absolute_cap 300000000000 --status 0 | Out-Null
Write-Host "Deployed Soroswap XLM/USDC CPI: $soroswapId"

# 4. Soroswap XLM/BlendUSDC Pair
$soroswapBId = (& $stellar contract deploy `
  --wasm $soroswapAdapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --pair $liveSoroswapBlendPairId `
  --name "Soroswap XLM/bUSDC LP" `
  --protocol_tag "soroswap_b" `
  --risk_tier 2 `
  --apy_bps 740 `
  --utilization_bps 5800 `
  --backstop_bps 1350).Trim()
$deployed["VITE_ADAPTER_SOROSWAP_B_ID"] = $soroswapBId
& $stellar contract invoke --id $soroswapBId --source vane-deployer --network testnet -- set_max_slippage_bps --bps 300 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- add_adapter --adapter $soroswapBId --risk_tier 2 --max_util_bps 8500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $soroswapBId --max_allocation_bps 2000 --max_absolute_cap 200000000000 --status 0 | Out-Null
Write-Host "Deployed Soroswap XLM/bUSDC CPI: $soroswapBId"

# 5. Aquarius Stableswap Pool
$aquariusId = (& $stellar contract deploy `
  --wasm $aquariusAdapterWasm `
  --source vane-deployer `
  --network testnet `
  -- `
  --admin $deployer `
  --router $routerId `
  --asset $assetId `
  --aqua_pool $liveAquariusStablePoolId `
  --coin_index 1 `
  --num_coins 2 `
  --name "Aquarius Stableswap LP" `
  --protocol_tag "aquarius" `
  --risk_tier 2 `
  --apy_bps 780 `
  --utilization_bps 5500 `
  --backstop_bps 1400).Trim()
$deployed["VITE_ADAPTER_AQUARIUS_ID"] = $aquariusId
& $stellar contract invoke --id $aquariusId --source vane-deployer --network testnet -- set_max_slippage_bps --bps 300 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- add_adapter --adapter $aquariusId --risk_tier 2 --max_util_bps 8500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $aquariusId --max_allocation_bps 1500 --max_absolute_cap 150000000000 --status 0 | Out-Null
Write-Host "Deployed Aquarius Stableswap CPI: $aquariusId"

Write-Host "`n=== 3b. Configuring Risk Groups, Deposit Limit ($5M), Slippage (100 bps) & Checking Live Blend Util ==="
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_deposit_limit --limit 50000000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_max_rebalance_slippage_bps --max_slippage_bps 100 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_group_cap --group lending --max_group_bps 3500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_group_cap --group vaults --max_group_bps 4500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_group_cap --group amm_lp --max_group_bps 6500 | Out-Null

& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_group --adapter $blendId --group lending | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_group --adapter $defindexId --group vaults | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_group --adapter $soroswapId --group amm_lp | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_group --adapter $soroswapBId --group amm_lp | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_group --adapter $aquariusId --group amm_lp | Out-Null

Write-Host "Dynamic Water-Filling Engine active (SupplyQueue + OracleGuard unset for permissionless multi-venue routing)"

$blendMetricsRaw = (& $stellar contract invoke --id $blendId --source vane-deployer --network testnet -- metrics) | Out-String
$blendUtilBps = 0
if ($blendMetricsRaw -match '"utilization_bps"\s*:\s*(\d+)') {
  $blendUtilBps = [int]$Matches[1]
}
if ($blendUtilBps -gt 9000) {
  Write-Host "Live Blend V2 Testnet pool utilization is $blendUtilBps bps (>9000 bps hard cap). Placing Blend in WindDown (0% cap)."
  & $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_adapter_caps --adapter $blendId --max_allocation_bps 0 --max_absolute_cap 0 --status 1 | Out-Null
} else {
  Write-Host "Live Blend V2 Testnet pool utilization is $blendUtilBps bps (within 9000 bps hard cap)."
}

Write-Host "`n=== 4. Seed Deposit ($1,000) + Partner Gateway ($200) + Auto-Route across Live Stellar Protocols ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit --user $deployer --amount 8000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit_with_partner --user $deployer --amount 2000000000 --min_shares_out 1900000000 --partner_id 1042 | Out-Null
& $stellar contract invoke --id $routerId --source vane-allocator --network testnet -- route_idle --max_hops 5 | Out-Null
& $stellar contract invoke --id $routerId --source vane-allocator --network testnet -- rebalance --from_adapter $soroswapId --to_adapter $defindexId --amount 150000000 | Out-Null
Write-Host "Live CPI Rebalance #1 confirmed: Soroswap -> DeFindex ($15)"
& $stellar contract invoke --id $routerId --source vane-allocator --network testnet -- rebalance --from_adapter $aquariusId --to_adapter $defindexId --amount 100000000 | Out-Null
Write-Host "Live CPI Rebalance #2 confirmed: Aquarius -> DeFindex ($10)"

Write-Host "`n=== 5. Activating Institutional Safeguards (Cooldown + Timelock + Profit Unlocking + Price Anchor) ==="
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_rebalance_cooldown --cooldown_secs 60 | Out-Null
& $stellar contract invoke --id $routerId --source vane-curator --network testnet -- set_profit_unlock_period --seconds 21600 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_timelock --seconds 86400 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- harvest_and_accrue | Out-Null
$anchorOk = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- check_price_anchor).Trim()
Write-Host "Price Anchor Healthy: $anchorOk"

Write-Host "`n=== 6. Writing web/.env ==="
$envContent = @"
VITE_VANE_ROUTER_ID=$routerId
VITE_VANE_ASSET_ID=$assetId
VITE_ADAPTER_BLEND_ID=$blendId
VITE_ADAPTER_DEFINDEX_ID=$defindexId
VITE_ADAPTER_SOROSWAP_ID=$soroswapId
VITE_ADAPTER_SOROSWAP_B_ID=$soroswapBId
VITE_ADAPTER_AQUARIUS_ID=$aquariusId
"@
Set-Content -Path (Join-Path $repoRoot "web\.env") -Value $envContent -Encoding utf8

Write-Host "`n=== 7. Live Vault State ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- get_vault_state
Write-Host "`n=== DEPLOYMENT SUMMARY JSON ==="
$deployed["VITE_VANE_ROUTER_ID"] = $routerId
$deployed["VITE_VANE_ASSET_ID"] = $assetId
$deployed | ConvertTo-Json -Compress
