# Vane Memory & Live State Log

The first section is live. Everything under History is kept for reference only.

## Current Deployment (2026-12-30)
- **Why:** the adapters cannot be upgraded, so only new vaults could carry the review fixes (SPEC section 4), the two-step rebalance and the SEP-56 views.
- **vXLM Router (main product):** `CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3`
  - Blend `CANEIFPYCS3PMUSG7L7PURY7SCNWLELIK4QM32OXEMFNP7LGOAJ7J2R2`, DeFindex `CBHFZHAQQ4KC7QW35MGS6CSKQNLC4SVZSQZL6EFU4IGRQW6AF7G53Z3J`, Soroswap `CCIIICRTRJMK3RC34AH5WVLSO7VSDN4KSZA7FT6JIHU7MEH7M7AGIIOI`, Soroswap bUSDC `CAHYAN7UXYXBZW23CHHWWAVHGTOTSJGOJ7TJNRHRGB5TI7Q2WHQMWAAC`, Aquarius `CDW5CVHKOJNFRVO3QCATPD6OLEPN3JNN3LQHUXFTLLPRJLKRHA2IX3KF`
- **vUSDC Router (lending only):** `CAXIWTB5HO66ECSXEYCJX4VM7ELJEWTIULR23I7MMDDR3FCWQMEOFFY2`
  - Blend v2.1 `CBG66OS3ASGLI3LBBMJ4IGYQ3RF26JLCAV3LUTK5XVNU6YUM6JPRO262` (cap 40%), Blend TestnetV2 `CCZBJ6WJKKRNOE6XGCJRWLM2UNRJTGYWAIZCDD3POHZ7ZEV53JMZRBTS` (cap 35%, tapered by utilization)
  - It replaced `CDUXFVG6XYDDVXXYJDMWICJEKPJZ3RXPKCWE444AD7W6KD4F6E2ZCRBY` the same morning. That one takes Circle USDC and holds Soroswap pools. Its depositors can still withdraw by calling the router.
- **vEUR Router (experimental):** `CC4ESP5TO3GQG2TGBZ7NKYKU7UBXC3ZYZIRE3ZQJVPRSJBNFBQURC2PT`
  - Soroswap EURC/XLM `CANYAE3FXKXLCFTHZMVIOXLJ4BTX6Z6OSCAPQUABETKMVH5T7EKTW325`, Soroswap EURC/USDC `CB2GTM4PVUAY6UKWRQ77J7S3F2GTFAN3LBJJEX5OZ6H2G3ZPCWRIQ2GT`
- **Zapper:** `CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7`
- **Settings:** `min_exit_bps = 9900`, `timelock_seconds = 86400`, `max_rate_bps = 20000`, `profit_unlock_period = 21600`, cash target 35%. Caps are in SPEC section 5.
- **Lesson:** the 40 MB memory limit is reached long before the instruction limit. Each call into another contract costs memory, so an adapter must remember what never changes.
- **Keeper:** `services/keeper/Dockerfile` runs one cycle per vault every 30 minutes. It runs on the team's own server (Dokploy) since 30 December 2026, with `ALLOCATOR_SECRET` as an environment variable. Run one copy only. A push to `main` redeploys it and it runs a cycle at once.
- **First keeper move on vUSDC:** `d5b5c70569558ffab4ea1fa5d1d91b15714eb6bf3f0255492c510ab2f05b23e7`, 11.39 USDC from the 3.1% pool to the 20.9% pool. This cycle was started by hand.
- **Website:** Vercel deploys `main`. Its production environment variables override the addresses in `web/src/lib/config.ts`, so change both.
- **Browser suites:** they load Playwright from `web/node_modules`, or from `PLAYWRIGHT_DIR`. See the README.

