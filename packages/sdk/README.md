# @vane/sdk

TypeScript SDK for integrating Vane isolated yield vaults (`vUSDC`, `vXLM`, `vEUR`) and Partner Gateway attribution on Stellar Protocol 30.

## Quickstart

```ts
import { VaneClient, VANE_TESTNET_VAULTS, buildVaneWidgetUrl } from "@vane/sdk";

const client = new VaneClient({
  network: "testnet",
  routerId: VANE_TESTNET_VAULTS.usdc.routerId,
  partnerId: 1042,
});

const previewShares = await client.previewDeposit(100_0000000n);
const xdr = await client.buildDepositWithPartnerTx({
  user: "G...",
  amountStroops: 100_0000000n,
  slippageBps: 50,
});
```

## Live Vault Presets (`VANE_TESTNET_VAULTS`)

- `usdc` (`vUSDC`): `CA5DFCQON7C7CW2FOWZPM7W2O2QI3WJINJCJTNEPZFH4GO5OECWZAWD5`
- `xlm` (`vXLM`): `CCLHPNNCH4PPMSI2IHZWRSTBT6PVUVIJA7QDWWUVZV3GBOD5KOQLNVSQ`
- `eur` (`vEUR`): `CDMKDXO3XEFIR3FPZ6F6JAP3DSQ7OEGF3QE4B5VFTA7K5766GF62HUS4`
