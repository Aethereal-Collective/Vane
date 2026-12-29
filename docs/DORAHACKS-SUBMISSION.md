# Vane: DoraHacks BUIDL Submission

## Name
Vane

## One line
A Stellar yield vault that only puts your money where it has just proved it can get it back out.

## Links
- **App:** https://vane.aethereal.top
- **Code:** https://github.com/Aethereal-Collective/Vane
- **Main contract (vXLM, Stellar testnet):** https://stellar.expert/explorer/testnet/contract/CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN

## Description
Yield pages show an APY. They do not show whether you can leave. In a lending pool, withdrawals are paid from whatever has not been borrowed. On 22 February 2026 the YieldBlox pool on Blend was exploited, and in one transaction free USDC fell from 1,456,498 to 456,300.

Vane takes one XLM deposit and spreads it across Blend, DeFindex, Soroswap and Aquarius. Before a venue receives money, the contract deposits the exact amount, withdraws everything, measures what came back, and rolls it all back. A venue that returns less than 99% gets nothing. If a venue later breaks, depositors can still take their share of everything else.

## Rubric

### Working product (30)
- vXLM runs on Stellar testnet with real calls into Blend, DeFindex, Soroswap and Aquarius. Deposit, routing, withdrawal and exit test all work from the app.
- A judge can check it without a wallet: the homepage shows a live exit rehearsal for every venue, and the attack lab sends five calls to the live contract and shows the contract's own error.
- vUSDC and vEUR also run, and the app labels them experimental because their venues are two-asset pools.

| What happened | Transaction |
|---|---|
| 1,600 XLM deposit into vXLM | [b9ae55b3](https://stellar.expert/explorer/testnet/tx/b9ae55b335daa6831219564e2088c0a62e9104c4cb904a7fb0debceee57900e1) |
| Exit rehearsed, then 700 XLM sent to DeFindex | [fcd41d73](https://stellar.expert/explorer/testnet/tx/fcd41d73917ef67586cc481c34b07a99b447a33610a6b86c443c96f07d883fad) |
| Exit rehearsed, then 116 XLM sent to Blend (cap already reduced by high utilization) | [abfcddc9](https://stellar.expert/explorer/testnet/tx/abfcddc9107b5f8807b500c50486f28417007cda562c33c959e82d065d4c236f) |
| Venue refused: 99.70% came back, 99.80% required (separate test vault with a stricter floor) | [9326b343](https://stellar.expert/explorer/testnet/tx/9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530) |
| Withdrawal of 5 XLM | [563f1672](https://stellar.expert/explorer/testnet/tx/563f1672032e9fd237a09431d493e44107fa30319a02210a4f9ecfc0e640c462) |
| Upgrade submitted, then revoked by the guardian | [1258a997](https://stellar.expert/explorer/testnet/tx/1258a997bd23fbd9e7b3fb193dab524e00d365ec4ae1e3f500e6decb54069297) |
| Post-quantum emergency pause | [64192fde](https://stellar.expert/explorer/testnet/tx/64192fde7419d06b51c7f3b045dbd708a378a33b9936a206a9f304a683a729f2) |
| Partner sub-account deposit (CAP-84) | [f7bd01cc](https://stellar.expert/explorer/testnet/tx/f7bd01ccbb97131a4d7c51f6faaea1865fb1aa3f02f134ed472b3746c2a6f6b0) |

### Innovation (25)
- **Exit rehearsal.** The adapter runs the full trip and then always fails, so Soroban rolls back every step. The recovered share travels back in the error code with a one-time number, so a venue cannot forge a pass.
- **Degraded withdrawal.** A venue that stops answering is valued at zero for the person leaving, who states the minimum they accept. It cannot trap everyone else.
- Also used from Protocol 30: contract sub-accounts (CAP-84) and a post-quantum emergency pause (CAP-87).

### Market fit (25)
- **Main user:** an XLM holder who wants yield without checking pool utilization every day.
- **Second user:** a wallet that wants to offer that yield without writing its own risk checks. The SDK and the partner widget serve this case.
- **Against using DeFindex directly:** DeFindex is one of our venues. Its public docs do not describe an exit check before funding, a per-source cap in the contract, or a delay on manager actions. Vane adds these three.
- **Revenue:** 10% of gains above the high-water mark. No deposit, withdrawal or management fee.

### Code quality (20)
- 134 contract tests. 17 of 17 injected faults are caught, and a fault that does not compile does not count.
- 32 live testnet checks with exact error codes, including an exit rehearsal of every venue, and a 33-check verifier that needs no keys.
- 128 browser checks against the live app, with real testnet transactions.
- `scripts/replay_yieldblox.mjs` rebuilds the February exploit from mainnet ledger data, so our numbers can be checked.

## What the replay shows
With the limits vXLM uses for Blend, the USDC cap would have gone from 10.7% to 0%. If the debt were never repaid, a direct USDC lender loses 13.4% and the vault at most 2.7%. In the XLM pool the figures are 52.8% and 10.6%. Vane would not have prevented the exploit, and its XLM cap would have stayed at 20%.

## Limits
- Testnet only, not audited. The deposits in the current vaults come from us and from our tests.
- A rehearsal describes the present moment. It does not stop later price moves or impermanent loss.
- Only Blend's rate is read live. Other rates are curator estimates and are labelled that way in the app.
- New deposits wait in cash until the allocator routes them, one venue per transaction.

## Demo video script (under 2 minutes)
1. **0:00 to 0:20.** The question: "You see 8%. Can you get out?" Show the February numbers.
2. **0:20 to 0:50.** Homepage exit test on live vXLM. Point at one row: what the vault holds there and what comes back today.
3. **0:50 to 1:20.** Deposit XLM, then the allocator funds one venue. Open the transaction on Stellar Expert.
4. **1:20 to 1:40.** Attack lab: the curator key tries to switch off the exit test and gets `#19`.
5. **1:40 to 1:55.** Limits, said plainly: testnet, not audited, no confirmed outside depositors yet.
