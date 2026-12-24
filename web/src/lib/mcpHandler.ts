import {
  Account,
  Address,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc as SorobanRpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  fetchLiveOnChainExposure,
  fetchLiveSafetyAlerts,
  fetchLiveVaultHistory,
  resolveVaultParam,
} from "./apiHandlers.js";

const DEFAULT_ROUTER_ID = "CCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNDZTT";
const DEFAULT_ASSET_ID =
  process.env.VITE_VANE_ASSET_ID ||
  "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC";
const SHARE_SYMBOL =
  DEFAULT_ASSET_ID === "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"
    ? "vXLM"
    : "vUSDC";
const ASSET_SYMBOL = SHARE_SYMBOL === "vXLM" ? "XLM" : "USDC";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const REFLECTOR_ORACLE_ID = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STROOPS = 10_000_000;

export const MCP_PROTOCOL_VERSION = "2024-11-05";

export const MCP_TOOLS = [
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
    name: "get_vault_history",
    description:
      "Query historical on-chain Soroban deposit, withdraw, rebalance, and harvest events for a Vane vault.",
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
      `Simulate preview_deposit(amount) on the live Stellar Testnet VaneRouter contract and compute expected vault shares.`,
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
          description: `Positive deposit amount in the vault's asset (for example 100 or 250.5).`,
        },
      },
      required: ["amountUsdc"],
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
      `Build and simulate an unsigned Soroban transaction XDR for depositing ${ASSET_SYMBOL} into the Vane vault (supports optional CAP-84 muxedId).`,
    inputSchema: {
      type: "object",
      properties: {
        userAddress: {
          type: "string",
          description: "Depositor Stellar G... public key.",
        },
        amountUsdc: {
          type: "number",
          description: `Positive ${ASSET_SYMBOL} amount to deposit.`,
        },
        minSharesOut: {
          type: "number",
          description: `Optional minimum ${SHARE_SYMBOL} shares out (slippage protection).`,
        },
        muxedId: {
          type: "number",
          description: "Optional CAP-84 muxed sub-account ID (u64).",
        },
      },
      required: ["userAddress", "amountUsdc"],
      additionalProperties: false,
    },
  },
  {
    name: "build_withdraw_xdr",
    description:
      `Build and simulate an unsigned Soroban transaction XDR for withdrawing ${ASSET_SYMBOL} from the Vane vault by burning ${SHARE_SYMBOL} shares.`,
    inputSchema: {
      type: "object",
      properties: {
        userAddress: {
          type: "string",
          description: "Withdrawer Stellar G... public key.",
        },
        shares: {
          type: "number",
          description: `Positive ${SHARE_SYMBOL} share amount to burn.`,
        },
        minAssetsOut: {
          type: "number",
          description: `Optional minimum ${ASSET_SYMBOL} assets out (slippage protection).`,
        },
      },
      required: ["userAddress", "shares"],
      additionalProperties: false,
    },
  },
];

async function simSorobanRead<T>(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  const contract = new Contract(contractId);
  const tx = new TransactionBuilder(new Account(DUMMY_SOURCE, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(30)
    .build();

  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: tx.toXDR() },
    }),
  });
  if (!res.ok) {
    throw new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
  }
  const json = (await res.json()) as {
    error?: { message?: string };
    result?: { error?: string; results?: Array<{ xdr?: string }> };
  };
  if (json.error) throw new Error(json.error.message || `Soroban RPC error (${method})`);
  if (json.result?.error) throw new Error(json.result.error);
  const retvalXdr = json.result?.results?.[0]?.xdr;
  if (!retvalXdr) throw new Error(`No simulation result for ${method}`);
  return scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64")) as T;
}

export interface JsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string };
}

export function getMcpManifest() {
  return {
    name: "vane-protocol-mcp",
    version: "1.0.0",
    protocolVersion: MCP_PROTOCOL_VERSION,
    transport: "streamable-http",
    endpoint: "/api/mcp",
    tools: MCP_TOOLS,
  };
}

