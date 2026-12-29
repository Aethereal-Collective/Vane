# Vane

**Vane only puts your money where it has just proved it can get it back out.**

Vane is a yield vault on Stellar. You deposit XLM once and the vault spreads it across lending pools and vaults such as Blend and DeFindex. Before any venue receives money, the contract rehearses the whole trip on-chain: deposit, full withdrawal, measure what came back, undo everything. A venue that returns less than 99% gets nothing.

- **App:** https://vane.aethereal.top (Stellar testnet)
- **Main vault:** vXLM [`CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN`](https://stellar.expert/explorer/testnet/contract/CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN)
- **Status:** testnet, not audited, no confirmed outside depositors yet

## The problem

A yield page shows an APY. It does not show whether you can leave. In a lending pool, withdrawals are paid from whatever has not been borrowed, so a deposit can look healthy and still be stuck.

On 22 February 2026 the YieldBlox pool on Blend was exploited. In one transaction, free USDC in the pool fell from 1,456,498 to 456,300 and utilization went from 80.54% to 93.90%. Two minutes later the XLM reserve lost 61,249,283 XLM. Anyone with a larger position than what remained could no longer leave in full.

Vane is for XLM holders who want yield without watching pool utilization every day, and for wallets that want to offer that yield without writing their own risk checks.

## How it works

1. **Deposit.** Your XLM goes into the vault and you receive vXLM shares. New money waits as cash.
2. **Rehearse.** The allocator asks to fund one venue. The router calls `rehearse_exit` on it, which deposits the amount, withdraws everything, measures the result, then always fails so that every step is rolled back.
3. **Fund or refuse.** At 99% or more, the money goes in, up to that venue's cap. Below that, the vault emits `ExitRefused` and keeps the cash.
4. **Leave.** Withdrawals are paid from cash first, then from venues. If one venue breaks completely, `withdraw_degraded` still lets you take your share of everything else.

Each rehearsal carries a one-time random number, so a venue cannot return a made-up passing score.

Limits set after launch only tighten quickly. Raising a cap, a fee or the upgrade hash waits 24 hours, and once the timelock is on the exit floor can only be lowered by such an upgrade. This applies to the key holders too.

## See it in one minute, no wallet

1. Open https://vane.aethereal.top and scroll to **We test the way out before your money goes in**. The table is a live rehearsal of every venue in the vault.
2. Open the **Safety controls** tab and press **Run Live On-Chain Attack Lab**. Five calls go to the live vXLM contract, including the owner doubling the fee and the curator switching off the exit test. Each result shows the contract's own error.

From a terminal, with Node 24 and `npm install` done in `web/`:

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
| **vXLM** | [`CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN`](https://stellar.expert/explorer/testnet/contract/CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN) | Blend, DeFindex, Soroswap x2, Aquarius | Main product |
| vUSDC | [`CAH227FQWVDI7EN3EHKSWIUZOCLMBL5TSSKO56HVL7FUXFHWGDSGLYBK`](https://stellar.expert/explorer/testnet/contract/CAH227FQWVDI7EN3EHKSWIUZOCLMBL5TSSKO56HVL7FUXFHWGDSGLYBK) | Soroswap x2 | Experimental |
| vEUR | [`CDOC25GNRO5ONUVQSWCFXMJKDTTITTOZBKYEA2DWYYBTVR7QSTSBHW6U`](https://stellar.expert/explorer/testnet/contract/CDOC25GNRO5ONUVQSWCFXMJKDTTITTOZBKYEA2DWYYBTVR7QSTSBHW6U) | Soroswap x2 | Experimental |

vUSDC and vEUR hold two-asset pools only. If the other asset falls, you can get back less than you put in. In an earlier deployment one of these positions lost 39% of its deposit while still displaying a 7.4% APY, which is why they carry the highest risk tier and a warning in the app.

Transactions you can check:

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

## Tests

| Suite | Command | Result |
|---|---|---|
| Contracts | `cd contracts && cargo test` | 134/134 |
| Injected faults | `cd web && node ../scripts/mutation_test.mjs` | 17/17 caught |
| Live testnet checks | `node scripts/uat_live_testnet.mjs` | 32/32 |
| Zero-key verifier | `node scripts/verify_testnet_readonly.mjs` | 33/33 |
| Browser, real transactions | `scripts/e2e_*.mjs` | 128/128 against the live app |
| Web units | `cd web && npm test` | 59/59 |

An injected fault counts as caught only when a test fails. A mutant that does not compile stops the run.

## Limits

- **Not audited.** Do not use it with real money.
- **A rehearsal describes this moment.** It does not stop a price from moving later, and it does not remove impermanent loss in two-asset pools.
- **Full size or nothing.** The rehearsal withdraws the whole position at once. A pool that could pay half scores zero.
- **Only Blend's rate is read live.** Rates for the other venues are curator estimates and the app labels them that way. It also shows the actual gain or loss of each position.
- **One venue per transaction.** Rehearsing several exceeds Soroban's compute budget, so new deposits sit in cash until the allocator routes them.
- **LP adapters have no price oracle set** on testnet. Slippage limits protect trades, but not a slow drift in value.
- **The post-quantum pause is a demonstration.** Its private key was created for the test and then discarded. The guardian's normal key is the one in use.
- **No confirmed outside depositors yet.** The deposits in the current vaults come from us and from our tests.

## Repository

| Path | Contents |
|---|---|
| `contracts/` | Router, five adapters, zapper (Rust, `soroban-sdk` 30) |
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
