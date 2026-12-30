# Deploy 3 Fresh Pristine Vane Vaults (vUSDC, vXLM, vEUR) on Stellar Protocol 30 Testnet
param([switch]$UsdcOnly) # Redeploys vUSDC alone and keeps the vXLM and vEUR addresses on file.
$ErrorActionPreference = "Stop"

$stellar = Join-Path $env:USERPROFILE ".cargo\bin\stellar.exe"
$repoRoot = Split-Path -Parent $PSScriptRoot
$wasmDir = Join-Path $repoRoot "contracts\target\wasm32v1-none\release"

$routerWasm = Join-Path $wasmDir "vane_router.wasm"
$blendAdapterWasm = Join-Path $wasmDir "vane_adapter_blend.wasm"
$defindexAdapterWasm = Join-Path $wasmDir "vane_adapter_defindex.wasm"
$soroswapAdapterWasm = Join-Path $wasmDir "vane_adapter_soroswap.wasm"
$aquariusAdapterWasm = Join-Path $wasmDir "vane_adapter_aquarius.wasm"

$minExitBps = 9900

# The testnet USDC that Blend lends. Circle's testnet USDC only has pools that pay close to 0%.
$usdcSac = "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU"
$xlmSac = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
$eurSac = "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ"

$blendPoolV21 = "CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q"
$blendTestnetV2 = "CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF"
$zapper = "CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7"
$defindexVault = "CCLV4H7WTLJQ7ATLHBBQV2WW3OINF3FOY5XZ7VPHZO7NH3D2ZS4GFSF6"
$pairUsdcXlm = "CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS"
$pairXlmBusdc = "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V"
$pairEurUsdc = "CDA3ZNR4KV2PDF7L7H2XBEOSFGUXUAAAJ2IKLNUSSOGOF33Z4YWMJPXI"
$pairEurXlm = "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY"
$aquaPool = "CDYWN3AWG6TDICN6D2AQBOVFPH62GWMFIKOK43NFQEAY6LX4PMTOQJPB"

$deployer = (& $stellar keys address vane-deployer).Trim()
$curator = (& $stellar keys address vane-curator).Trim()
$allocator = (& $stellar keys address vane-allocator).Trim()
$guardian = (& $stellar keys address vane-guardian).Trim()

$rolesFile = Join-Path $env:TEMP "vane_roles_fresh.json"
@{
  owner = $deployer
  curator = $curator
  allocator = $allocator
  guardian = $guardian
  fee_receiver = $deployer
  protocol_treasury = $deployer
} | ConvertTo-Json -Compress | Set-Content -Path $rolesFile -Encoding ascii

# The public RPC sheds load before anything is sent, so repeating the same call is safe.
$rpcBusy = "preflight queue full|-32004|Too Many Requests"

function Deploy-Contract {
  for ($try = 1; $try -le 8; $try++) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $out = (& $stellar contract deploy @args 2>&1 | Out-String)
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -eq 0) { return ([regex]::Matches($out, "\bC[A-Z2-7]{55}\b") | Select-Object -Last 1).Value }
    if ($out -notmatch $rpcBusy) { break }
    Start-Sleep -Seconds (3 * $try)
  }
  Write-Host $out
  throw "Contract deploy failed"
}

function Invoke-Checked($id, $source, $methodArgs) {
  for ($try = 1; $try -le 8; $try++) {
    $prev = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $out = & $stellar contract invoke --id $id --source $source --network testnet --send=yes -- @methodArgs 2>&1
    $code = $LASTEXITCODE
    $ErrorActionPreference = $prev
    if ($code -eq 0) { return $out }
    if (($out | Out-String) -notmatch $rpcBusy) { break }
    Start-Sleep -Seconds (3 * $try)
  }
  Write-Host ($out | Out-String)
  throw "Invoke failed on $id ($($methodArgs -join ' '))"
}

