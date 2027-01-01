export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_RESOURCES = [
  {
    uri: "vane://vaults",
    name: "Vane Multi-Vault Registry & Live State",
    description: "Live TVL, share price, net APY, and active venues for vUSDC, vXLM, and vEUR.",
    mimeType: "application/json",
  },
  {
    uri: "vane://contracts",
    name: "Vane Stellar Contract Registry",
    description: "Live Stellar Testnet router, SAC asset, VaneZapper v2, and pool contract IDs.",
    mimeType: "application/json",
  },
  {
    uri: "vane://fx/rates",
    name: "Live Global FX Rates",
    description: "Live USD-base exchange rates across 166 ISO-4217 currencies.",
    mimeType: "application/json",
  },
];

export const MCP_TOOLS = [
  {
    name: "list_vaults",
    description:
      "List all Vane isolated vaults (vUSDC, vXLM, vEUR) with live on-chain TVL, share price, net APY, and active venue counts.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "get_vault_exposure",
    description:
      "Read live Stellar Testnet vault exposure, share price, utilization, and Soroban adapter allocations for any Vane vault (usdc, xlm, eur).",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_user_position",
    description:
      "Read a user's live vault shares, pending async redemptions, cost basis, unrealized PnL, and underlying wallet SAC balance for a Vane vault.",
    inputSchema: {
      type: "object",
      properties: {
        userAddress: {
          type: "string",
          description: "Stellar G... public key.",
        },
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
      },
      required: ["userAddress"],
      additionalProperties: false,
    },
  },
  {
    name: "get_safety_alerts",
    description:
      "Inspect live on-chain safety alerts across Vane adapters (utilization WindDown, paused state, impaired venues).",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_risk_graph",
    description:
      "Compute the live risk dependency graph, counterparty scores, and safety breakdown for all venues in a Vane vault.",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        paymentTxHash: {
          type: "string",
          description: "Optional 64-hex Stellar Testnet TX hash proving 0.01 XLM x402 payment.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_vault_history",
    description:
      "Share price and high-water mark of a Vane vault over time, taken from its on-chain harvest events. The network keeps about one week of events.",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        range: {
          type: "string",
          enum: ["7D", "30D", "90D", "ALL"],
          description: "Time window for vault ledger history.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "preview_deposit",
    description:
      "Simulate preview_deposit(amount) on the live Stellar Testnet VaneRouter contract and compute expected vault shares.",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        amountUsdc: {
          type: "number",
          description: "Positive deposit amount in the vault's asset (for example 100 or 250.5).",
        },
      },
      required: ["amountUsdc"],
      additionalProperties: false,
    },
  },
  {
    name: "preview_withdraw",
    description:
      "Simulate preview_redeem(shares) on a live Vane vault and check instant idle liquidity buffer availability.",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        shares: {
          type: "number",
          description: "Positive vault share amount to redeem.",
        },
      },
      required: ["shares"],
      additionalProperties: false,
    },
  },
  {
    name: "quote_smart_route",
    description:
      "Compare Direct, 2-Hop and Split routes through VaneZapper v2 with the Stellar order book, and return the one that gives the most vault shares. The order book route takes 2 transactions (swap, then deposit), the others take 1.",
    inputSchema: {
      type: "object",
      properties: {
        fromAsset: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Input asset paid by user.",
        },
        toVault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault to deposit into.",
        },
        amount: {
          type: "number",
          description: "Positive input amount in fromAsset units.",
        },
        slippageBps: {
          type: "number",
          description: "Slippage tolerance in basis points (default 50 = 0.50%).",
        },
      },
      required: ["fromAsset", "toVault", "amount"],
      additionalProperties: false,
    },
  },
  {
    name: "get_fx_rates",
    description:
      "Fetch live global FX rates across 166 ISO-4217 currencies (USD base) and optionally convert an amount.",
    inputSchema: {
      type: "object",
      properties: {
        toCurrency: {
          type: "string",
          description: "Optional 3-letter ISO-4217 currency code (for example IDR, JPY, EUR, GBP).",
        },
        amountUsd: {
          type: "number",
          description: "Optional USD amount to convert into toCurrency.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_protocol30_status",
    description:
      "Verify live Protocol 30 primitives on Stellar Testnet: 24h timelock, CAP-87 ML-DSA-65 PQ Guardian nonce, CAP-84 muxed volume, and Reflector SEP-40 USDC price.",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "build_deposit_xdr",
    description:
      "Build and simulate an unsigned Soroban transaction XDR for depositing into any Vane vault (usdc, xlm, eur; supports optional CAP-84 muxedId).",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        userAddress: {
          type: "string",
          description: "Depositor Stellar G... public key.",
        },
        amountUsdc: {
          type: "number",
          description: "Positive asset amount to deposit.",
        },
        minSharesOut: {
          type: "number",
          description:
            "Optional minimum vault shares out. Default: the previewed shares less 0.5%.",
        },
        muxedId: {
          type: ["string", "integer"],
          description:
            "Optional CAP-84 muxed sub-account ID (u64). Send IDs above 2^53 as a decimal string.",
        },
      },
      required: ["userAddress", "amountUsdc"],
      additionalProperties: false,
    },
  },
  {
    name: "build_withdraw_xdr",
    description:
      "Build and simulate an unsigned Soroban transaction XDR for withdrawing from any Vane vault (usdc, xlm, eur) by burning shares.",
    inputSchema: {
      type: "object",
      properties: {
        vault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault ID (defaults to xlm).",
        },
        userAddress: {
          type: "string",
          description: "Withdrawer Stellar G... public key.",
        },
        shares: {
          type: "number",
          description: "Positive vault share amount to burn.",
        },
        minAssetsOut: {
          type: "number",
          description:
            "Optional minimum underlying asset amount out. Default: the previewed amount less 0.5%.",
        },
        partnerId: {
          type: "number",
          description: "Optional partner attribution ID (uint32).",
        },
      },
      required: ["userAddress", "shares"],
      additionalProperties: false,
    },
  },
  {
    name: "build_zap_deposit_xdr",
    description:
      "Build and simulate an unsigned Soroban transaction XDR for atomic Smart Route cross-asset Zap-In via VaneZapper v2 (auto-selects Direct, 2-Hop, or Split unless routeKind is specified).",
    inputSchema: {
      type: "object",
      properties: {
        userAddress: {
          type: "string",
          description: "Depositor Stellar G... public key.",
        },
        fromAsset: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Input asset paid by user.",
        },
        toVault: {
          type: "string",
          enum: ["usdc", "xlm", "eur"],
          description: "Target vault to receive shares from.",
        },
        amount: {
          type: "number",
          description: "Positive input amount in fromAsset units.",
        },
        slippageBps: {
          type: "number",
          description: "Slippage tolerance in basis points (default 50).",
        },
        routeKind: {
          type: "string",
          enum: ["best", "direct", "multi_hop", "split"],
          description: "Optional route override (defaults to best).",
        },
      },
      required: ["userAddress", "fromAsset", "toVault", "amount"],
      additionalProperties: false,
    },
  },
];

export function getMcpManifest() {
  return {
    name: "vane-protocol-mcp",
    version: "2.0.0",
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http",
    endpoint: "/api/mcp",
    connectors: {
      streamableHttp: "https://vane.aethereal.top/api/mcp",
      stdioSource: "https://github.com/Aethereal-Collective/Vane/tree/main/packages/mcp",
    },
    tools: MCP_TOOLS,
    resources: MCP_RESOURCES,
  };
}
