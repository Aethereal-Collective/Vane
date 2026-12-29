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

- `usdc` (`vUSDC`): `CAH4AATIQZSYNI7ATXS6NCEOEHAPQSW6IIJNS6FZCQXG3E5OQQ3GDZUU`
- `xlm` (`vXLM`): `CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB`
- `eur` (`vEUR`): `CBL3YRUWNB3QBPCCHP54NXXH73X37NNYSLWV6OUZFP2IYEBV7PO4FA7J`