export async function handleMcpRpcRequest(
  req: JsonRpcRequest,
  env: Record<string, string | undefined> = {}
): Promise<JsonRpcResponse> {
  const id = req.id ?? null;
  const method = req.method;
  const rpcUrl = env.SOROBAN_RPC_URL || DEFAULT_RPC_URL;
  const routerId = env.VITE_VANE_ROUTER_ID || env.VANE_ROUTER_ID || DEFAULT_ROUTER_ID;

  if (req.jsonrpc !== "2.0" || !method) {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 Request" },
    };
  }

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "vane-protocol-mcp", version: "1.0.0" },
      },
    };
  }

  if (method === "notifications/initialized" || method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (method !== "tools/call") {
    return {
      jsonrpc: "2.0",
      id,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  }

  const toolName = String(req.params?.name || "");
  const args = (req.params?.arguments as Record<string, unknown> | undefined) ?? {};
  const vaultParam = typeof args.vault === "string" ? args.vault : undefined;
  const resolvedVault = resolveVaultParam(vaultParam, env);
  const activeRouterId = resolvedVault.routerId || routerId;

  try {
    let payload: unknown;

    if (toolName === "get_vault_exposure") {
      const out = await fetchLiveOnChainExposure(env, vaultParam);
      if (out.status !== 200) throw new Error(JSON.stringify(out.body));
      payload = out.body;
    } else if (toolName === "get_safety_alerts") {
      const out = await fetchLiveSafetyAlerts(env, vaultParam);
      if (out.status !== 200) throw new Error(JSON.stringify(out.body));
      payload = out.body;
    } else if (toolName === "get_vault_history") {
      const range = String(args.range || "30D").toUpperCase();
      const days = range === "7D" ? 7 : range === "90D" ? 90 : range === "ALL" ? 365 : 30;
      const out = await fetchLiveVaultHistory(env, days, vaultParam);
      if (out.status !== 200) throw new Error(JSON.stringify(out.body));
      payload = out.body;
    } else if (toolName === "preview_deposit") {
      const amountUsdc = Number(args.amountUsdc);
      if (!Number.isFinite(amountUsdc) || amountUsdc <= 0 || amountUsdc > 1_000_000_000) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "amountUsdc must be a positive number." }],
          },
        };
      }
      const stroops = BigInt(Math.round(amountUsdc * STROOPS));
      const [rawShares, exposure] = await Promise.all([
        simSorobanRead<bigint>(activeRouterId ? rpcUrl : DEFAULT_RPC_URL, activeRouterId, "preview_deposit", [
          nativeToScVal(stroops, { type: "i128" }),
        ]),
        fetchLiveOnChainExposure(env, vaultParam),
      ]);
      const sharesOut = Number(rawShares) / STROOPS;
      payload = {
        vaultId: resolvedVault.id,
        shareSymbol: resolvedVault.shareSymbol,
        routerId: activeRouterId,
        amount: amountUsdc,
        sharesOut,
        exchangeRate: sharesOut > 0 ? amountUsdc / sharesOut : 1,
        activeAdapters:
          exposure.status === 200
            ? (exposure.body as { exposures?: unknown[] }).exposures?.length ?? 0
            : null,
      };
    } else if (toolName === "get_protocol30_status") {
      const usdcAsset = xdr.ScVal.scvVec([
        xdr.ScVal.scvSymbol("Other"),
        xdr.ScVal.scvSymbol("USDC"),
      ]);
      const [timelockSeconds, pqNonce, muxed1042Vol, oracleDec, oracleUsdc, onChainOracle, alertsOut] =
        await Promise.all([
          simSorobanRead<bigint | number>(rpcUrl, routerId, "timelock_seconds"),
          simSorobanRead<bigint | number>(rpcUrl, routerId, "guardian_pq_nonce"),
          simSorobanRead<bigint | number>(rpcUrl, routerId, "muxed_volume", [
            nativeToScVal(1042, { type: "u64" }),
          ]),
          simSorobanRead<number>(rpcUrl, REFLECTOR_ORACLE_ID, "decimals"),
          simSorobanRead<{ price: bigint; timestamp: bigint }>(
            rpcUrl,
            REFLECTOR_ORACLE_ID,
            "lastprice",
            [usdcAsset]
          ),
          simSorobanRead<{
            spot_price_1e7: bigint;
            twap_price_1e7: bigint;
            timestamp: bigint;
            healthy: boolean;
          }>(rpcUrl, routerId, "check_oracle_health").catch(() => null),
          fetchLiveSafetyAlerts(env).catch(() => null),
        ]);
      payload = {
        routerId,
        network: "testnet",
        timelockSeconds: Number(timelockSeconds),
        cap87PqGuardianNonce: Number(pqNonce),
        cap84Muxed1042VolumeUsdc: Number(muxed1042Vol) / STROOPS,
        onChainOracleGuard: onChainOracle
          ? {
              healthy: Boolean(onChainOracle.healthy),
              spotPriceUsd: Number(onChainOracle.spot_price_1e7) / 1e7,
              twapPriceUsd: Number(onChainOracle.twap_price_1e7) / 1e7,
            }
          : null,
        contractTtlMinDays:
          alertsOut && alertsOut.status === 200 ? alertsOut.body.ttlHealth?.minRemainingDays ?? null : null,
        reflectorOracle: {
          contractId: REFLECTOR_ORACLE_ID,
          usdcPriceUsd: Number(oracleUsdc.price) / 10 ** Number(oracleDec),
          timestamp: Number(oracleUsdc.timestamp),
        },
      };
    } else if (toolName === "build_deposit_xdr") {
      const userAddress = String(args.userAddress || "").trim();
      const amountUsdc = Number(args.amountUsdc);
      const minSharesOut = args.minSharesOut != null ? Number(args.minSharesOut) : 0;
      if (!StrKey.isValidEd25519PublicKey(userAddress)) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "userAddress must be a valid Stellar G... public key." }],
          },
        };
      }
      if (!Number.isFinite(amountUsdc) || amountUsdc <= 0 || amountUsdc > 1_000_000_000) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "amountUsdc must be a positive number." }],
          },
        };
      }
      const stroops = BigInt(Math.round(amountUsdc * STROOPS));
      const minSharesStroops = BigInt(Math.max(0, Math.round(minSharesOut * STROOPS)));
      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(userAddress);
      const contract = new Contract(routerId);
      const userSc = new Address(userAddress).toScVal();
      const hasMuxed = args.muxedId != null && Number.isFinite(Number(args.muxedId));
      const method = hasMuxed ? "deposit_muxed" : "deposit";
      const opArgs = hasMuxed
        ? [
            userSc,
            xdr.ScVal.scvAddress(
              xdr.ScAddress.scAddressTypeMuxedAccount(
                new xdr.MuxedAccountMed25519({
                  id: xdr.Uint64.fromString(String(Math.trunc(Number(args.muxedId)))),
                  ed25519: StrKey.decodeContract(routerId),
                })
              )
            ),
            nativeToScVal(stroops, { type: "i128" }),
            nativeToScVal(minSharesStroops, { type: "i128" }),
          ]
        : [userSc, nativeToScVal(stroops, { type: "i128" })];

      const built = new TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call(method, ...opArgs))
        .setTimeout(180)
        .build();
      const prepared = await server.prepareTransaction(built);
      payload = {
        networkPassphrase: Networks.TESTNET,
        routerId,
        method,
        amountUsdc,
        unsignedXdr: prepared.toXDR(),
      };
    } else if (toolName === "build_withdraw_xdr") {
      const userAddress = String(args.userAddress || "").trim();
      const shares = Number(args.shares);
      const minAssetsOut = args.minAssetsOut != null ? Number(args.minAssetsOut) : 0;
      if (!StrKey.isValidEd25519PublicKey(userAddress)) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "userAddress must be a valid Stellar G... public key." }],
          },
        };
      }
      if (!Number.isFinite(shares) || shares <= 0 || shares > 1_000_000_000) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "shares must be a positive number." }],
          },
        };
      }
      const shareStroops = BigInt(Math.round(shares * STROOPS));
      const minAssetsStroops = BigInt(Math.max(0, Math.round(minAssetsOut * STROOPS)));
      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(userAddress);
      const contract = new Contract(routerId);
      const method = minAssetsStroops > 0n ? "withdraw_min" : "withdraw";
      const opArgs =
        minAssetsStroops > 0n
          ? [
              new Address(userAddress).toScVal(),
              nativeToScVal(shareStroops, { type: "i128" }),
              nativeToScVal(minAssetsStroops, { type: "i128" }),
            ]
          : [new Address(userAddress).toScVal(), nativeToScVal(shareStroops, { type: "i128" })];

      const built = new TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call(method, ...opArgs))
        .setTimeout(180)
        .build();
      const prepared = await server.prepareTransaction(built);
      payload = {
        networkPassphrase: Networks.TESTNET,
        routerId,
        method,
        shares,
        unsignedXdr: prepared.toXDR(),
      };
    } else {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${toolName}` },
      };
    }

    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      },
    };
  } catch (err) {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        isError: true,
        content: [
          {
            type: "text",
            text: err instanceof Error ? err.message : "Tool execution failed",
          },
        ],
      },
    };
  }
}
