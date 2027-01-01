# Vane

**Yield on your XLM, without having to choose or watch the pools yourself.**

You deposit XLM once. Vane spreads it across Blend v2.1, DeFindex, Soroswap and Aquarius. Every 30 minutes a keeper compares the approved pools on yield and risk, and moves money when another one is clearly better.

The contract sets the limits: each pool has a cap, and a pool gets money only after it passes an exit test. The contract deposits, withdraws everything, counts what came back and undoes it all. A pool that returns less than 99% gets nothing.

- **App:** https://vane.aethereal.top (Stellar testnet, no wallet needed to look around)
- **Demo video (2:31):** https://youtu.be/T2kxWzxe5kQ
- **Main vault, vXLM:** [`CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`](https://stellar.expert/explorer/testnet/contract/CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3)
- **Status:** testnet, not audited, no confirmed outside depositors yet
- **Stack:** Stellar Protocol 30 (`soroban-sdk` 30), Blend v2.1, CAP-87 post-quantum pause, CAP-84 partner sub-accounts, MCP and x402 API

![The live exit test. One Soroswap pool was refused because nothing came back.](docs/images/exit-test.png)

The test has already refused a real Soroswap pool in our live vEUR vault: the test recovered 0.00%, so the contract sent it nothing. [See one refusal on Stellar Expert](https://stellar.expert/explorer/testnet/tx/e9c8df6fef8bf986bcbe692d126639ce68a2b6035f5b5e3c439bb03942cfa9d2).

## The problem

To earn yield on XLM you have to pick a pool, judge how risky it is, and keep checking, because rates and risks change. Most people do not have time for that.

The APY does not help much with the risk part. It does not show whether you can leave: in a lending pool, withdrawals are paid from whatever has not been borrowed, so a deposit can look healthy and still be stuck. On 22 February 2026 the YieldBlox pool on Blend was exploited. In one transaction, free USDC in the pool fell from 1,456,498 to 456,300. Anyone with a larger position than what remained could no longer leave in full.

Vane does that work for two groups: XLM holders who want yield without the daily checking, and wallets that want to offer it without writing their own risk checks.

## What is new

Yield vaults already exist, on Stellar and on other chains. We have not found another one that makes the contract prove it can withdraw before it funds a pool.

- **The exit test runs inside the contract.** It deposits, withdraws everything, counts what came back, and undoes it all. Nobody has to trust our server.
- **It has already refused a real pool.** In our live vEUR vault, 0.00% came back from a Soroswap pool, so the contract sent it nothing.
- **Compared with using DeFindex directly:** its public docs do not describe an exit test before funding, a cap per pool in the contract, or a delay on manager actions. Vane has all three, and uses DeFindex as one of its pools.

## How it works

```mermaid
flowchart LR
  U[You deposit XLM] --> V[Vane vault]
  V --> R{Rehearse the exit}
  R -->|99% or more comes back| F[Fund the pool, up to its cap]
  R -->|Less than 99%| C[Refuse it, money stays in cash]
  F --> P[Blend v2.1, DeFindex, Soroswap, Aquarius]
  C --> W[Withdraw any time]
  P --> W
```

1. **Deposit.** You receive vXLM shares. If a pool has room under its cap, the same transaction tests its exit and funds it. Otherwise the money waits in cash.
2. **Rehearse.** The adapter runs the full trip and then always fails, so Soroban rolls back every step. A one-time random number stops a pool from returning a made-up passing score.
3. **Rebalance.** A keeper on our server checks every vault each 30 minutes. It ranks the approved pools by yield, marks down the riskier and busier ones, and moves money when the gain is large enough. It cannot add a pool or go past a cap.
4. **Leave.** Withdrawals are paid from cash first, then from the pools. If a pool breaks completely, `withdraw_degraded` still lets you take your share of everything else.

Four separate keys run the vault. Raising a cap or a fee, or upgrading the contract, waits 24 hours. Cutting a cap takes effect at once.

## Check it yourself in one minute

1. Open the [app](https://vane.aethereal.top) and scroll to **We test the way out before your money goes in**. The table is a live rehearsal. Choose vEUR at the top of the page to see the refused pool.
2. Open **Safety controls** and press **Run Live On-Chain Attack Lab**. It simulates five attacks against the live contract, two of which are the owner doubling the fee and the curator switching off the exit test. Each result shows the contract's own error.

![Five attacks refused by the live contract](docs/images/attack-lab.png)

| What happened | Transaction |
|---|---|
| Venue refused in the live vEUR vault: 0.00% of 1.30 EURC came back, 99.00% required | [e9c8df6f](https://stellar.expert/explorer/testnet/tx/e9c8df6fef8bf986bcbe692d126639ce68a2b6035f5b5e3c439bb03942cfa9d2) |
| 1,600 XLM deposit. The same transaction tests the exit and sends 560 XLM to DeFindex | [ac14b96a](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| vUSDC rebalance by the keeper program: 11.39 USDC from the Blend pool paying 3.1% to the one paying 20.9% | [d5b5c705](https://stellar.expert/explorer/testnet/tx/d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7) |
| Upgrade submitted, then revoked by the guardian | [4615e8d7](https://stellar.expert/explorer/testnet/tx/4615e8d78f84d883631d17ae22a75397d97f02f38082b40a22762d1b0689f850) |

[All transactions, the February exploit replay and a comparison with DeFindex](docs/EVIDENCE.md)

## Vaults

| Vault | Where the money goes | Status |
|---|---|---|
| **vXLM** | Blend v2.1, DeFindex, Soroswap x2, Aquarius | Main product |
| [vUSDC](https://stellar.expert/explorer/testnet/contract/CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2) | Blend v2.1 and Blend TestnetV2 pools, lending only | Running. Uses the testnet USDC that Blend issues |
| [vEUR](https://stellar.expert/explorer/testnet/contract/CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT) | Soroswap pools | Experimental. You can get back less than you put in |

## Tests

| Suite | Command | Result |
|---|---|---|
| Contracts | `cd contracts && cargo test` | 164/164 |
| Injected faults | `cd web && node ../scripts/mutation_test.mjs` | 23/23 caught |
| Live testnet checks | `node scripts/uat_live_testnet.mjs` | 33/33 |
| Zero-key verifier | `node scripts/verify_testnet_readonly.mjs` | 33/33 |
| Browser, real Varial extension | `scripts/e2e_real_wallet.mjs` | 16/16 |
| Browser, scripted test signer | other `scripts/e2e_*.mjs`, `scripts/test_agent_exhaustive.mjs` | 149/149, and 7/7 on a disposable vault |
| Web units | `cd web && npm test` | 88/88 |
| Lint | `cargo clippy --workspace --all-targets -- -D warnings`, `cd web && npm run lint` | No warnings |

The browser suites need Playwright once: `cd web && npm install --no-save playwright && npx playwright install chromium`. The Varial suite also needs `VARIAL_DIR` set to an unpacked copy of the extension.

An injected fault counts as caught only when a test fails. A mutant that does not compile stops the run.

## Limits

- **Not audited.** Do not use it with real money.
- **A rehearsal describes this moment.** It does not stop a price from moving later, and it does not remove impermanent loss.
- **A first deposit into DeFindex has one check less.** The exit test starts with our own deposit, which could hide a lending pool with no free cash. On Blend the contract also reads live utilization and stops at a limit. On DeFindex the utilization is entered by the curator, so a first deposit there does not have that second check.
- **Two-asset pools are priced from the pool itself, without an oracle.** Someone with enough capital can push that price for a moment and profit from other depositors. This must be solved before mainnet.
- **Only Blend's rate is read live.** The other rates are curator estimates, and the app labels them that way.
- **Very large withdrawals can need several transactions.**
- **Deposits so far come from us and from our tests.**

[The full list, with numbers](docs/EVIDENCE.md#limits-in-full)

## What's next

A 12-week plan from testnet to a capped mainnet launch. Each phase starts only when the one before it is done.

| Phase | What we do | Done when |
|---|---|---|
| **1. Ready for audit** (weeks 1 to 4) | Price two-asset pools with two independent oracles (Reflector and RedStone), run a second keeper with its own key, host the indexer on RPC `queryEvents`, check the code against Stellar's DeFi security standards, then freeze it | A large trade can no longer move the share price in our attack tests |
| **2. External audit** (weeks 5 to 8) | A Soroban audit firm reviews the router and every adapter | Findings are fixed and the report is public |
| **3. Capped mainnet launch** (weeks 9 to 12) | vXLM only, with a deposit limit, multisig roles and one wallet partner | One month without an incident. Only then does the limit rise |

After launch, in this order:

1. **Deposit without a wallet extension.** Passkey accounts through Smart Account Kit, with fees sponsored by the OpenZeppelin Relayer, once the kit has a public audit.
2. **vUSDC on mainnet with Circle USDC.** CCTP lets people bring USDC from other chains.
3. **More venues.** Curve, XOXNO and Templar are the first candidates. Each one has to pass the same exit test and gets its own cap.

## How to run

You need Node 22.12 or newer (22 or 24 LTS). From the repository root:

```bash
cd web && npm install && npm run dev
```

Open http://localhost:5173. No `.env` file is needed: the app uses the live testnet vaults. To deposit, use a wallet set to testnet, such as Varial. Without an AI key, V answers from live vault data with fixed wording. All optional settings are in [web/.env.example](web/.env.example).

## For builders

| Path | Contents |
|---|---|
| `contracts/` | Router, four venue adapters, a reference adapter, zapper (Rust, `soroban-sdk` 30) |
| `web/` | App, public API and MCP endpoint |
| `packages/` | SDK, partner widget, operator CLI, MCP connector |
| `services/` | Keeper and indexer |
| `scripts/` | Deployment, live checks, exploit replay |
| `docs/` | [Spec](docs/SPEC.md), [decisions](docs/ADR.md), [test matrix](docs/UAT.md), [runbook](docs/INCIDENT-RUNBOOK.md) |

The router is split the way Blend splits its pool contract:

| Path in `contracts/vane-router/src/` | Contents |
|---|---|
| `contract/` | What users, wallets and roles can call, one file per topic. Start with `vault.rs` |
| `logic/` | Shared accounting and safety checks. The exit test is in `routing.rs` |
| `types.rs`, `keys.rs`, `errors.rs`, `events.rs` | What the contract stores and publishes |

The web code follows the same idea:

| Path in `web/src/` | Contents |
|---|---|
| `app/`, `components/` | Page sections, and everything a signed-in user can send (`app/vaultTransactions.ts`) |
| `lib/stellar/` | Contract reads, swap quotes, signing and sending |
| `lib/api/`, `lib/mcp/` | Public API and MCP tools, one function per tool |
| `lib/agent/` | V's answers without an AI key, one function per kind of question |

The live routers were built from the tag [`deployed-2026-12-30`](https://github.com/Aethereal-Collective/Vane/tree/deployed-2026-12-30), when the router was still one file. The split moved all 214 functions without changing one. Small cleanups followed: loops are written the way the Rust linter asks, and invalid constructor settings return error 5 instead of stopping without a code. Today's build therefore has a different hash. Adapters and zapper on `main` still build to the live bytecode.

Protocol 30 features in use: a post-quantum emergency pause (CAP-87, demonstration key) and partner sub-accounts (CAP-84).

```bash
cd contracts && cargo test && stellar contract build
cd web && npm install && npm test && npm run build
node scripts/uat_live_testnet.mjs      # live testnet checks, run from the repo root
node scripts/replay_yieldblox.mjs      # replays the February exploit from mainnet data
```

Security policy and threat model: [SECURITY.md](SECURITY.md).
