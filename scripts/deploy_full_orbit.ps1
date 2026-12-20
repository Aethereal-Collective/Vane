# Deploy Vane V2 (SEP-41 vUSDC + Asymmetric Timelock + Linear Profit Unlocking + 10 Adapters) to Stellar Testnet
$ErrorActionPreference = "Stop"

$stellar = Join-Path $env:USERPROFILE ".cargo\bin\stellar.exe"
$repoRoot = Split-Path -Parent $PSScriptRoot
$wasmDir = Join-Path $repoRoot "contracts\target\wasm32v1-none\release"
$routerWasm = Join-Path $wasmDir "vane_router.wasm"
$adapterWasm = Join-Path $wasmDir "vane_adapter.wasm"
$blendAdapterWasm = Join-Path $wasmDir "vane_adapter_blend.wasm"
$liveBlendPoolId = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"

if (-not (Test-Path $routerWasm) -or -not (Test-Path $adapterWasm) -or -not (Test-Path $blendAdapterWasm)) {
  throw "WASM artifacts not found in $wasmDir. Run 'stellar contract build' first."
}

Write-Host "=== 1. Ensuring funded Testnet identity (vane-deployer) ==="
$existingKeys = & $stellar keys ls 2>$null
if ($existingKeys -notmatch "vane-deployer") {
  & $stellar keys generate vane-deployer --network testnet --fund
}
try {
  & $stellar keys fund vane-deployer --network testnet | Out-Null
} catch {
  Write-Host "Friendbot fund skipped or already funded"
}
$deployer = (& $stellar keys address vane-deployer).Trim()
Write-Host "Deployer: $deployer"

$assetId = (& $stellar contract id asset --asset native --network testnet).Trim()
Write-Host "Asset SAC: $assetId"