## Real Wallet Findings (2026-12-29)
- Varial (formerly Freighter) starts on Main Net and grants site access per network. After a switch to Test Net the site must request access again, or Confirm stays disabled. `ensureWalletAccess` in `web/src/lib/wallet.ts` does this before every transaction.
- Right after the faucet, Varial can still hold the old zero balance and show "Insufficient funds for fee". Choosing "Got it" continues normally.
- Run `scripts/e2e_real_wallet.mjs` after any change to connecting or signing. Do not run the browser suites while CI runs its live testnet checks: both use the same vaults.
- Vercel runs `web/api` as plain Node modules. On 29 December an import without `.js` in `risk.ts` took every API route down for a few minutes while the build and CI stayed green. `serverlessImports.test.ts` now catches this.
- `/api/v1/vault/history` samples `harvested` events at 24 even points, because one `getEvents` call scans only part of the week the RPC keeps.
- vEUR's share price fell to about 0.90 on 29 December. Its EURC pools are thin, and our own browser tests trade through them. `/api/v1/alerts/check` now reports a share price 1% or more below its peak.
- A venue with `max_util_bps` above 9,000 is refused by `add_adapter` with `#5`.
- **UX and business audit (2026-12-29):** the public testnet RPC answers "preflight queue full" under load, so every read goes through `withRpcRetry`. Run the keeper after heavy testing, or the cash buffer and caps drift. On phones the menu button was pushed off screen: check the header at 360 px after any change. SCF, PRD and deck now describe the real product.

## Product Message and App (2027-01-01)
- **Official X account:** `https://x.com/vaneyield`. The app and docs listed `@aethereal_co` before 1 January 2027.
- **Message:** "Good yield, without the homework." The exit test is the proof behind it, not the headline.
- **V's swap quotes** include the Stellar order book. On 1 January, 50 XLM was quoted at about 9.82 vUSDC that way, against 0.37 through the zapper pools.
- **Router source:** split into modules on 1 January (ADR-017). The live routers still run the build of tag `deployed-2026-12-30`, WASM hash `25000c42b03ad9e25a56dc0822c449355f080b22c8af2cf69a604e91c4fbd178`. Any new router needs a full test run and a new deployment entry here.
- **Web source:** split into modules on 1 January (ADR-018). Files that `web/api` reaches need `.js` in every relative import.
- **Keeper storage alert:** it never worked before 1 January, because its error was ignored. It now also warns when the lifetime cannot be read.
- **Known gap:** a first deposit into DeFindex has no live utilization check. See the limits in EVIDENCE.
- **Wording:** the attack lab simulates its attacks and does not send them. Say that we have not found another protocol that rehearses the exit on chain, never that Vane is the first.

# History

## Exit Rehearsal Deployment (2026-12-29, replaced on 2026-12-30)
- The app no longer shows these vaults. Depositors can still withdraw by calling `withdraw` on the router.
- **vXLM Router (main product):** `CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB`
  - Blend `CCB6GLLMH4EWU44LXUO2GFOG4SIHT2ZGZMC4FGEORFNH6IWAQJOI5MNA`, DeFindex `CAIJ533ZJXYSS6EXHQ472PICRR7PLJ25FE4NA5ZAXMUQH6DXYDB73OUW`, Soroswap `CBZ5ZNTUSANJQBPQ3BYLXUJLMZDXCM35WT5DGCFNXR5USSNU752H45AS`, Soroswap bUSDC `CA6AFZTYUC3X22L5MML4XEYOYXL5GFHTJKUE2NCEDYRJKSTAQR4VZMRD`, Aquarius `CCEGUG2UQ7TTERKUWCF5IK7H2COJWBVK35XJKAV5SQ327LSCXBY4J67N`
