# PRD: Vane (Curated Yield Vaults on Stellar)

## 1. Problem
A yield page shows a rate. It does not show whether you can leave.
1. In a lending pool, withdrawals are paid from whatever has not been borrowed. A deposit can look healthy and still be stuck.
2. The facts that decide this (utilization, backstop, pool depth, issuer flags) sit in raw contract state that few people read.
3. Rates and risks move, so spreading money by hand needs constant attention and many transactions.

**Main user:** an XLM holder who wants yield without checking pool utilization every day. **Second user:** a wallet that wants to offer that yield without writing its own risk checks.

**Promise:** Vane only puts money where it has just proved it can get it back out.

## 2. Product
- **One deposit, several venues.** The user deposits one asset and receives vault shares. The contract spreads vXLM deposits across Blend, DeFindex, Soroswap and Aquarius within a cap for each one.
- **Exit rehearsal.** Before funding a venue, the contract deposits, withdraws everything, measures the result and rolls it all back. Below 99% the venue gets nothing.
- **Cash first.** The vault aims to hold 35% in cash. Withdrawals use cash, then pull from venues in the same transaction.
- **A broken venue does not trap everyone.** `withdraw_degraded` pays a depositor's share of the rest.
- **Focus.** vXLM is the product. vUSDC lends on two Blend pools and holds no two-asset pool. vEUR holds two-asset pools only, can lose value, and is labelled experimental.

## 3. What the user must always be able to see
Taken from what Morpho asks of apps that list its vaults, and from how YO explains withdrawals and share price.

| Question | Where it is answered |
| :--- | :--- |
| What might I earn? | Est. Net APY, after the 10% fee, at today's venue rates |
| What has it really returned? | Return Since Launch on the vault page, negative when it is negative |
| Where is my money? | Allocation, cap and utilization per venue |
| Can I leave now? | Exit test on the home page, cash held now against the target |
| What is about to change? | Queued cap increases, each with a 24-hour wait |
| What can go wrong? | Risk page per venue, risk notice on the experimental vaults |

## 4. Business
- **Fee:** 10% of gains above the highest past share price, split 70% curator and 30% treasury. No deposit, withdrawal or management fee.
- **What that earns:** at a 5% yearly yield, each 1,000,000 USD deposited pays 5,000 USD a year in fees, of which 1,500 USD reaches the treasury. At 10,000,000 USD it is 50,000 USD and 15,000 USD.
- **What follows:** fees do not pay for an audit or a team at launch. The first year depends on grant funding, and growth depends on wallets that bring deposits (`deposit_with_partner`), not on the website.
- **No fee while under water:** on 30 December 2026 vEUR trades at 0.93 of its opening price and earns no fee. vXLM and vUSDC are 0.02% or less above theirs, so fees so far are close to zero.

## 5. Core flows
1. **Look first:** a visitor without a wallet sees rates, allocation, limits and a live exit test.
2. **Deposit:** connect a wallet, deposit, receive shares. The deposit funds one tested venue in the same transaction.
3. **Withdraw:** burn shares and receive the asset. If venues are short of cash, queue the rest or leave with a share of what is free.
4. **Operate:** every cycle the keeper refills cash from venues over their limit, then moves money between venues, then routes spare cash.
5. **Emergency:** the guardian pauses deposits or isolates a venue at once. Raising a limit always takes 24 hours.

## 6. Not ready
- No external audit. Mainnet waits for it.
- The keeper runs on one server, one cycle every 30 minutes, with no second copy if that server stops. Deposits and withdrawals do not depend on it. Mainnet needs its own allocator key.
- Only Blend reports a live rate. The other rates are curator estimates and the app labels them that way.