function Deploy-Router($assetId, $name, $symbol) {
  $id = (Deploy-Contract --wasm $routerWasm --source vane-deployer --network testnet '--' --asset $assetId --roles-file-path $rolesFile --performance_fee_bps 1000 --idle_buffer_bps 3500).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $id.StartsWith("C")) { throw "Router deploy failed for $symbol" }
  Invoke-Checked $id "vane-deployer" @("set_vault_metadata", "--name", $name, "--symbol", $symbol) | Out-Null
  # Set before the first deposit: every venue must return this share in a rehearsed exit or it gets no money.
  Invoke-Checked $id "vane-curator" @("set_min_exit_bps", "--min_exit_bps", "$minExitBps") | Out-Null
  return $id
}

function Deploy-SoroswapAdapter($routerId, $assetId, $pairId, $name, $tag, $tier, $apy, $util, $backstop, $maxUtil, $allocBps, $absCap) {
  $adp = (Deploy-Contract --wasm $soroswapAdapterWasm --source vane-deployer --network testnet '--' --admin $deployer --router $routerId --asset $assetId --pair $pairId --name $name --protocol_tag $tag --risk_tier $tier --apy_bps $apy --utilization_bps $util --backstop_bps $backstop).Trim()
  if ($LASTEXITCODE -ne 0 -or -not $adp.StartsWith("C")) { throw "Soroswap adapter deploy failed: $name" }
  Invoke-Checked $adp "vane-deployer" @("set_max_slippage_bps", "--bps", "500") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("add_adapter", "--adapter", $adp, "--risk_tier", "$tier", "--max_util_bps", "$maxUtil") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_adapter_caps", "--adapter", $adp, "--max_allocation_bps", "$allocBps", "--max_absolute_cap", "$absCap", "--status", "0") | Out-Null
  return $adp
}

# Goes through the Vane CLI because it adds the write headroom a rolled-back rehearsal needs.
function Invoke-VaneCli($routerId, $source, $cliArgs) {
  Push-Location (Join-Path $repoRoot "packages\cli")
  try {
    $env:VANE_ROUTER_ID = $routerId
    $env:VANE_OPERATOR_SECRET = (& $stellar keys secret $source).Trim()
    for ($try = 1; $try -le 8; $try++) {
      $ErrorActionPreference = "Continue"
      $out = (& npx.cmd tsx src/index.ts @cliArgs --send 2>&1 | Out-String)
      $code = $LASTEXITCODE
      $ErrorActionPreference = "Stop"
      # A transaction that failed on-chain changed nothing. It happens when the vault moved after simulation.
      if ($code -eq 0 -or $out -notmatch "$rpcBusy|failed\s+on-chain") { break }
      Start-Sleep -Seconds (3 * $try)
    }
    if ($code -ne 0) { throw "$($cliArgs -join ' ') failed: $out" }
    $r = $out | ConvertFrom-Json
    Write-Host "$($cliArgs -join ' ') result $($r.result) tx $($r.hash)"
    return $r.hash
  } finally {
    Remove-Item Env:VANE_OPERATOR_SECRET, Env:VANE_ROUTER_ID -ErrorAction SilentlyContinue
    Pop-Location
  }
}

# A deposit funds one tested venue by itself. This spreads the seed money over the rest right away.
function Route-Venues($routerId, $adapters) {
  foreach ($a in $adapters) { Invoke-VaneCli $routerId "vane-allocator" @("route-to", $a, "1000000000000") | Out-Null }
}

function Configure-Safeguards($routerId, $maxDevBps) {
  Invoke-Checked $routerId "vane-curator" @("set_deposit_limit", "--limit", "50000000000000") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_max_rebalance_slippage_bps", "--max_slippage_bps", "100") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_rebalance_cooldown", "--cooldown_secs", "60") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_profit_unlock_period", "--seconds", "21600") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_max_rate_bps", "--max_rate_bps", "20000") | Out-Null
  Invoke-Checked $routerId "vane-curator" @("set_max_price_deviation_bps", "--max_deviation_bps", "$maxDevBps") | Out-Null
  Invoke-Checked $routerId "vane-deployer" @("harvest_and_accrue") | Out-Null
  Invoke-Checked $routerId "vane-deployer" @("check_price_anchor") | Out-Null
  # Last step: from here caps, fees and upgrades wait 24h and the exit floor can only rise.
  Invoke-Checked $routerId "vane-deployer" @("set_timelock", "--seconds", "86400") | Out-Null
}

