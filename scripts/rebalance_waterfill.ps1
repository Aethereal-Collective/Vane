# Rebalance Vane Router on Stellar Testnet to Water-Filling Institutional Weights
$ErrorActionPreference = "Stop"

$stellar = Join-Path $env:USERPROFILE ".cargo\bin\stellar.exe"
$routerId = "CCEZTNCWV2TWKU6OB67KUKTL3JCJSECBQPDTGKSXRHCJ6P3MAKC3UFZO"

$blendId    = "CD75N7ECITUHWGOH6AXOCQD7PYZT72AC4RYK6I5TAZI5BINLHWTOHTJR"
$defindexId = "CBAHHDHC5EZV6NKDBNTN23NJDBUZXH2FXZJJZB3LO5QZ4CWMZDYZEZWI"
$spectraId  = "CBYA7KS5HYJFT3DBYTACRTGEBKIIE3DAYC4XEBIUQJXMYIKPUB43P6W6"
$curveId    = "CDQUUHAHX4OEG5Y53VC63UU2CMYXL37VHOJQZRP7KY2EWAD6TSY7YACQ"
$templarId  = "CCYGNMNHRFBOY36FGKMRLPLALUKLBSBO2SWYUS65GDAFZVCGRJ4IYLI7"
$xoxnoId    = "CD7RAYTVTPRV6X2MSWIXKYBFUFKBILFLKURY4TS4CSTH5TQFU457YBSV"
$aquariusId = "CC237EM7VBAXER3SZD4F63SWRDZUUZH46I3TDN5WZ7MO3BJNZH5G4XB4"
$soroswapId = "CATU6VGB5OO46KVN6LDTVFPIZCFVHSGQ3UZIXRECAWGC4C3BZKPZTFNI"
$zenexId    = "CCQICPPCANNOOBJSPLAGTX6KUERNBXBYWHMUPBWBEYACIGEIFCCW4XWY"
$axisId     = "CDKTKYBHR346QAQTQI2FCCJF6UC6UHC6EMAXETKHHLMF37CXY7ZHHHCU"

Write-Host "=== 1. Executing Water-Filling Rebalances on Testnet ==="
$moves = @(
  @{ from=$templarId; to=$defindexId; amt="1950000000"; label="Templar -> DeFindex ($195)" },
  @{ from=$templarId; to=$curveId;    amt="2000000000"; label="Templar -> Curve ($200)" },
  @{ from=$templarId; to=$xoxnoId;    amt="2500000000"; label="Templar -> XOXNO ($250)" },
  @{ from=$templarId; to=$blendId;    amt="550000000";  label="Templar -> Blend ($55)" },
  @{ from=$templarId; to=$aquariusId; amt="350000000";  label="Templar -> Aquarius ($35)" },
  @{ from=$zenexId;   to=$aquariusId; amt="1100000000"; label="Zenex -> Aquarius ($110)" },
  @{ from=$zenexId;   to=$soroswapId; amt="1800000000"; label="Zenex -> Soroswap ($180)" },
  @{ from=$zenexId;   to=$axisId;     amt="425000000";  label="Zenex -> AXIS ($42.50)" },
  @{ from=$spectraId; to=$axisId;     amt="350000000";  label="Spectra -> AXIS ($35)" }
)

foreach ($m in $moves) {
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- rebalance --from_adapter $m.from --to_adapter $m.to --amount $m.amt | Out-Null
  Write-Host "Rebalanced: $($m.label)"
}

Write-Host "=== 2. Tightening Institutional Risk Caps ==="
$caps = @(
  @{ id=$blendId;    alloc=2500; abs="250000000000"; label="Blend 25%" },
  @{ id=$templarId;  alloc=2000; abs="200000000000"; label="Templar 20%" },
  @{ id=$curveId;    alloc=2000; abs="200000000000"; label="Curve 20%" },
  @{ id=$xoxnoId;    alloc=1500; abs="150000000000"; label="XOXNO 15%" },
  @{ id=$defindexId; alloc=1500; abs="150000000000"; label="DeFindex 15%" },
  @{ id=$spectraId;  alloc=1200; abs="120000000000"; label="Spectra 12%" },
  @{ id=$soroswapId; alloc=1200; abs="120000000000"; label="Soroswap 12%" },
  @{ id=$aquariusId; alloc=1200; abs="120000000000"; label="Aquarius 12%" },
  @{ id=$zenexId;    alloc=600;  abs="60000000000";  label="Zenex 6%" },
  @{ id=$axisId;     alloc=500;  abs="50000000000";  label="AXIS 5%" }
)

foreach ($c in $caps) {
  & $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- set_adapter_caps --adapter $c.id --max_allocation_bps $c.alloc --max_absolute_cap $c.abs --status 0 | Out-Null
  Write-Host "Cap set: $($c.label)"
}

Write-Host "=== 3. Final On-Chain State & Metrics ==="
& $stellar contract invoke --id $routerId --source vane-deployer --network testnet -- get_vault_state
foreach ($c in $caps) {
  & $stellar contract invoke --id $c.id --source vane-deployer --network testnet -- metrics
}