- **vUSDC Router (experimental):** `CAH4AATIQZSYNI7ATXS6NCEOEHAPQSW6IIJNS6FZCQXG3E5OQQ3GDZUU`
- **vEUR Router (experimental):** `CBL3YRUWNB3QBPCCHP54NXXH73X37NNYSLWV6OUZFP2IYEBV7PO4FA7J`
- **Settings:** `min_exit_bps = 9900`, `timelock_seconds = 86400`, `max_rate_bps = 20000`, `profit_unlock_period = 21600`
- **Refusal proof (separate test router `CAWRI2PGLJRP3VVL5UJEX6JUS6VTN2KFU5HCC775DSGFSHDKXCZ7DPAX`, floor 9980):** `9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530`, recovered 9970
- **Lesson:** simulated `writeBytes` are too low for a rolled-back rehearsal (144 bytes short). Every sender adds 2,048 bytes.
- **Lesson:** a deposit now tests and funds one venue itself (ADR-010). It used 50M to 69M of the 400M instruction limit with five venues attached.
- **Lesson:** Aquarius is the heavy venue. With it in the automatic path, deposits of 200 XLM or more failed with `Budget, ExceededLimit`. Keep it out of the supply queue and last in the withdraw queue. `uat_live_testnet.mjs` simulates deposits from 1 to 5,000 XLM to catch this.
- **PQ key:** set on vXLM only, and its private key was discarded after the proof.
- **Replaced the same day:** vXLM `CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN`, vUSDC `CAH227FQWVDI7EN3EHKSWIUZOCLMBL5TSSKO56HVL7FUXFHWGDSGLYBK`, vEUR `CDOC25GNRO5ONUVQSWCFXMJKDTTITTOZBKYEA2DWYYBTVR7QSTSBHW6U`. Their deposits waited for an operator. Depositors can still withdraw.
- The routers from 2026-12-24 and later stay live and untouched, but the app no longer uses them.

## First Testnet Deployment (2026-12-16, replaced)
- **Router (`vane-router`):** `CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63`
- **Adapters (10, no longer used):**
  - Blend: `CAGSCL4ZUWGUES65AEAOVNCSWP2CITMJFZK2GO6IMJZKF2PPGZSELJDM`
  - DeFindex: `CCGIKWUGWL5BMNQHZ4PYCAHG4F3IXXT355W73TV2MMPRJR3QFXREPIZS`
  - Spectra: `CDV54YZRQNDP77DDHCAQ6U4NCJPIMG7OINGVPRIZM2VF5CDPYV3KHVQE`
  - Curve: `CBJ27SQBBWW4CWIBVX52S2C33U3JHBOPNQCRYO7NG66XTW5ODY6U2KCK`
  - Templar: `CAPSK3SR3YV2VBQ5JZLEXFFMEXMFL42T35S7HC3GYSRT6KPQVHNYDCNX`
  - XOXNO: `CDPTSDY5M7GJCTVZIS5GANSQSW766WEKQDVBHM6IYDN6JTKUG33TXNH5`
  - Aquarius: `CDGJZPU5335CX7GQAD5YJNLCOPZ3RIAHXPDU6KDGOVV5M7NR562G6RSS`
  - Soroswap: `CAJGYJGIXL3U4OOULVT22EF42UWBHM2RT7RP62WUH7S5F4HRBTG5KMSS`
  - Zenex: `CAOZGXRAWPHGQKWXFQ7WYF2EVS2FFT3PMXXP5W3KI22ZGX22CL4VSVQ5`
  - AXIS: `CAGCJTBAH6K6AE75556VYJ7MT6C3F5D7RGU5T3NTYBOKB565K3LE5FWC`
- **Rust Test Suite:** 62 passed; 0 failed (`59` in `vane-router` + `3` in `vane-adapter-blend`).
- **Packages & Services:** `@vane/sdk`, `@vane/cli`, `@vane/keeper`, `@vane/indexer` implemented, tested, and typechecked.
- **Official Links:** Website `https://aethereal.top/`, Discord `https://discord.gg/aethereal`, X `https://x.com/aethereal_co`, YouTube `https://www.youtube.com/@æthereal_co`.

## Protocol 30 ("Bell") Upgrade Deployment (2026-12-17, replaced)
- **Router (`vane-router` with CAP-84 & CAP-87):** `CCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276MQC`
- **Blend V2 Live CPI Adapter (`vane-adapter-blend`):** `CD3ULDMBUDKXQLSRXPI3HJVAX576DCYZD4HNWCZKU7ZBR2Y3BJPQBJLQ` (Pool: `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`)
- **CAP-84 `W...` `deposit_muxed` TX:** `a7148a281b196af29ccede6b5a64b1e97db5c9c26b7b3269c06bb700177cd410`
- **CAP-87 `ML-DSA-65` Key TX:** `a21b7254d00a9075835d1a5aa2380ddde810d08655ad636d0ea4f1883f7b52e2`
- **CAP-87 `ML-DSA-65` Pause TX:** `51d2a19b4464dbd0042f087f9dbddd205f227675a8817eeaa308805c796b4a47`
- **CAP-87 `ML-DSA-65` Unpause TX:** `b81c9c5cbc4030a974958179fd78f6e2e3e336ce649dae8764050f7610cd46eb`
- **Live Horizon `x402` Payment TX:** `64b212aeddd9a843e07388cd4370c11e20d0f39810f9f2320cc5eddb16026188`