$summaryPath = Join-Path $PSScriptRoot "fresh_deployment.json"
$onFile = Get-Content -Raw -Encoding utf8 $summaryPath | ConvertFrom-Json

if (-not $UsdcOnly) {
Write-Host "=== 1. Deploying Fresh vXLM ==="
$vXlm = Deploy-Router $xlmSac "Vane Yield XLM" "vXLM"
$vXlmBlend = (Deploy-Contract --wasm $blendAdapterWasm --source vane-deployer --network testnet '--' --admin $deployer --router $vXlm --asset $xlmSac --blend_pool $blendPoolV21 --reserve_index 0 --name "Blend v2.1 Pool" --protocol_tag "blend" --risk_tier 1 --apy_bps 720 --utilization_bps 6400 --backstop_bps 1850).Trim()
Invoke-Checked $vXlm "vane-curator" @("add_adapter", "--adapter", $vXlmBlend, "--risk_tier", "1", "--max_util_bps", "9000") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_caps", "--adapter", $vXlmBlend, "--max_allocation_bps", "2000", "--max_absolute_cap", "200000000000", "--status", "0") | Out-Null

$vXlmDefindex = (Deploy-Contract --wasm $defindexAdapterWasm --source vane-deployer --network testnet '--' --admin $deployer --router $vXlm --asset $xlmSac --defindex_vault $defindexVault --name "DeFindex XLM Vault" --protocol_tag "defindex" --risk_tier 1 --apy_bps 580 --utilization_bps 4500 --backstop_bps 2200).Trim()
Invoke-Checked $vXlm "vane-curator" @("add_adapter", "--adapter", $vXlmDefindex, "--risk_tier", "1", "--max_util_bps", "9000") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_caps", "--adapter", $vXlmDefindex, "--max_allocation_bps", "3500", "--max_absolute_cap", "400000000000", "--status", "0") | Out-Null

$vXlmSoroswap = Deploy-SoroswapAdapter $vXlm $xlmSac $pairUsdcXlm "Soroswap XLM/USDC LP" "soroswap" 3 810 5200 1500 9000 2000 "200000000000"
$vXlmSoroswapB = Deploy-SoroswapAdapter $vXlm $xlmSac $pairXlmBusdc "Soroswap XLM/bUSDC LP" "soroswap_b" 3 740 5800 1350 8500 1000 "1600000000"

$vXlmAquarius = (Deploy-Contract --wasm $aquariusAdapterWasm --source vane-deployer --network testnet '--' --admin $deployer --router $vXlm --asset $xlmSac --aqua_pool $aquaPool --coin_index 1 --num_coins 2 --name "Aquarius Stableswap LP" --protocol_tag "aquarius" --risk_tier 3 --apy_bps 780 --utilization_bps 5500 --backstop_bps 1400).Trim()
Invoke-Checked $vXlmAquarius "vane-deployer" @("set_max_slippage_bps", "--bps", "300") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("add_adapter", "--adapter", $vXlmAquarius, "--risk_tier", "3", "--max_util_bps", "8500") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_caps", "--adapter", $vXlmAquarius, "--max_allocation_bps", "1500", "--max_absolute_cap", "2400000000", "--status", "0") | Out-Null

Invoke-Checked $vXlm "vane-curator" @("set_group_cap", "--group", "lending", "--max_group_bps", "3500") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_group_cap", "--group", "vaults", "--max_group_bps", "4500") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_group_cap", "--group", "amm_lp", "--max_group_bps", "6500") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_group", "--adapter", $vXlmBlend, "--group", "lending") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_group", "--adapter", $vXlmDefindex, "--group", "vaults") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_group", "--adapter", $vXlmSoroswap, "--group", "amm_lp") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_group", "--adapter", $vXlmSoroswapB, "--group", "amm_lp") | Out-Null
Invoke-Checked $vXlm "vane-curator" @("set_adapter_group", "--adapter", $vXlmAquarius, "--group", "amm_lp") | Out-Null

