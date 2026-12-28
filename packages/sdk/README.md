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

- `usdc` (`vUSDC`): `CBO7VMBKABTWXAGGUMLTOMU4PQT4YDTUGY5VPX4FL4IIZENRXIGTDDBV`
- `xlm` (`vXLM`): `CCFYXGQ6IT35R4JQRR2F4UNFCAQ75N5HN3YSPQT33T7VRTGLBLKMMQZL`
- `eur` (`vEUR`): `CB23G4MHK6DNZDZSUEIAT3KPP4BDAIK6GY5SIZORSIDKJN3WHQZCFZFH`
