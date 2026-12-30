# Vane: DoraHacks BUIDL Submission

## Name
Vane

## One line
A Stellar yield vault that only puts your money where it has just proved it can get it back out.

## Links
- **App:** https://vane.aethereal.top
- **Code:** https://github.com/Aethereal-Collective/Vane
- **Main contract (vXLM, Stellar testnet):** https://stellar.expert/explorer/testnet/contract/CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3

## Description
Yield pages show an APY. They do not show whether you can leave. In a lending pool, withdrawals are paid from whatever has not been borrowed. On 22 February 2026 the YieldBlox pool on Blend was exploited, and in one transaction free USDC fell from 1,456,498 to 456,300.

Vane takes one XLM deposit and spreads it across Blend, DeFindex, Soroswap and Aquarius. Before a venue receives money, the contract deposits the exact amount, withdraws everything, measures what came back, and rolls it all back. A venue that returns less than 99% gets nothing. If a venue later breaks, depositors can still take their share of everything else.

## Rubric

### Working product (30)
- vXLM runs on Stellar testnet with real calls into Blend, DeFindex, Soroswap and Aquarius. Deposit, routing, withdrawal and exit test all work from the app.
- A judge can check it without a wallet: the homepage shows a live exit rehearsal for every venue, and the attack lab sends five calls to the live contract and shows the contract's own error.
- A keeper on our server checks every vault each 30 minutes and rebalances between approved venues, within the caps set in the contract.
- vUSDC also runs and lends on two Blend pools at their live rates. vEUR runs on two-asset pools, so the app labels it experimental.

| What happened | Transaction |
|---|---|
| 1,600 XLM deposit. The same transaction tests the exit and sends 560 XLM to DeFindex | [ac14b96a](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| 400 XLM deposit. The same transaction tests the exit and sends 320 XLM to Soroswap | [84cc51a7](https://stellar.expert/explorer/testnet/tx/84cc51a757c80752a148eae8da1e5cc8f73164ef819429e2a0d4c76fa746da35) |
| Rebalance: the allocator moves 150 XLM from Aquarius to Blend in one transaction | [5883f7e7](https://stellar.expert/explorer/testnet/tx/5883f7e742e4b541594c17508542c0c0feb3b3c55ee6682354578621b9726f03) |
| vUSDC rebalance by the keeper program: 11.39 USDC from the Blend pool paying 3.1% to the one paying 20.9% | [d5b5c705](https://stellar.expert/explorer/testnet/tx/d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7) |
| Venue refused in the live vEUR vault: 0.00% of 1.30 EURC came back, 99.00% required | [e9c8df6f](https://stellar.expert/explorer/testnet/tx/e9c8df6fef8bf986bcbe692d126639ce68a2b6035f5b5e3c439bb03942cfa9d2) |
| Venue refused: 99.70% came back, 99.80% required (separate test vault with a stricter floor) | [9326b343](https://stellar.expert/explorer/testnet/tx/9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530) |
| Withdrawal of 5 XLM | [33fcf70a](https://stellar.expert/explorer/testnet/tx/33fcf70a39977aae6ebcd6cda6148e45161b62c483e455c0117624afa78b5e4c) |
| Upgrade submitted, then revoked by the guardian | [4615e8d7](https://stellar.expert/explorer/testnet/tx/4615e8d78f84d883631d17ae22a75397d97f02f38082b40a22762d1b0689f850) |
| Post-quantum emergency pause | [47f822c2](https://stellar.expert/explorer/testnet/tx/47f822c2d629bc4e2ec607f5c818af58a33210c9c029e48ae92e0b31cc222326) |
| Partner sub-account deposit (CAP-84) | [d5ee7d46](https://stellar.expert/explorer/testnet/tx/d5ee7d4628dd1fa93e3c79b9ec3e94fb7d4630a040e25e3de38135380c42f052) |

### Innovation (25)
- **Exit rehearsal.** The adapter runs the full trip and then always fails, so Soroban rolls back every step. The recovered share travels back in the error code with a one-time number, so a venue cannot forge a pass.
- **No operator in the main path.** Each deposit tests and funds one venue in the same transaction. Morpho Vault V2 and Yearn V3 also send a deposit to one designated venue; Vane adds the exit test.
- **Degraded withdrawal.** A venue that stops answering is valued at zero for the person leaving, who states the minimum they accept. It cannot trap everyone else.
- Also used from Protocol 30: contract sub-accounts (CAP-84) and a post-quantum emergency pause (CAP-87).

### Market fit (25)
- **Main user:** an XLM holder who wants yield without checking pool utilization every day.
- **Second user:** a wallet that wants to offer that yield without writing its own risk checks. The SDK and the partner widget serve this case.
- **Against using DeFindex directly:** DeFindex is one of our venues. Its public docs do not describe an exit check before funding, a per-source cap in the contract, or a delay on manager actions. Vane adds these three.
- **Revenue:** 10% of gains above the high-water mark. No deposit, withdrawal or management fee.

### Code quality (20)
- 164 contract tests. 23 of 23 injected faults are caught, and a fault that does not compile does not count.
- 33 live testnet checks with exact error codes, including an exit rehearsal of every venue, and a 33-check verifier that needs no keys.
- 16 browser checks with the real Varial wallet extension, plus 149 with a scripted test signer. All use real testnet transactions.
- `scripts/replay_yieldblox.mjs` rebuilds the February exploit from mainnet ledger data, so our numbers can be checked.

## What the replay shows
With the limits vXLM uses for Blend, the USDC cap would have gone from 10.7% to 0%. If the debt were never repaid, a direct USDC lender loses 13.4% and the vault at most 2.7%. In the XLM pool the figures are 52.8% and 10.6%. Vane would not have prevented the exploit, and its XLM cap would have stayed at 20%.

## Limits
- Testnet only, not audited. The deposits in the current vaults come from us and from our tests.
- A rehearsal describes the present moment. It does not stop later price moves or impermanent loss.
- LP positions are priced from the pool itself, without an oracle. A large trade can push that price for a moment and profit from it. This must be solved before mainnet.
- Our own reviews found contract bugs. The vaults were redeployed on 30 December with every fix, and the spec lists them.
- Only Blend's rate is read live. Other rates are curator estimates and are labelled that way in the app.
- Each deposit funds one venue. A large one can leave extra cash until the next deposit or an allocator call.
- Aquarius is too heavy to test inside a deposit, so the allocator funds it. A withdrawal that empties it together with the other venues must be split.

## Demo video (about 2:30)
1. The question: a yield page shows the APY, not whether you can leave. The February numbers.
2. The live exit test on vXLM.
3. A real pool refused by the live vEUR vault, with its transaction.
4. The attack lab: five attacks refused, including our own key switching off the exit test.
5. A real 500 XLM deposit with the Varial wallet, then the transaction on Stellar Expert.
6. A real withdrawal.
7. V, the agent, then the partner widget and the limits: testnet, not audited.