# Aquarius stays out: testing its exit inside a deposit exceeds the transaction budget. The allocator funds it.
$queueFile = Join-Path $env:TEMP "vane_supply_queue.json"
ConvertTo-Json -Compress @($vXlmDefindex, $vXlmBlend, $vXlmSoroswap, $vXlmSoroswapB) | Set-Content -Path $queueFile -Encoding ascii
Invoke-Checked $vXlm "vane-curator" @("set_supply_queue", "--queue-file-path", $queueFile) | Out-Null
# It also comes last on the way out, because emptying it together with other venues does not fit one transaction.
ConvertTo-Json -Compress @($vXlmDefindex, $vXlmBlend, $vXlmSoroswap, $vXlmSoroswapB, $vXlmAquarius) | Set-Content -Path $queueFile -Encoding ascii
Invoke-Checked $vXlm "vane-curator" @("set_withdraw_queue", "--queue-file-path", $queueFile) | Out-Null
Remove-Item -Path $queueFile

$vXlmSeedTx = Invoke-VaneCli $vXlm "vane-deployer" @("deposit", $deployer, "16000000000")
Invoke-VaneCli $vXlm "vane-deployer" @("deposit", $deployer, "4000000000", "1042") | Out-Null
Route-Venues $vXlm @($vXlmDefindex, $vXlmBlend, $vXlmSoroswap, $vXlmSoroswapB, $vXlmAquarius)
Configure-Safeguards $vXlm 500
Write-Host "vXLM: $vXlm | Seed TX: $vXlmSeedTx"

} else {
  $vXlm = $onFile.vXLM.routerId; $vXlmSeedTx = $onFile.vXLM.seedTx
  $vXlmBlend = $onFile.vXLM.blend; $vXlmDefindex = $onFile.vXLM.defindex; $vXlmAquarius = $onFile.vXLM.aquarius
  $vXlmSoroswap = $onFile.vXLM.soroswap; $vXlmSoroswapB = $onFile.vXLM.soroswap_b
  $vEur = $onFile.vEUR.routerId; $vEurSeedTx = $onFile.vEUR.seedTx
  $vEurSoroswap = $onFile.vEUR.soroswap; $vEurSoroswapB = $onFile.vEUR.soroswap_b
}

Write-Host "=== 2. Deploying Fresh vUSDC (lending only) ==="
function Deploy-UsdcBlend($pool, $name, $tier, $allocBps) {
  $adp = (Deploy-Contract --wasm $blendAdapterWasm --source vane-deployer --network testnet '--' --admin $deployer --router $vUsdc --asset $usdcSac --blend_pool $pool --reserve_index 3 --name $name --protocol_tag "blend" --risk_tier $tier --apy_bps 0 --utilization_bps 0 --backstop_bps 0).Trim()
  Invoke-Checked $vUsdc "vane-curator" @("add_adapter", "--adapter", $adp, "--risk_tier", "$tier", "--max_util_bps", "9000") | Out-Null
  Invoke-Checked $vUsdc "vane-curator" @("set_adapter_caps", "--adapter", $adp, "--max_allocation_bps", "$allocBps", "--max_absolute_cap", "50000000000", "--status", "0") | Out-Null
  return $adp
}
$vUsdc = Deploy-Router $usdcSac "Vane Yield USDC" "vUSDC"
# The deployer holds no Blend USDC, so the seed is swapped from 2,500 XLM. No venue exists yet, so it lands in cash.
$seedOut = Invoke-Checked $zapper "vane-deployer" @("zap_deposit", "--user", $deployer, "--token_in", $xlmSac, "--amount_in", "25000000000", "--target_vault", $vUsdc, "--pair", $pairXlmBusdc, "--min_swapped_out", "270000000", "--min_shares_out", "1")
$vUsdcSeedTx = [regex]::Match(($seedOut | Out-String), "\b[0-9a-f]{64}\b").Value
$vUsdcBlend = Deploy-UsdcBlend $blendPoolV21 "Blend v2.1 Pool" 1 4000
$vUsdcBlendB = Deploy-UsdcBlend $blendTestnetV2 "Blend TestnetV2 Pool" 2 3500
Invoke-Checked $vUsdc "vane-curator" @("set_group_cap", "--group", "lending", "--max_group_bps", "6500") | Out-Null
foreach ($a in @($vUsdcBlend, $vUsdcBlendB)) { Invoke-Checked $vUsdc "vane-curator" @("set_adapter_group", "--adapter", $a, "--group", "lending") | Out-Null }
Route-Venues $vUsdc @($vUsdcBlendB, $vUsdcBlend)
Configure-Safeguards $vUsdc 500
Write-Host "vUSDC: $vUsdc | Seed TX: $vUsdcSeedTx"

