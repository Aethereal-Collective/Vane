# @vane/sdk

TypeScript SDK for integrating Vane USDC Yield Vault (`vUSDC`) and Partner Gateway attribution on Stellar Soroban.

## Quickstart

```ts
import { VaneClient, buildVaneWidgetUrl } from "@vane/sdk";

const client = new VaneClient({
  network: "testnet",
  routerId: "CCSONVVM4CP2762BDYWJIBLOJV2DM7SGCNWW6Z3UVNFQ6OWUDF4ZOG6B",
  partnerId: 1042,
});

const previewShares = await client.previewDeposit(100_0000000n);
const xdr = await client.buildDepositWithPartnerTx({
  user: "G...",
  amountStroops: 100_0000000n,
  slippageBps: 50,
});
```
