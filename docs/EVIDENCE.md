# Evidence

Details behind the claims in the [README](../README.md).

## Transactions on Stellar testnet

| What happened | Transaction |
|---|---|
| Venue refused in the live vEUR vault: 0.00% of 1.30 EURC came back, 99.00% required | [e9c8df6f](https://stellar.expert/explorer/testnet/tx/e9c8df6fef8bf986bcbe692d126639ce68a2b6035f5b5e3c439bb03942cfa9d2) |
| 1,600 XLM deposit. The same transaction tests the exit and sends 560 XLM to DeFindex | [ac14b96a](https://stellar.expert/explorer/testnet/tx/ac14b96a31e707e9126d4e7e1b639c9bedd42cc3e78856fa6063f5d2b52b2a18) |
| 400 XLM deposit. The same transaction tests the exit and sends 320 XLM to Soroswap | [84cc51a7](https://stellar.expert/explorer/testnet/tx/84cc51a757c80752a148eae8da1e5cc8f73164ef819429e2a0d4c76fa746da35) |
| Rebalance: the allocator moves 150 XLM from Aquarius to Blend in one transaction | [5883f7e7](https://stellar.expert/explorer/testnet/tx/5883f7e742e4b541594c17508542c0c0feb3b3c55ee6682354578621b9726f03) |
| vUSDC rebalance by the keeper program: 11.39 USDC from the Blend pool paying 3.1% to the one paying 20.9% | [d5b5c705](https://stellar.expert/explorer/testnet/tx/d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7) |
| Venue refused: 99.70% came back, 99.80% required (separate test vault with a stricter floor) | [9326b343](https://stellar.expert/explorer/testnet/tx/9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530) |
| Withdrawal of 5 XLM | [33fcf70a](https://stellar.expert/explorer/testnet/tx/33fcf70a39977aae6ebcd6cda6148e45161b62c483e455c0117624afa78b5e4c) |
| Upgrade submitted, then revoked by the guardian | [4615e8d7](https://stellar.expert/explorer/testnet/tx/4615e8d78f84d883631d17ae22a75397d97f02f38082b40a22762d1b0689f850) |
| Post-quantum emergency pause | [47f822c2](https://stellar.expert/explorer/testnet/tx/47f822c2d629bc4e2ec607f5c818af58a33210c9c029e48ae92e0b31cc222326) |
| Partner sub-account deposit (CAP-84) | [d5ee7d46](https://stellar.expert/explorer/testnet/tx/d5ee7d4628dd1fa93e3c79b9ec3e94fb7d4630a040e25e3de38135380c42f052) |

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

## Limits in full

- **Not audited.** Do not use it with real money.
- **A first deposit into DeFindex has one check less.** The exit test starts with our own deposit, which could hide a lending pool with no free cash. On Blend the contract also reads live utilization and stops at a limit. On DeFindex the utilization is entered by the curator, so a first deposit there does not have that second check. Once the vault holds a position there, the test must withdraw that position too.
- **A rehearsal describes this moment.** It does not stop a price from moving later, and it does not remove impermanent loss in two-asset pools.
- **Full size or nothing.** The rehearsal withdraws the whole position at once. A pool that could pay half scores zero.
- **Only Blend's rate is read live.** Rates for the other venues are curator estimates and the app labels them that way. It also shows the actual gain or loss of each position.
- **One venue per deposit.** A large deposit can leave extra cash in the vault until the next deposit, or until the allocator routes it.
- **Very large withdrawals need several steps.** Aquarius is the heaviest venue, so it is emptied last. A withdrawal large enough to empty the other venues and Aquarius together does not fit one Stellar transaction and must be split.
- **Aquarius is not funded automatically.** Testing its exit inside a deposit does not fit either, so the curator leaves it out of the deposit queue and the allocator funds it.
- **LP positions are priced from the pool itself.** No price oracle is set on testnet. Someone with enough capital can push a pool's price, deposit cheaply, and push it back. In a mock test with 40% of a vault in one pool, this earned the attacker 305 on a 50,000 deposit and cost the other depositor 375 of 10,000. The 5% price anchor limits one round but does not stop it. Slippage limits do not help, because they are measured against the same pushed price. This must be solved before mainnet.
- **The live vaults run the reviewed code.** Our own reviews of 29 December found the bugs [listed in the spec](SPEC.md#4-contract-review-29-december-2026). The vaults were redeployed on 30 December with every fix. This was our review, not an outside audit.
- **The post-quantum pause is a demonstration.** Its private key was created for the test and then discarded. The guardian's normal key is the one in use.
- **No confirmed outside depositors yet.** The deposits in the current vaults come from us and from our tests.