Write-Host "`n=== 2. Deploying upgraded vane-router (Protocol 30) ==="
$rolesFile = Join-Path $env:TEMP "vane_roles_v2.json"
@{
  owner = $deployer
  curator = $deployer
  allocator = $deployer
  guardian = $deployer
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

Write-Host "`n=== 3. Deploying & Configuring 10 Yield Venue Adapters (Slot #1 = Live Blend V2 CPI) ==="
$specs = @(
  @{ env="VITE_ADAPTER_BLEND_ID";    name="Blend FixedV2 Pool";           tag="blend";    tier=1; apy=720;  util=6400; backstop=1850; maxAlloc=2500; maxCap="250000000000"; maxUtil=9000 },
  @{ env="VITE_ADAPTER_DEFINDEX_ID"; name="DeFindex Autocompound Vault";  tag="defindex"; tier=1; apy=580;  util=5100; backstop=2400; maxAlloc=1500; maxCap="150000000000"; maxUtil=9000 },
  @{ env="VITE_ADAPTER_SPECTRA_ID";  name="Spectra Fixed-Rate RWA";       tag="spectra";  tier=2; apy=840;  util=4200; backstop=1500; maxAlloc=1200; maxCap="120000000000"; maxUtil=8500 },
  @{ env="VITE_ADAPTER_CURVE_ID";    name="Curve Stable Pool";            tag="curve";    tier=1; apy=640;  util=4800; backstop=2200; maxAlloc=2000; maxCap="200000000000"; maxUtil=9000 },
  @{ env="VITE_ADAPTER_TEMPLAR_ID";  name="Templar Precept Lending";      tag="templar";  tier=1; apy=750;  util=5800; backstop=1900; maxAlloc=2000; maxCap="200000000000"; maxUtil=9000 },
  @{ env="VITE_ADAPTER_XOXNO_ID";    name="XOXNO Lending Hub";            tag="xoxno";    tier=1; apy=690;  util=5500; backstop=1750; maxAlloc=1500; maxCap="150000000000"; maxUtil=9000 },
  @{ env="VITE_ADAPTER_AQUARIUS_ID"; name="Aquarius Stable LP";           tag="aquarius"; tier=2; apy=780;  util=6100; backstop=1400; maxAlloc=1200; maxCap="120000000000"; maxUtil=8500 },
  @{ env="VITE_ADAPTER_SOROSWAP_ID"; name="Soroswap Stable LP";           tag="soroswap"; tier=2; apy=810;  util=6300; backstop=1350; maxAlloc=1200; maxCap="120000000000"; maxUtil=8500 },
  @{ env="VITE_ADAPTER_ZENEX_ID";    name="Zenex Perps Vault";            tag="zenex";    tier=3; apy=1120; util=7100; backstop=1100; maxAlloc=600;  maxCap="60000000000";  maxUtil=8000 },
  @{ env="VITE_ADAPTER_AXIS_ID";     name="AXIS Orderbook Vault";         tag="axis";     tier=3; apy=960;  util=6600; backstop=1200; maxAlloc=500;  maxCap="50000000000";  maxUtil=8000 }
)

$deployed = @{}
foreach ($s in $specs) {
  if ($s.tag -eq "blend") {
    $id = (& $stellar contract deploy `
      --wasm $blendAdapterWasm `
      --source vane-deployer `
      --network testnet `
      -- `
      --admin $deployer `
      --router $routerId `
      --asset $assetId `
      --blend_pool $liveBlendPoolId `
      --reserve_index 0 `
      --name $s.name `
      --protocol_tag $s.tag `
      --risk_tier $s.tier `
      --apy_bps $s.apy `
      --utilization_bps $s.util `
      --backstop_bps $s.backstop).Trim()
  } else {
    $id = (& $stellar contract deploy `
      --wasm $adapterWasm `
      --source vane-deployer `
      --network testnet `
      -- `
      --admin $deployer `
      --router $routerId `
      --asset $assetId `
      --name $s.name `
      --protocol_tag $s.tag `
      --risk_tier $s.tier `
      --apy_bps $s.apy `
      --utilization_bps $s.util `
      --backstop_bps $s.backstop).Trim()
  }
  $deployed[$s.env] = $id
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- add_adapter --adapter $id --risk_tier $s.tier --max_util_bps $s.maxUtil | Out-Null
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $id --max_allocation_bps $s.maxAlloc --max_absolute_cap $s.maxCap --status 0 | Out-Null
  Write-Host "Deployed & configured $($s.tag): $id"
}

Write-Host "`n=== 3b. Configuring Risk Groups, Deposit Limit ($5M), & Checking Live Blend Pool Utilization ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_deposit_limit --limit 50000000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_group_cap --group lending --max_group_bps 5500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_group_cap --group dex_lp --max_group_bps 3500 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_group_cap --group rwa_perp --max_group_bps 2500 | Out-Null

$groupMap = @{
  "VITE_ADAPTER_BLEND_ID"    = "lending"
  "VITE_ADAPTER_TEMPLAR_ID"  = "lending"
  "VITE_ADAPTER_XOXNO_ID"    = "lending"
  "VITE_ADAPTER_DEFINDEX_ID" = "dex_lp"
  "VITE_ADAPTER_CURVE_ID"    = "dex_lp"
  "VITE_ADAPTER_AQUARIUS_ID" = "dex_lp"
  "VITE_ADAPTER_SOROSWAP_ID" = "dex_lp"
  "VITE_ADAPTER_SPECTRA_ID"  = "rwa_perp"
  "VITE_ADAPTER_ZENEX_ID"    = "rwa_perp"
  "VITE_ADAPTER_AXIS_ID"     = "rwa_perp"
}
foreach ($kv in $groupMap.GetEnumerator()) {
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_group --adapter $deployed[$kv.Key] --group $kv.Value | Out-Null
}

$blendId    = $deployed["VITE_ADAPTER_BLEND_ID"]
$defindexId = $deployed["VITE_ADAPTER_DEFINDEX_ID"]
$spectraId  = $deployed["VITE_ADAPTER_SPECTRA_ID"]
$curveId    = $deployed["VITE_ADAPTER_CURVE_ID"]
$templarId  = $deployed["VITE_ADAPTER_TEMPLAR_ID"]
$xoxnoId    = $deployed["VITE_ADAPTER_XOXNO_ID"]
$aquariusId = $deployed["VITE_ADAPTER_AQUARIUS_ID"]
$soroswapId = $deployed["VITE_ADAPTER_SOROSWAP_ID"]
$zenexId    = $deployed["VITE_ADAPTER_ZENEX_ID"]
$axisId     = $deployed["VITE_ADAPTER_AXIS_ID"]

$blendMetricsRaw = (& $stellar contract invoke --id $blendId --source vane-deployer --network testnet -- metrics) | Out-String
$blendUtilBps = 0
if ($blendMetricsRaw -match '"utilization_bps"\s*:\s*(\d+)') {
  $blendUtilBps = [int]$Matches[1]
}
$blendOverUtil = $blendUtilBps -gt 9000
if ($blendOverUtil) {
  Write-Host "Live Blend V2 Testnet pool utilization is $blendUtilBps bps (>9000 bps hard cap). Placing Blend in WindDown (0% cap)."
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $blendId --max_allocation_bps 0 --max_absolute_cap 0 --status 1 | Out-Null
} else {
  Write-Host "Live Blend V2 Testnet pool utilization is $blendUtilBps bps (within 9000 bps hard cap)."
}

Write-Host "`n=== 4. Seed Deposit ($3,500) + Partner Gateway ($500) + Water-Filling Rebalance across Healthy Venues ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit --user $deployer --amount 30000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit_with_partner --user $deployer --amount 5000000000 --min_shares_out 4950000000 --partner_id 1042 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- route_idle --max_hops 6 | Out-Null

$moves = @()
if (-not $blendOverUtil) {
  $moves += @{ from=$blendId; to=$curveId;    amt="2000000000"; label="Blend -> Curve ($200)" }
  $moves += @{ from=$blendId; to=$defindexId; amt="1500000000"; label="Blend -> DeFindex ($150)" }
}
$moves += @(
  @{ from=$templarId;  to=$curveId;    amt="1500000000"; label="Templar -> Curve ($150)" },
  @{ from=$templarId;  to=$defindexId; amt="600000000";  label="Templar -> DeFindex ($60)" },
  @{ from=$xoxnoId;    to=$aquariusId; amt="1750000000"; label="XOXNO -> Aquarius ($175)" },
  @{ from=$soroswapId; to=$aquariusId; amt="700000000";  label="Soroswap -> Aquarius ($70)" },
  @{ from=$soroswapId; to=$defindexId; amt="700000000";  label="Soroswap -> DeFindex ($70)" },
  @{ from=$spectraId;  to=$axisId;     amt="1050000000"; label="Spectra -> AXIS ($105)" },
  @{ from=$zenexId;    to=$axisId;     amt="175000000";  label="Zenex -> AXIS ($17.50)" }
)

foreach ($m in $moves) {
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $m.from --to_adapter $m.to --amount $m.amt | Out-Null
  Write-Host "Rebalanced: $($m.label)"
}

# Fund small yield reserve on DeFindex sandbox adapter so harvest has backed sandbox yield alongside live Blend b_rate
& $stellar contract invoke --id $defindexId --source vane-deployer --network testnet -- fund_yield --funder $deployer --amount 50000000 | Out-Null

Write-Host "`n=== 5. Activating Institutional Safeguards (Timelock + Profit Unlocking + Price Anchor) ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_profit_unlock_period --seconds 21600 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_timelock --seconds 86400 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- harvest_and_accrue | Out-Null
$anchorOk = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- check_price_anchor).Trim()
$sym = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- symbol).Trim()
$bal = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- balance --id $deployer).Trim()
$pVol = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- partner_volume --partner_id 1042).Trim()
$maxSlip = (& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- max_rebalance_slippage_bps).Trim()
Write-Host "Price Anchor Healthy: $anchorOk | Token Symbol: $sym | Deployer vUSDC: $bal | Partner #1042 Vol: $pVol | Max Slippage Bps: $maxSlip"
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- get_user_position --user $deployer

