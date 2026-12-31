# Vane: Stellar Community Fund Proposal

## 1. Summary
Vane is a curated yield vault on Stellar that funds a venue only after the contract has rehearsed the full withdrawal. The main vault takes XLM and spreads it across Blend, DeFindex, Soroswap and Aquarius within an on-chain cap for each one. It runs on testnet today.

## 2. Problem
Yield pages show a rate, not whether you can leave. On 22 February 2026 the YieldBlox pool on Blend was exploited, and in one transaction its free USDC fell from 1,456,498 to 456,300. Anyone still in the pool had to wait for what was left.

## 3. What exists today
- A vault contract with an exit rehearsal, a cap per venue, a 24-hour wait on every limit increase, and four separate roles.
- Adapters for four live protocols, with no mock venues.
- A web app, SDK, CLI, MCP server, keeper and indexer. The keeper runs on our server and checks each vault every 30 minutes. The indexer is not hosted yet.
- 164 contract tests, 23 of 23 injected faults caught, 33 live testnet checks.
- vUSDC, which lends on two Blend pools, and vEUR, which is experimental.
- Live vXLM router: `CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`

It has not been audited. The live testnet vaults run the latest contract code since 30 December 2026.

## 4. Milestones (12 weeks)
1. **Weeks 1 to 4, ready for audit.** Price two-asset pools with two independent oracles (Reflector and RedStone), add a second keeper with its own mainnet allocator key, host the indexer on RPC `queryEvents`, check the code against Stellar's DeFi security standards, freeze the code.
2. **Weeks 5 to 8, external audit.** One Soroban audit firm covers the router and all adapters. Findings are fixed and the report is published.
3. **Weeks 9 to 12, capped mainnet launch.** vXLM only, with a deposit limit, multisig roles and one wallet partner through `deposit_with_partner`. The limit rises only after a month without an incident.

## 5. Budget
- External audit: 55%
- Engineering (keeper, indexer, audit fixes): 25%
- Hosting, monitoring and bug bounty: 20%

## 6. After the grant
The fee is 10% of gains above the highest past share price. At a 5% yearly yield, 10,000,000 USD of deposits pays 50,000 USD a year. Below that size the project depends on grants and partners.

## 7. Channels
- App: https://vane.aethereal.top
- Website: https://aethereal.top/
- Discord: https://discord.gg/aethereal
- X: https://x.com/aethereal_co