## Protocol 30 Security & Hardening Deployment (2026-12-17, replaced)
- **Router (`vane-router` with `network_id` CAP-87 & CAP-84):** `CA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NJDDE`
- **Blend V2 Live CPI Adapter (`vane-adapter-blend` with `backstop_take_rate`):** `CDJNLQCUBBNR3O7UVAVK4K4WQRO3YHY6UCZ3V5KSA3PFI3PV2DTADWVT`
- **CAP-84 `W...` `deposit_muxed` TX:** `0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92`
- **CAP-87 `ML-DSA-65` Key TX:** `692eb19722e992ba8772d45c125b7638a3502b4506fb87d1c67f312a5b143911`
- **CAP-87 `ML-DSA-65` Pause TX:** `e80f2e7cd23882dff143a87b2a0552b69ff322907c9556408d444f511a702bb2`
- **CAP-87 `ML-DSA-65` Unpause TX:** `115fa827b930d117513e7639e55aeac011c893c750360da9ac15dbfada5fcd4a`
- **Live Horizon `x402` Payment TX:** `84000c09f02a11cca4236c97832e1966ffe57534d5d0a531c0af18f657f79be5`
- **Live Blend V2 CPI Evacuation TXs (>97% util guard -> WindDown):** `657ddfd74643a823075f7a662c925ad6176a151f3a56a1d94658df2af88dbe1d`, `a014a53e27d71544a35869bf6a10200d07aeb82135653b99dcfeebdc7334bde1`, `52be29066003eb71059b80f514c53c2db01e3fe8386dc7f9faa5c6d5baf1e1ff`
- **Blend V2 Instant 0s `WindDown` Cap-Cut TX (`0%` cap):** `e43de9c9160f191d7f298d298920192a84de1235b6e4d294562cc09cc0ddded3`

## Multi-Vault Deployment (2026-12-24, replaced)
- **vUSDC Router (`vUSDC` / Circle USDC SAC `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA`):** `CD73FXRTJKUT6GWJXKETWBN4AVW7ONDFNLH7ASAXQDAYJHH22OJLDXHD`
  - `CAP-87` `ML-DSA-65` PQ Key TX: `3d1c98dc4f0e6d83ed9c900fe9517fd80b107de818dbfa8fb0ed4c7efcc022cb`
  - Live `1 vUSDC` Withdraw TX: `92f07cab074db1ce6d0cf1f2a9881041ed6927506d74f20ae02a5a3babb12825`
  - Morpho V2 / Timelock Config: `max_rate_bps = 5000`, `profit_unlock_period = 21600`, `timelock_seconds = 86400`
- **vXLM Router (`vXLM` / Native XLM SAC `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC`):** `CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT`
  - 24h Timelocked Morpho V2 Upgrade `submit_upgrade` TX: `0cbf31e6782a89798b83f2a4fda20ca733f79db53cb25cc66fc7e95ecc2554c3` (`executable_at: 1798165919`)
- **vEUR Router (`vEUR` / Circle EURC SAC `CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ`):** `CCG5YFBVMQSB2LZWLF5VVIJWC5KQ2PZB7UB6BBN3ITNYMCPYT6VWFJWN`
  - `CAP-87` `ML-DSA-65` PQ Key TX: `ede87e9137862d0468951b20fbc761b7f2070326d20e1e45221e0f5c5a1ccf0d`
  - Morpho V2 / Timelock Config: `max_rate_bps = 5000`, `profit_unlock_period = 21600`, `timelock_seconds = 86400`
- **Verification Matrix:** `103/103` Rust `cargo test`, `10/10` Mutation Testing KILLED (`scripts/mutation_test.mjs`), `28/28` Live Testnet UAT (`npm run uat:live`), `24/24` Web Vitest, `4/4` `@vane/sdk`, `2/2` `@vane/cli`.
