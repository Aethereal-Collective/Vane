# Vane

**Vane only puts your money where it has just proved it can get it back out.**

Vane is a yield vault on Stellar. You deposit XLM once and the vault spreads it across lending pools and vaults such as Blend and DeFindex. Before any venue receives money, the contract rehearses the whole trip on-chain: deposit, full withdrawal, measure what came back, undo everything. A venue that returns less than 99% gets nothing.

- **App:** https://vane.aethereal.top (Stellar testnet)
- **Main vault:** vXLM [`CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`](https://stellar.expert/explorer/testnet/contract/CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3)
- **Status:** testnet, not audited, no confirmed outside depositors yet

## The problem

A yield page shows an APY. It does not show whether you can leave. In a lending pool, withdrawals are paid from whatever has not been borrowed, so a deposit can look healthy and still be stuck.

On 22 February 2026 the YieldBlox pool on Blend was exploited. In one transaction, free USDC in the pool fell from 1,456,498 to 456,300 and utilization went from 80.54% to 93.90%. Two minutes later the XLM reserve lost 61,249,283 XLM. Anyone with a larger position than what remained could no longer leave in full.

Vane is for XLM holders who want yield without watching pool utilization every day, and for wallets that want to offer that yield without writing their own risk checks.

## How it works

1. **Deposit.** Your XLM goes into the vault and you receive vXLM shares. In the same transaction the vault picks the venue with the most room under its cap, from the curator's deposit queue. No operator is needed.
2. **Rehearse.** Before sending anything, the router calls `rehearse_exit` on that venue, which deposits the amount, withdraws everything, measures the result, then always fails so that every step is rolled back.
3. **Fund or refuse.** At 99% or more, the money goes in, up to that venue's cap. Below that, the vault emits `ExitRefused`, keeps the cash, and skips that venue for an hour so the next deposit can fund another one. Your deposit succeeds either way.
4. **Rebalance.** A keeper on our server checks every vault each 30 minutes and moves money when another approved venue is worth it. It cannot add a venue or go past a cap.
5. **Leave.** Withdrawals are paid from cash first, then from venues. If one venue breaks completely, `withdraw_degraded` still lets you take your share of everything else.

Each rehearsal carries a one-time random number, so a venue cannot return a made-up passing score.

Limits set after launch only tighten quickly. Raising a cap, a fee or the upgrade hash waits 24 hours, and once the timelock is on the exit floor can only be lowered by such an upgrade. This applies to the key holders too.

## See it in one minute, no wallet

1. Open https://vane.aethereal.top and scroll to **We test the way out before your money goes in**. The table is a live rehearsal of every venue in the vault.
2. Open the **Safety controls** tab and press **Run Live On-Chain Attack Lab**. Five calls go to the live vXLM contract, including the owner doubling the fee and the curator switching off the exit test. Each result shows the contract's own error.

From a terminal, with Node 22 and `npm install` done in `web/`:

```bash
node scripts/uat_live_testnet.mjs      # rehearses every funded venue, checks exact error codes
node scripts/replay_yieldblox.mjs      # replays the February exploit from mainnet ledger data
```

## What the February replay shows

The script reads the two exploit transactions from mainnet and applies the limits vXLM uses for Blend (20% cap, 90% utilization ceiling).

| Reserve | Utilization | Free liquidity | Vane's cap for the pool | If the debt is never repaid |
|---|---|---|---|---|
| USDC | 80.54% to 93.90% | 1,456,498 to 456,300 | 10.7% to 0% | Direct lender loses 13.4%, vault at most 2.7% |
| XLM | 7.15% to 59.97% | 107,660,458 to 46,411,179 | 20% to 20% | Direct lender loses 52.8%, vault at most 10.6% |

Vane would not have prevented this exploit. It would have closed the USDC pool to new money, and the cap would have limited how much of the vault was exposed. The XLM pool would have stayed open, because utilization alone did not look alarming.

## Compared with using DeFindex directly

DeFindex is one of Vane's venues. It is a good base for building a vault. Vane adds rules about where money may go.

| | DeFindex vault | Vane vault |
|---|---|---|
| Several yield sources | Yes, chosen at creation | Yes, across protocols, each behind an adapter |
| Exit checked before funding | Not in its docs | Rehearsed on-chain, 99% floor |
| Per-source cap in the contract | Not in its docs | Yes, and it shrinks as utilization rises |
| Delay on fee, cap and upgrade changes | Not in its docs | 24 hours |
| Emergency unwind of one source | Yes (`rescue`) | Yes |
| Fee | On gains, up to 90% | 10% above the high-water mark, 20% maximum |

DeFindex column: [public docs](https://docs.defindex.io), read December 2026.

## Live on Stellar testnet

| Vault | Router | Venues | Status |
|---|---|---|---|
| **vXLM** | [`CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`](https://stellar.expert/explorer/testnet/contract/CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3) | Blend, DeFindex, Soroswap x2, Aquarius | Main product |
| vUSDC | [`CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2`](https://stellar.expert/explorer/testnet/contract/CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2) | Blend x2 | Lending only |
| vEUR | [`CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT`](https://stellar.expert/explorer/testnet/contract/CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT) | Soroswap x2 | Experimental |

vUSDC lends on two Blend pools. It takes the testnet USDC that Blend issues, because the testnet pools that accept Circle's USDC pay close to 0%.

vEUR holds two-asset pools only. If the other asset falls, you can get back less than you put in. In an earlier deployment one of these positions lost 39% of its deposit while still displaying a 7.4% APY, which is why vEUR carries the highest risk tier and a warning in the app.

Transactions you can check:

| What happened | Transaction |
|---|---|
| 1,600 XLM deposit. The same transaction tests the exit and sends 560 XLM to DeFindex | [ac14b96a](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| 400 XLM deposit. The same transaction tests the exit and sends 320 XLM to Soroswap | [84cc51a7](https://stellar.expert/explorer/testnet/tx/84cc51a757c80752a148eae8da1e5cc8f73164ef819429e2a0d4c76fa746da35) |
| Rebalance: the allocator moves 150 XLM from Aquarius to Blend in one transaction | [5883f7e7](https://stellar.expert/explorer/testnet/tx/5883f7e742e4b541594c17508542c0c0feb3b3c55ee6682354578621b9726f03) |
| vUSDC rebalance by the keeper program: 11.39 USDC from the Blend pool paying 3.1% to the one paying 20.9% | [d5b5c705](https://stellar.expert/explorer/testnet/tx/d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7) |
| Venue refused: 99.70% came back, 99.80% required (separate test vault with a stricter floor) | [9326b343](https://stellar.expert/explorer/testnet/tx/9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530) |
| Withdrawal of 5 XLM | [33fcf70a](https://stellar.expert/explorer/testnet/tx/33fcf70a39977aae6ebcd6cda6148e45161b62c483e455c0117624afa78b5e4c) |
| Upgrade submitted, then revoked by the guardian | [4615e8d7](https://stellar.expert/explorer/testnet/tx/4615e8d78f84d883631d17ae22a75397d97f02f38082b40a22762d1b0689f850) |
| Post-quantum emergency pause | [47f822c2](https://stellar.expert/explorer/testnet/tx/47f822c2d629bc4e2ec607f5c818af58a33210c9c029e48ae92e0b31cc222326) |
| Partner sub-account deposit (CAP-84) | [d5ee7d46](https://stellar.expert/explorer/testnet/tx/d5ee7d4628dd1fa93e3c79b9ec3e94fb7d4630a040e25e3de38135380c42f052) |

## Tests

| Suite | Command | Result |
|---|---|---|
| Contracts | `cd contracts && cargo test` | 164/164 |
| Injected faults | `cd web && node ../scripts/mutation_test.mjs` | 23/23 caught |
| Live testnet checks | `node scripts/uat_live_testnet.mjs` | 33/33 |
| Zero-key verifier | `node scripts/verify_testnet_readonly.mjs` | 33/33 |
| Browser, real Varial extension | `scripts/e2e_real_wallet.mjs` | 15/15 against the live app |
| Browser, scripted test signer | other `scripts/e2e_*.mjs`, `scripts/test_agent_exhaustive.mjs` | 149/149 against the live app, 7/7 on a disposable vault |
| Web units | `cd web && npm test` | 83/83 |

The browser suites need Playwright once: `cd web && npm install --no-save playwright && npx playwright install chromium`. The Varial suite also needs `VARIAL_DIR` set to an unpacked copy of the extension.

An injected fault counts as caught only when a test fails. A mutant that does not compile stops the run.

## Limits

- **Not audited.** Do not use it with real money.
- **A rehearsal describes this moment.** It does not stop a price from moving later, and it does not remove impermanent loss in two-asset pools.
- **Full size or nothing.** The rehearsal withdraws the whole position at once. A pool that could pay half scores zero.
- **Only Blend's rate is read live.** Rates for the other venues are curator estimates and the app labels them that way. It also shows the actual gain or loss of each position.
- **One venue per deposit.** A large deposit can leave extra cash in the vault until the next deposit, or until the allocator routes it.
- **Very large withdrawals need several steps.** Aquarius is the heaviest venue, so it is emptied last. A withdrawal large enough to empty the other venues and Aquarius together does not fit one Stellar transaction and must be split.
- **Aquarius is not funded automatically.** Testing its exit inside a deposit does not fit either, so the curator leaves it out of the deposit queue and the allocator funds it.
- **LP positions are priced from the pool itself.** No price oracle is set on testnet. Someone with enough capital can push a pool's price, deposit cheaply, and push it back. In a mock test with 40% of a vault in one pool, this earned the attacker 305 on a 50,000 deposit and cost the other depositor 375 of 10,000. The 5% price anchor limits one round but does not stop it. Slippage limits do not help, because they are measured against the same pushed price. This must be solved before mainnet.
- **The live vaults run the reviewed code.** Our own reviews of 29 December found the bugs [listed in the spec](docs/SPEC.md#4-contract-review-29-december-2026). The vaults were redeployed on 30 December with every fix. This was our review, not an outside audit.
- **The post-quantum pause is a demonstration.** Its private key was created for the test and then discarded. The guardian's normal key is the one in use.
- **No confirmed outside depositors yet.** The deposits in the current vaults come from us and from our tests.

## Repository

| Path | Contents |
|---|---|
| `contracts/` | Router, four venue adapters, a reference adapter, zapper (Rust, `soroban-sdk` 30) |
| `web/` | App, public API and MCP endpoint |
| `packages/` | SDK, operator CLI, MCP connector |
| `services/` | Keeper and indexer |
| `scripts/` | Deployment, live checks, exploit replay |
| `docs/` | [Spec](docs/SPEC.md), [decisions](docs/ADR.md), [test matrix](docs/UAT.md), [runbook](docs/INCIDENT-RUNBOOK.md) |

Also included: a post-quantum emergency pause (`ML-DSA-65`, CAP-87), partner sub-accounts (CAP-84), an MCP server with 14 tools, a chat assistant, and balances shown in 166 currencies.

## Build

```bash
cd contracts && cargo test && stellar contract build
cd web && npm install && npm test && npm run build
```

Security policy and threat model: [SECURITY.md](SECURITY.md).
