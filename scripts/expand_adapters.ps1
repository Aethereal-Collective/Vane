# Expand Vane Router with 7 additional Stellar DeFi Adapters on Testnet
$ErrorActionPreference = "Stop"

$stellar = Join-Path $env:USERPROFILE ".cargo\bin\stellar.exe"
$repoRoot = Split-Path -Parent $PSScriptRoot
$adapterWasm = Join-Path $repoRoot "contracts\target\wasm32v1-none\release\vane_adapter.wasm"

if (-not (Test-Path $adapterWasm)) {
  throw "vane_adapter.wasm not found at $adapterWasm"
}

$routerId = "CCEZTNCWV2TWKU6OB67KUKTL3JCJSECBQPDTGKSXRHCJ6P3MAKC3UFZO"
$assetId = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
$blendId = "CD75N7ECITUHWGOH6AXOCQD7PYZT72AC4RYK6I5TAZI5BINLHWTOHTJR"
$defindexId = "CBAHHDHC5EZV6NKDBNTN23NJDBUZXH2FXZJJZB3LO5QZ4CWMZDYZEZWI"
$spectraId = "CBYA7KS5HYJFT3DBYTACRTGEBKIIE3DAYC4XEBIUQJXMYIKPUB43P6W6"

$deployer = (& $stellar keys address vane-deployer).Trim()
Write-Host "Deployer: $deployer"

# Fund deployer on Testnet to ensure enough XLM for 7 contract deployments + txs
try {
  & $stellar keys fund vane-deployer --network testnet | Out-Null
} catch {
  Write-Host "Friendbot fund skipped or already funded"
}

$specs = @(
  @{ env="VITE_ADAPTER_CURVE_ID";    name="Curve Stable Pool";        tag="curve";    tier=1; apy=640;  util=4800; backstop=2200; maxAlloc=3500; maxCap="350000000000"; maxUtil=9000; targetAmt="3500000000" },
  @{ env="VITE_ADAPTER_TEMPLAR_ID";  name="Templar Precept Lending";  tag="templar";  tier=1; apy=750;  util=5800; backstop=1900; maxAlloc=3500; maxCap="350000000000"; maxUtil=9000; targetAmt="3500000000" },
  @{ env="VITE_ADAPTER_XOXNO_ID";    name="XOXNO Lending Hub";        tag="xoxno";    tier=1; apy=690;  util=5500; backstop=1750; maxAlloc=3000; maxCap="300000000000"; maxUtil=9000; targetAmt="3000000000" },
  @{ env="VITE_ADAPTER_AQUARIUS_ID"; name="Aquarius Stable LP";       tag="aquarius"; tier=2; apy=780;  util=6100; backstop=1400; maxAlloc=2500; maxCap="250000000000"; maxUtil=8500; targetAmt="2500000000" },
  @{ env="VITE_ADAPTER_SOROSWAP_ID"; name="Soroswap Stable LP";       tag="soroswap"; tier=2; apy=810;  util=6300; backstop=1350; maxAlloc=2500; maxCap="250000000000"; maxUtil=8500; targetAmt="2500000000" },
  @{ env="VITE_ADAPTER_ZENEX_ID";    name="Zenex Perps Vault";        tag="zenex";    tier=3; apy=1120; util=7100; backstop=1100; maxAlloc=1500; maxCap="150000000000"; maxUtil=8000; targetAmt="1500000000" },
  @{ env="VITE_ADAPTER_AXIS_ID";     name="AXIS Orderbook Vault";     tag="axis";     tier=3; apy=960;  util=6600; backstop=1200; maxAlloc=1500; maxCap="150000000000"; maxUtil=8000; targetAmt="1500000000" }
)

$deployed = @{}

Write-Host "=== 1. Deploying 7 new adapters ==="
foreach ($s in $specs) {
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
  $deployed[$s.env] = $id
  Write-Host "$($s.name): $id"
}

Write-Host "=== 2. Whitelisting & Setting Caps ==="
foreach ($s in $specs) {
  $id = $deployed[$s.env]
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- add_adapter --adapter $id --risk_tier $s.tier --max_util_bps $s.maxUtil | Out-Null
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $id --max_allocation_bps $s.maxAlloc --max_absolute_cap $s.maxCap --status 0 | Out-Null
  Write-Host "Configured $($s.tag)"
}

Write-Host "=== 3. Depositing 2,000 units & Rebalancing across all 7 new adapters ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- deposit --user $deployer --amount 20000000000 | Out-Null

# Rebalance from Blend / DeFindex / Spectra if needed so every adapter holds non-zero real_assets
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $blendId --to_adapter $deployed["VITE_ADAPTER_CURVE_ID"] --amount 1500000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $blendId --to_adapter $deployed["VITE_ADAPTER_TEMPLAR_ID"] --amount 1500000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $defindexId --to_adapter $deployed["VITE_ADAPTER_XOXNO_ID"] --amount 1000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $defindexId --to_adapter $deployed["VITE_ADAPTER_AQUARIUS_ID"] --amount 1000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $spectraId --to_adapter $deployed["VITE_ADAPTER_SOROSWAP_ID"] --amount 1000000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $spectraId --to_adapter $deployed["VITE_ADAPTER_ZENEX_ID"] --amount 800000000 | Out-Null
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $blendId --to_adapter $deployed["VITE_ADAPTER_AXIS_ID"] --amount 800000000 | Out-Null

Write-Host "=== 4. Updating web/.env ==="
$envContent = @"
VITE_VANE_ROUTER_ID=$routerId
VITE_VANE_ASSET_ID=$assetId
VITE_ADAPTER_BLEND_ID=$blendId
VITE_ADAPTER_DEFINDEX_ID=$defindexId
VITE_ADAPTER_SPECTRA_ID=$spectraId
VITE_ADAPTER_CURVE_ID=$($deployed["VITE_ADAPTER_CURVE_ID"])
VITE_ADAPTER_TEMPLAR_ID=$($deployed["VITE_ADAPTER_TEMPLAR_ID"])
VITE_ADAPTER_XOXNO_ID=$($deployed["VITE_ADAPTER_XOXNO_ID"])
VITE_ADAPTER_AQUARIUS_ID=$($deployed["VITE_ADAPTER_AQUARIUS_ID"])
VITE_ADAPTER_SOROSWAP_ID=$($deployed["VITE_ADAPTER_SOROSWAP_ID"])
VITE_ADAPTER_ZENEX_ID=$($deployed["VITE_ADAPTER_ZENEX_ID"])
VITE_ADAPTER_AXIS_ID=$($deployed["VITE_ADAPTER_AXIS_ID"])
"@
Set-Content -Path (Join-Path $repoRoot "web\.env") -Value $envContent -Encoding utf8

Write-Host "=== 5. Live Vault State & Adapter Metrics ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- get_vault_state
foreach ($id in @($blendId, $defindexId, $spectraId, $deployed["VITE_ADAPTER_CURVE_ID"], $deployed["VITE_ADAPTER_TEMPLAR_ID"], $deployed["VITE_ADAPTER_XOXNO_ID"], $deployed["VITE_ADAPTER_AQUARIUS_ID"], $deployed["VITE_ADAPTER_SOROSWAP_ID"], $deployed["VITE_ADAPTER_ZENEX_ID"], $deployed["VITE_ADAPTER_AXIS_ID"])) {
  & $stellar contract invoke --id $id --source vane-deployer --network testnet -- metrics
}
