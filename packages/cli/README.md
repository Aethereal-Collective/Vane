# @vane/cli

Operator CLI for Vane Router governance, Allocator rebalancing, and Guardian emergency response.

## Usage

```bash
npm run vane -- status
npm run vane -- adapters
npm run vane -- exit-leg <ADAPTER_ID>
npm run vane -- route-to <ADAPTER_ID> <MAX_STROOPS> --send
npm run vane -- harvest --dry-run
npm run vane -- pause true --send
npm run vane -- force-impair <ADAPTER_ID> --send
npm run vane -- reset-anchor --send
npm run vane -- help
```

`help` lists every command, including `roles`, `position`, `deposit`, `rebalance`, `check-anchor`, `impair-unwind`, `accept-cap`, `revoke-cap` and the sweeps.

Reads `VANE_ROUTER_ID` and `STELLAR_RPC_URL` from environment variables (or falls back to `../../web/.env`). Sending state-changing transactions requires `--send` and `VANE_OPERATOR_SECRET`.