if (-not $UsdcOnly) {
Write-Host "=== 3. Deploying Fresh vEUR ==="
$vEur = Deploy-Router $eurSac "Vane Yield EUR" "vEUR"
$vEurSoroswap = Deploy-SoroswapAdapter $vEur $eurSac $pairEurXlm "Soroswap EURC/XLM LP" "soroswap" 3 680 3800 1500 9000 3500 "13000000"
$vEurSoroswapB = Deploy-SoroswapAdapter $vEur $eurSac $pairEurUsdc "Soroswap EURC/USDC LP" "soroswap_b" 3 740 3800 1600 9000 3000 "10000000"
$vEurSeedTx = Invoke-VaneCli $vEur "vane-deployer" @("deposit", $deployer, "3500000")
Route-Venues $vEur @($vEurSoroswap, $vEurSoroswapB)
Configure-Safeguards $vEur 1500
Write-Host "vEUR: $vEur | Seed TX: $vEurSeedTx"
}

Remove-Item -Path $rolesFile -ErrorAction SilentlyContinue

$envContent = @"
VITE_VANE_ROUTER_ID=$vXlm
VITE_VANE_ASSET_ID=$xlmSac
VITE_ADAPTER_BLEND_ID=$vXlmBlend
VITE_ADAPTER_DEFINDEX_ID=$vXlmDefindex
VITE_ADAPTER_SOROSWAP_ID=$vXlmSoroswap
VITE_ADAPTER_SOROSWAP_B_ID=$vXlmSoroswapB
VITE_ADAPTER_AQUARIUS_ID=$vXlmAquarius
VITE_VANE_USDC_ROUTER_ID=$vUsdc
VITE_VANE_USDC_ASSET_ID=$usdcSac
VITE_VANE_EUR_ROUTER_ID=$vEur
VITE_VANE_EUR_ASSET_ID=$eurSac
"@
Set-Content -Path (Join-Path $repoRoot "web\.env") -Value $envContent -Encoding utf8

$summary = [ordered]@{
  vUSDC = [ordered]@{
    routerId = $vUsdc
    seedTx = $vUsdcSeedTx
    blend = $vUsdcBlend
    blend_b = $vUsdcBlendB
  }
  vXLM = [ordered]@{
    routerId = $vXlm
    seedTx = $vXlmSeedTx
    blend = $vXlmBlend
    defindex = $vXlmDefindex
    soroswap = $vXlmSoroswap
    soroswap_b = $vXlmSoroswapB
    aquarius = $vXlmAquarius
  }
  vEUR = [ordered]@{
    routerId = $vEur
    seedTx = $vEurSeedTx
    soroswap = $vEurSoroswap
    soroswap_b = $vEurSoroswapB
  }
}
$summary | ConvertTo-Json -Depth 4 | Set-Content -Path $summaryPath -Encoding utf8
Write-Host "=== FRESH DEPLOYMENT COMPLETE ==="
$summary | ConvertTo-Json -Depth 4
