## The problem

To earn yield on XLM, you have to pick a pool, judge its risk, and check again every day, because both change. Most people do not have time for that.

The APY also does not show whether you can leave. On 22 February 2026 the YieldBlox pool on Blend was exploited. In one transaction, its free USDC fell from 1,456,498 to 456,300.

## What Vane does

You deposit XLM once. Vane spreads it across Blend v2.1, DeFindex, Soroswap and Aquarius, and looks after it for you.

It is built for two groups: XLM holders who want yield without the daily checking, and wallets that want to offer that yield without writing their own risk checks.

## What is new

Yield vaults already exist, on Stellar and on other chains. We have not found another one that makes the contract prove it can withdraw before it funds a pool.

- **The exit test runs inside the contract.** It deposits, withdraws everything, counts what came back, and undoes it all. Nobody has to trust our server.
- **It has already refused a real pool.** In our live vEUR vault, 0.00% came back from a Soroswap pool, so the contract sent it nothing.
- **Compared with using DeFindex directly:** its public docs do not describe an exit test before funding, a cap per pool in the contract, or a delay on manager actions. Vane has all three, and uses DeFindex as one of its pools.

## How it works

1. **Deposit.** You receive vXLM shares. If a pool has room under its cap, the same transaction tests its exit and funds it. Otherwise the money waits in cash.
2. **Test the exit.** The contract deposits the exact amount, withdraws everything, measures what came back, and rolls it all back. A pool that returns less than 99% gets nothing.
3. **Rebalance.** Every 30 minutes a keeper compares the approved pools on yield and risk. It moves money when another one is clearly better, and it cannot go past the caps in the contract.
4. **Withdraw.** You are paid from cash first, then from the pools. If a pool breaks, you can still take your share of everything else.

## Key features

- **vXLM vault:** one deposit, four protocols
- **vUSDC vault:** lends on Blend v2.1 and Blend TestnetV2 pools, and you can enter with XLM
- **V, our agent:** say what you want and it fills in the form. Only your wallet can sign
- **Attack lab:** simulate five attacks against the live contract and read the error it returns
- **Vault shares in your wallet:** add vXLM as a token
- **SDK and widget:** for wallets that want to offer Vane
- **Fees:** none to deposit or withdraw. 10% of gains above the high-water mark

## Check it yourself in one minute

No wallet needed.

1. Open [vane.aethereal.top](https://vane.aethereal.top) and scroll to the live exit test.
2. Choose vEUR at the top of the page to see a real pool that was refused.
3. Open **Safety controls** and press **Run Live On-Chain Attack Lab**.

| What happened on testnet | Transaction |
|---|---|
| 1,600 XLM deposit that tests the exit and sends 560 XLM to DeFindex | [ac14b96a](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| Pool refused: 0.00% of 1.30 EURC came back | [e9c8df6f](https://stellar.expert/explorer/testnet/tx/e9c8df6fef8bf986bcbe692d126639ce68a2b6035f5b5e3c439bb03942cfa9d2) |
| Keeper moves 11.39 USDC from a pool paying 3.1% to one paying 20.9% | [d5b5c705](https://stellar.expert/explorer/testnet/tx/d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7) |
| Contract upgrade submitted, then revoked by the guardian | [4615e8d7](https://stellar.expert/explorer/testnet/tx/4615e8d78f84d883631d17ae22a75397d97f02f38082b40a22762d1b0689f850) |
| Post-quantum emergency pause | [47f822c2](https://stellar.expert/explorer/testnet/tx/47f822c2d629bc4e2ec607f5c818af58a33210c9c029e48ae92e0b31cc222326) |

Main contract: [vXLM on Stellar Expert](https://stellar.expert/explorer/testnet/contract/CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3)

## Tech stack

- **Contracts:** Rust and Soroban SDK 30, with live calls into Blend v2.1, DeFindex, Soroswap and Aquarius
- **Protocol 30:** partner sub-accounts (CAP-84) and a post-quantum emergency pause (CAP-87, demonstration key)
- **App:** React 19, Vite, TypeScript, Stellar Wallets Kit
- **Services:** a TypeScript keeper and an MCP endpoint for AI agents
- **Tests:** 164 contract tests, 23 of 23 injected faults caught, 33 live testnet checks

## Limits

- Testnet only, and not audited. Deposits so far come from us and our tests.
- The exit test describes the present moment. It does not stop later price moves or impermanent loss.
- The exit test starts with our own deposit, which could hide a lending pool with no free cash. On Blend the contract also reads live utilization and stops at a limit. On DeFindex the utilization is entered by the curator, so a first deposit there does not have that second check.
- Two-asset pools are priced from the pool itself, without an oracle. This must be solved before mainnet.
- Only Blend's rate is read live. The others are curator estimates, and the app labels them that way.
- vEUR is experimental.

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
