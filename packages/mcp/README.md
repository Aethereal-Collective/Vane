# @vane/mcp Connector

Connect any AI agent or MCP client (Claude Desktop, Cursor, Antigravity, Windsurf) to all 14 live Vane Protocol services and 3 resources on Stellar.

## Endpoints
- **Streamable HTTP:** `https://vane.aethereal.top/api/mcp`
- **Stdio Bridge CLI:** `node packages/mcp/dist/index.js`

The bridge is not on npm. Build it from this repository first: `cd packages/mcp && npm install && npm run build`.

## Quick Setup

### Cursor / Windsurf (`cursor-mcp.json`)
```json
{
  "mcpServers": {
    "vane-protocol": {
      "url": "https://vane.aethereal.top/api/mcp"
    }
  }
}
```

### Claude Desktop (`claude-desktop.json`)
```json
{
  "mcpServers": {
    "vane-protocol": {
      "command": "node",
      "args": ["/path/to/Vane/packages/mcp/dist/index.js"],
      "env": {
        "VANE_MCP_URL": "https://vane.aethereal.top/api/mcp"
      }
    }
  }
}
```

### Antigravity (`antigravity-mcp.json`)
```json
{
  "mcpServers": {
    "vane-protocol": {
      "serverUrl": "https://vane.aethereal.top/api/mcp"
    }
  }
}
```

## Available Tools (14)
1. `list_vaults`: All 3 isolated vaults (`vUSDC`, `vXLM`, `vEUR`) live TVL, share price, net APY, and venues.
2. `get_vault_exposure`: Live adapter allocations, caps, and utilization per vault.
3. `get_user_position`: User shares, pending redemptions, cost basis, PnL, and SAC balance.
4. `get_safety_alerts`: Live utilization WindDown, pause, and impairment alerts.
5. `get_risk_graph`: Venue dependency graph and dynamic risk scoring.
6. `get_vault_history`: Historical Soroban deposit, withdraw, rebalance, and harvest events.
7. `preview_deposit`: Live `preview_deposit` simulation for any vault.
8. `preview_withdraw`: Live `preview_redeem` simulation and instant idle buffer check.
9. `quote_smart_route`: Compares Direct, 2-Hop and Split routes via `VaneZapper` v2 with the Stellar order book. The order book route takes 2 transactions.
10. `get_fx_rates`: Live global FX rates across 166 ISO-4217 currencies.
11. `get_protocol30_status`: Live 24h timelock, CAP-87 ML-DSA-65 nonce, CAP-84 muxed volume, and Reflector oracle health.
12. `build_deposit_xdr`: Unsigned Soroban deposit XDR (with optional CAP-84 `muxedId`).
13. `build_withdraw_xdr`: Unsigned Soroban withdraw XDR (with optional `minAssetsOut`).
14. `build_zap_deposit_xdr`: Unsigned Soroban Smart Route atomic Zap-In XDR (`direct`, `multi_hop`, or `split`).

## Resources (3)
- `vane://vaults`
- `vane://contracts`
- `vane://fx/rates`