Write-Host "`n=== 6. Writing web/.env ==="
$envContent = @"
VITE_VANE_ROUTER_ID=$routerId
VITE_VANE_ASSET_ID=$assetId
VITE_ADAPTER_BLEND_ID=$blendId
VITE_ADAPTER_DEFINDEX_ID=$defindexId
VITE_ADAPTER_SPECTRA_ID=$spectraId
VITE_ADAPTER_CURVE_ID=$curveId
VITE_ADAPTER_TEMPLAR_ID=$templarId
VITE_ADAPTER_XOXNO_ID=$xoxnoId
VITE_ADAPTER_AQUARIUS_ID=$aquariusId
VITE_ADAPTER_SOROSWAP_ID=$soroswapId
VITE_ADAPTER_ZENEX_ID=$zenexId
VITE_ADAPTER_AXIS_ID=$axisId
"@
Set-Content -Path (Join-Path $repoRoot "web\.env") -Value $envContent -Encoding utf8

Write-Host "`n=== 7. Live Vault State ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- get_vault_state
Write-Host "`n=== DEPLOYMENT SUMMARY JSON ==="
$deployed["VITE_VANE_ROUTER_ID"] = $routerId
$deployed["VITE_VANE_ASSET_ID"] = $assetId
$deployed | ConvertTo-Json -Compress
