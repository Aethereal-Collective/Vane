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

- `usdc` (`vUSDC`): `CAH227FQWVDI7EN3EHKSWIUZOCLMBL5TSSKO56HVL7FUXFHWGDSGLYBK`
- `xlm` (`vXLM`): `CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN`
- `eur` (`vEUR`): `CDOC25GNRO5ONUVQSWCFXMJKDTTITTOZBKYEA2DWYYBTVR7QSTSBHW6U`
