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

- `usdc` (`vUSDC`): `CDUXFVG6XYDDVXXYJDMWICJEKPJZ3RXPKCWE444AD7W6KD4F6E2ZCRBY`
- `xlm` (`vXLM`): `CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`
- `eur` (`vEUR`): `CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT`
