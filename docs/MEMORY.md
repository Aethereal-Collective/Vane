# Vane Memory & Live State Log

## Latest Verified Stellar Testnet Deployment (2026-12-16)
- **Router (`vane-router`):** `CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63`
- **Adapters (10 Active):**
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
- **Official Links:** Website `https://aethereal.top/`, Discord `https://discord.com/aethereal`, X `https://x.com/aethereal_co`, YouTube `https://www.youtube.com/@æthereal_co`.

## Protocol 30 ("Bell") Upgrade Deployment (2026-12-17)
- **Router (`vane-router` with CAP-84 & CAP-87):** `CCVMOEM3VGAZXD37PCP25OXACNH3AEMTMQ353RS33RN3GJJ4VP276MQC`
- **Blend V2 Live CPI Adapter (`vane-adapter-blend`):** `CD3ULDMBUDKXQLSRXPI3HJVAX576DCYZD4HNWCZKU7ZBR2Y3BJPQBJLQ` (Pool: `CCEBVDYM32YNYCVNRXQKDFFPISJJCV557CDZEIRBEE4NCV4KHPQ44HGF`)
- **CAP-84 `W...` `deposit_muxed` TX:** `a7148a281b196af29ccede6b5a64b1e97db5c9c26b7b3269c06bb700177cd410`
- **CAP-87 `ML-DSA-65` Key TX:** `a21b7254d00a9075835d1a5aa2380ddde810d08655ad636d0ea4f1883f7b52e2`
- **CAP-87 `ML-DSA-65` Pause TX:** `51d2a19b4464dbd0042f087f9dbddd205f227675a8817eeaa308805c796b4a47`
- **CAP-87 `ML-DSA-65` Unpause TX:** `b81c9c5cbc4030a974958179fd78f6e2e3e336ce649dae8764050f7610cd46eb`
- **Live Horizon `x402` Payment TX:** `64b212aeddd9a843e07388cd4370c11e20d0f39810f9f2320cc5eddb16026188`

## Protocol 30 Security & Hardening Deployment (2026-12-17)
- **Router (`vane-router` with `network_id` CAP-87 & CAP-84):** `CA3ZVDWANZK2CVHNSKHAKKEJZOJVX6BJ25JHEYAUKULSDWZPMC3NJDDE`
- **Blend V2 Live CPI Adapter (`vane-adapter-blend` with `backstop_take_rate`):** `CDJNLQCUBBNR3O7UVAVK4K4WQRO3YHY6UCZ3V5KSA3PFI3PV2DTADWVT`
- **CAP-84 `W...` `deposit_muxed` TX:** `0a0a26781fafed733081c3bf3b9d36cbe40e1cf1e08a1346b71f1418ce528e92`
- **CAP-87 `ML-DSA-65` Key TX:** `692eb19722e992ba8772d45c125b7638a3502b4506fb87d1c67f312a5b143911`
- **CAP-87 `ML-DSA-65` Pause TX:** `e80f2e7cd23882dff143a87b2a0552b69ff322907c9556408d444f511a702bb2`
- **CAP-87 `ML-DSA-65` Unpause TX:** `115fa827b930d117513e7639e55aeac011c893c750360da9ac15dbfada5fcd4a`
- **Live Horizon `x402` Payment TX:** `84000c09f02a11cca4236c97832e1966ffe57534d5d0a531c0af18f657f79be5`
- **Live Blend V2 CPI Evacuation TXs (>97% util guard -> WindDown):** `657ddfd74643a823075f7a662c925ad6176a151f3a56a1d94658df2af88dbe1d`, `a014a53e27d71544a35869bf6a10200d07aeb82135653b99dcfeebdc7334bde1`, `52be29066003eb71059b80f514c53c2db01e3fe8386dc7f9faa5c6d5baf1e1ff`
- **Blend V2 Instant 0s `WindDown` Cap-Cut TX (`0%` cap):** `e43de9c9160f191d7f298d298920192a84de1235b6e4d294562cc09cc0ddded3`

## Multi-Vault & Morpho V2 Production Parity (2026-12-24)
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

## Exit Rehearsal Deployment (2026-12-29)
- **vXLM Router (main product):** `CBDB2CZAGHCPFH36QEM3E65XSWXRQ7QZWYXM3UG7EOHNXSSGX4FAIFRN`
  - Blend `CAHXXV7OA4HAVY5FZ4DYGRNILCHBWYZKRXM3SAJSMC4GKGSMSO4CAKNP`, DeFindex `CCHVQROUOZ3SIFECSY5KTDT7BY4QRZ2PZF4FD5K2CZQ7HXJ3IPYLYFDV`, Soroswap `CAFHL3V553V6IF4LBKLJ5RPLBMQGNZZ4DVCGLQW6PUWRQSCLHWEUMZUD`, Soroswap bUSDC `CCMCVZPBHTIWTXN6NCKXPV647PO2DOHJBFHQ7HLYD42GWV6TMOZW3GFB`, Aquarius `CBBCSN7UHS6NA3T2H52F5HN26DA3IIP6KVL2UF4EFKPX3SG52S2AEJE6`
- **vUSDC Router (experimental):** `CAH227FQWVDI7EN3EHKSWIUZOCLMBL5TSSKO56HVL7FUXFHWGDSGLYBK`
- **vEUR Router (experimental):** `CDOC25GNRO5ONUVQSWCFXMJKDTTITTOZBKYEA2DWYYBTVR7QSTSBHW6U`
- **Settings:** `min_exit_bps = 9900`, `timelock_seconds = 86400`, `max_rate_bps = 20000`, `profit_unlock_period = 21600`
- **Refusal proof (separate test router `CAWRI2PGLJRP3VVL5UJEX6JUS6VTN2KFU5HCC775DSGFSHDKXCZ7DPAX`, floor 9980):** `9326b343b479d18c7782c9a2c4d1a627769ee0ed8245f26b54c356c041e9a530`, recovered 9970
- **Lesson:** simulated `writeBytes` are too low for a rolled-back rehearsal (144 bytes short). Every sender adds 2,048 bytes.
- **Lesson:** `route_idle` and `deposit` leave money idle while the exit floor is on. The allocator must call `route_to` per venue.
- **PQ key:** set on vXLM only, and its private key was discarded after the proof.
- The routers from 2026-12-24 and later stay live and untouched, but the app no longer uses them.
