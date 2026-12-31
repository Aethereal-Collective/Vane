import { withRpcRetry } from "./rpcRetry.js";
import { withVaultHeadroom } from "./headroom.js";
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
  handleRiskGraphRequest,
  parseVaultKey,
  resolveVaultParam,
} from "./apiHandlers.js";
import { buildLiveRiskProfile } from "./riskGraph.js";

function crc16Xmodem(buf: Uint8Array): number {
  let crc = 0;
  for (const byte of buf) {
    crc ^= byte << 8;
    for (let i = 0; i < 8; i++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc;
}

function base32Encode(buf: Uint8Array): string {
  const alpha = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += alpha[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += alpha[(value << (5 - bits)) & 31];
  return out;
}

/** A wrong sub-account ID credits someone else, so nothing is rounded or guessed. */
export function isU64(raw: unknown): boolean {
  if (typeof raw === "number") return Number.isSafeInteger(raw) && raw >= 0;
  return typeof raw === "string" && /^\d{1,20}$/.test(raw) && BigInt(raw) < 2n ** 64n;
}

function encodeMuxedContractAddress(contractId: string, muxedId: number | bigint): string {
  const rawContract = StrKey.decodeContract(contractId);
  const idBytes = new Uint8Array(8);
  new DataView(idBytes.buffer).setBigUint64(0, BigInt(muxedId), false);
  const payload = new Uint8Array(1 + rawContract.length + 8);
  payload[0] = 22 << 3;
  payload.set(rawContract, 1);
  payload.set(idBytes, 1 + rawContract.length);
  const crc = crc16Xmodem(payload);
  const full = new Uint8Array(payload.length + 2);
  full.set(payload, 0);
  full[payload.length] = crc & 0xff;
  full[payload.length + 1] = (crc >> 8) & 0xff;
  return base32Encode(full);
}

const DEFAULT_ROUTER_ID = "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3";
const VANE_ZAPPER_ID = "CBNGQQMKT4TV76SXFQHWBNXKPDGLBT5GVOT72RSPDMY2MCA27T7OBHB7";
const DEFAULT_RPC_URL = "https://soroban-testnet.stellar.org";
const REFLECTOR_ORACLE_ID = "CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63";
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const STROOPS = 10_000_000;

type VaultKey = "usdc" | "xlm" | "eur";

const VAULT_ASSETS: Record<VaultKey, { assetId: string; assetSymbol: string; shareSymbol: string }> = {
  usdc: {
    assetId: "CAQCFVLOBK5GIULPNZRGATJJMIZL5BSP7X5YJVMGCPTUEPFM4AVSRCJU",
    assetSymbol: "USDC",
    shareSymbol: "vUSDC",
  },
  xlm: {
    assetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    assetSymbol: "XLM",
    shareSymbol: "vXLM",
  },
  eur: {
    assetId: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
    assetSymbol: "EUR",
    shareSymbol: "vEUR",
  },
};

const SOROSWAP_ZAP_PAIRS: Record<string, string> = {
  "usdc-xlm": "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V",
  "xlm-usdc": "CBR76WMT6J733CCVBP23M2EL5QGP5HXLPEFNFZGZ7IB6QHOJAHP7YM3V",
  "usdc-eur": "CAKF65K72WQ5N3LOSDX3GRLZQPN5D2MJVTXJBF4J3EZNLH4GTX4PKEIW",
  "eur-usdc": "CAKF65K72WQ5N3LOSDX3GRLZQPN5D2MJVTXJBF4J3EZNLH4GTX4PKEIW",
  "eur-xlm": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
  "xlm-eur": "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
};

function requireVaultKey(raw: unknown, field: string): VaultKey {
  const key = parseVaultKey(raw == null ? "" : String(raw));
  if (!key) throw new Error(`${field} is required: usdc, xlm or eur.`);
  return key;
}

const DEFAULT_SLIPPAGE_BPS = 50;

export function parseSlippageBps(raw: unknown): number {
  if (raw == null) return DEFAULT_SLIPPAGE_BPS;
  const bps = Number(raw);
  if (!Number.isInteger(bps) || bps < 1 || bps > 2_000) {
    throw new Error("slippageBps must be a whole number from 1 to 2000.");
  }
  return bps;
}

/** The caller's own minimum, or the previewed amount less the default slippage. Never "no minimum". */
export function minimumStroops(raw: unknown, field: string, previewed: bigint): bigint {
  if (raw == null) {
    const min = (previewed * BigInt(10_000 - DEFAULT_SLIPPAGE_BPS)) / 10_000n;
    return min > 0n ? min : 1n;
  }
  const units = Number(raw);
  const stroops = Number.isFinite(units) ? Math.round(units * STROOPS) : 0;
  if (stroops <= 0) throw new Error(`${field} must be a positive number.`);
  return BigInt(stroops);
}

function getZapTopology(fromVault: VaultKey, toVault: VaultKey) {
  if (fromVault === toVault) return null;
  const midVault = (["usdc", "xlm", "eur"] as const).find(
    (v) => v !== fromVault && v !== toVault
  );
  if (!midVault) return null;
  return {
    fromVault,
    toVault,
    midVault,
    directPair: SOROSWAP_ZAP_PAIRS[`${fromVault}-${toVault}`],
    pairA: SOROSWAP_ZAP_PAIRS[`${fromVault}-${midVault}`],
    pairB: SOROSWAP_ZAP_PAIRS[`${midVault}-${toVault}`],
  };
}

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
          description: "Optional minimum vault shares out. Default: the previewed shares less 0.5%.",
        },
        muxedId: {
          type: ["string", "integer"],
          description: "Optional CAP-84 muxed sub-account ID (u64). Send IDs above 2^53 as a decimal string.",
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
          description: "Optional minimum underlying asset amount out. Default: the previewed amount less 0.5%.",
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

function simSorobanRead<T>(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[] = []
): Promise<T> {
  return withRpcRetry(() => simSorobanOnce<T>(rpcUrl, contractId, method, args));
}

async function simSorobanOnce<T>(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: xdr.ScVal[]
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

async function fetchLiveFxSummary(): Promise<{
  base: string;
  count: number;
  rates: Record<string, number>;
}> {
  const res = await fetch("https://open.er-api.com/v6/latest/USD");
  if (!res.ok) throw new Error(`FX API HTTP ${res.status}`);
  const json = (await res.json()) as { result?: string; rates?: Record<string, number> };
  const rates = json.rates ?? { USD: 1 };
  return {
    base: "USD",
    count: Object.keys(rates).length,
    rates,
  };
}

const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";
const CLASSIC_ASSETS: Record<VaultKey, string> = {
  usdc: "USDC:GATALTGTWIOT6BUDBCZM3Q4OQ4BO2COLOAZ7IYSKPLC2PMSOPPGF5V56",
  xlm: "native",
  eur: "EURC:GB3Q6QDZYTHWT7E5PVS3W7FUT5GVAFC5KSZFFLPU25GO7VTC3NM2ZTVO",
};

/** The route the app also offers: swap on the Stellar order book, then deposit. Null when Horizon has no path. */
async function quoteOrderBook(
  rpcUrl: string,
  routerId: string,
  fromVault: VaultKey,
  toVault: VaultKey,
  amount: number
) {
  const [code, issuer] = CLASSIC_ASSETS[fromVault].split(":");
  const bestOut = async (sourceAmount: number): Promise<number> => {
    const params = new URLSearchParams({
      source_amount: sourceAmount.toFixed(7),
      destination_assets: CLASSIC_ASSETS[toVault],
      source_asset_type: issuer ? "credit_alphanum4" : "native",
      ...(issuer ? { source_asset_code: code, source_asset_issuer: issuer } : {}),
    });
    const res = await fetch(`${HORIZON_TESTNET}/paths/strict-send?${params}`, {
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return 0;
    const json = (await res.json()) as {
      _embedded?: { records?: Array<{ destination_amount?: string }> };
    };
    return Math.max(
      0,
      ...(json._embedded?.records ?? []).map((x) => Number(x.destination_amount) || 0)
    );
  };
  try {
    // A hundredth of the trade shows the price before the trade moves it.
    const probe = Math.min(amount, Math.max(0.1, amount / 100));
    const [amountOut, probeOut] = await Promise.all([
      bestOut(amount),
      bestOut(probe).catch(() => 0),
    ]);
    if (amountOut <= 0) return null;
    const shares = await simSorobanRead<bigint>(rpcUrl, routerId, "preview_deposit", [
      nativeToScVal(BigInt(Math.round(amountOut * STROOPS)), { type: "i128" }),
    ]);
    return {
      kind: "sdex" as const,
      transactions: 2,
      amountOut,
      estimatedShares: Number(shares) / STROOPS,
      priceImpactPct:
        probeOut > 0
          ? Math.max(0, Math.round((1 - amountOut / amount / (probeOut / probe)) * 10_000) / 100)
          : null,
    };
  } catch {
    return null;
  }
}

async function quoteSmartRouteOnChain(
  rpcUrl: string,
  env: Record<string, string | undefined>,
  fromVault: VaultKey,
  toVault: VaultKey,
  amount: number,
  slippageBps: number
) {
  const topo = getZapTopology(fromVault, toVault);
  if (!topo) {
    throw new Error("fromAsset and toVault must be different assets.");
  }
  const toResolved = resolveVaultParam(toVault, env);
  const stroops = BigInt(Math.round(amount * STROOPS));
  const raw = await simSorobanRead<Record<string, unknown>>(
    rpcUrl,
    VANE_ZAPPER_ID,
    "quote_best_route",
    [
      new Address(VAULT_ASSETS[fromVault].assetId).toScVal(),
      nativeToScVal(stroops, { type: "i128" }),
      new Address(toResolved.routerId).toScVal(),
      new Address(topo.directPair).toScVal(),
      new Address(topo.pairA).toScVal(),
      new Address(VAULT_ASSETS[topo.midVault].assetId).toScVal(),
      new Address(topo.pairB).toScVal(),
    ]
  );

  const slipFactor = 1 - slippageBps / 10_000;
  const bestKindNum = Number(raw.best_kind ?? 0);
  const bestKind = bestKindNum === 1 ? "multi_hop" : bestKindNum === 2 ? "split" : "direct";
  const bestAmountOut = Number(raw.best_amount_out ?? 0);
  const bestEstimatedShares = Number(raw.best_estimated_shares ?? 0);

  return {
    zapperId: VANE_ZAPPER_ID,
    fromAsset: VAULT_ASSETS[fromVault].assetSymbol,
    toVault: toResolved.shareSymbol,
    amountIn: amount,
    slippageBps,
    bestRoute: {
      kind: bestKind,
      directBps: Number(raw.best_direct_bps ?? 10_000),
      amountOut: bestAmountOut / STROOPS,
      estimatedShares: bestEstimatedShares / STROOPS,
      priceImpactPct: Number(raw.best_price_impact_bps ?? 0) / 100,
      minSwappedOutStroops: Math.max(1, Math.floor(bestAmountOut * slipFactor)),
      minSharesOutStroops: Math.max(1, Math.floor(bestEstimatedShares * slipFactor)),
    },
    candidates: {
      direct: {
        amountOut: Number(raw.direct_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.direct_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.direct_price_impact_bps ?? 0) / 100,
      },
      multiHop: {
        midAsset: VAULT_ASSETS[topo.midVault].assetSymbol,
        amountOut: Number(raw.multi_hop_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.multi_hop_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.multi_hop_price_impact_bps ?? 0) / 100,
      },
      split: {
        directBps: Number(raw.split_direct_bps ?? 0),
        amountOut: Number(raw.split_amount_out ?? 0) / STROOPS,
        estimatedShares: Number(raw.split_estimated_shares ?? 0) / STROOPS,
        priceImpactPct: Number(raw.split_price_impact_bps ?? 0) / 100,
      },
    },
    topology: topo,
    rawComparison: {
      directAmountOut: Number(raw.direct_amount_out ?? 0),
      directEstimatedShares: Number(raw.direct_estimated_shares ?? 0),
      multiHopAmountOut: Number(raw.multi_hop_amount_out ?? 0),
      multiHopEstimatedShares: Number(raw.multi_hop_estimated_shares ?? 0),
      splitAmountOut: Number(raw.split_amount_out ?? 0),
      splitEstimatedShares: Number(raw.split_estimated_shares ?? 0),
      splitDirectBps: Number(raw.split_direct_bps ?? 0),
    },
  };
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

export async function handleMcpRpcRequest(
  req: JsonRpcRequest,
  env: Record<string, string | undefined> = {}
): Promise<JsonRpcResponse> {
  const id = req?.id ?? null;
  const method = req?.method;
  const rpcUrl = env.SOROBAN_RPC_URL || DEFAULT_RPC_URL;
  const routerId = env.VITE_VANE_ROUTER_ID || env.VANE_ROUTER_ID || DEFAULT_ROUTER_ID;

  if (req?.jsonrpc !== "2.0" || !method) {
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
        capabilities: {
          tools: { listChanged: false },
          resources: { listChanged: false },
        },
        serverInfo: { name: "vane-protocol-mcp", version: "2.0.0" },
      },
    };
  }

  if (method === "notifications/initialized" || method === "ping") {
    return { jsonrpc: "2.0", id, result: {} };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }

  if (method === "resources/list") {
    return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
  }

  if (method === "resources/read") {
    const uri = String(req.params?.uri || "");
    try {
      let data: unknown;
      if (uri === "vane://vaults") {
        const list = await Promise.all(
          (["usdc", "xlm", "eur"] as const).map(async (v) => {
            const out = await fetchLiveOnChainExposure(env, v);
            return out.status === 200 ? out.body : { vaultId: v, error: out.body };
          })
        );
        data = { network: "testnet", vaults: list };
      } else if (uri === "vane://contracts") {
        data = {
          network: "testnet",
          zapperV2: VANE_ZAPPER_ID,
          reflectorOracle: REFLECTOR_ORACLE_ID,
          vaults: {
            usdc: { ...resolveVaultParam("usdc", env), ...VAULT_ASSETS.usdc },
            xlm: { ...resolveVaultParam("xlm", env), ...VAULT_ASSETS.xlm },
            eur: { ...resolveVaultParam("eur", env), ...VAULT_ASSETS.eur },
          },
          swapPairs: SOROSWAP_ZAP_PAIRS,
        };
      } else if (uri === "vane://fx/rates") {
        data = await fetchLiveFxSummary();
      } else {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: -32602, message: `Unknown resource URI: ${uri}` },
        };
      }
      return {
        jsonrpc: "2.0",
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: "application/json",
              text: JSON.stringify(data, null, 2),
            },
          ],
        },
      };
    } catch (err) {
      return {
        jsonrpc: "2.0",
        id,
        error: {
          code: -32603,
          message: err instanceof Error ? err.message : "Failed to read resource",
        },
      };
    }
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

  try {
    const vaultParam = args.vault == null ? undefined : String(args.vault);
    const resolvedVault = resolveVaultParam(vaultParam, env);
    const activeRouterId = resolvedVault.routerId || routerId;
    let payload: unknown;

    if (toolName === "list_vaults") {
      const vaults = await Promise.all(
        (["usdc", "xlm", "eur"] as const).map(async (v) => {
          const out = await fetchLiveOnChainExposure(env, v);
          return out.status === 200 ? out.body : { vaultId: v, error: out.body };
        })
      );
      payload = { network: "testnet", vaults };
    } else if (toolName === "get_vault_exposure") {
      const out = await fetchLiveOnChainExposure(env, vaultParam);
      if (out.status !== 200) throw new Error(JSON.stringify(out.body));
      payload = out.body;
    } else if (toolName === "get_user_position") {
      const userAddress = String(args.userAddress || "").trim();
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
      const vKey = resolvedVault.id;
      const userSc = new Address(userAddress).toScVal();
      const [posRaw, sacBalRaw] = await Promise.all([
        simSorobanRead<Record<string, unknown>>(rpcUrl, activeRouterId, "get_user_position", [
          userSc,
        ]),
        simSorobanRead<bigint>(rpcUrl, VAULT_ASSETS[vKey].assetId, "balance", [userSc]).catch(
          () => 0n
        ),
      ]);
      payload = {
        vaultId: resolvedVault.id,
        shareSymbol: resolvedVault.shareSymbol,
        assetSymbol: resolvedVault.assetSymbol,
        userAddress,
        shares: Number(posRaw.shares ?? 0) / STROOPS,
        pendingRedeemShares: Number(posRaw.pending_redeem_shares ?? 0) / STROOPS,
        costBasisAssets: Number(posRaw.cost_basis_assets ?? 0) / STROOPS,
        currentValueAssets: Number(posRaw.current_value_assets ?? 0) / STROOPS,
        unrealizedPnlAssets: Number(posRaw.unrealized_pnl_assets ?? 0) / STROOPS,
        walletAssetBalance: Number(sacBalRaw) / STROOPS,
      };
    } else if (toolName === "get_safety_alerts") {
      const out = await fetchLiveSafetyAlerts(env, vaultParam);
      if (out.status !== 200) throw new Error(JSON.stringify(out.body));
      payload = out.body;
    } else if (toolName === "get_risk_graph") {
      const paymentTxHash = args.paymentTxHash ? String(args.paymentTxHash).trim() : undefined;
      const x402Res = await handleRiskGraphRequest(paymentTxHash, env, {}, vaultParam);
      if (x402Res.status !== 200) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [
              {
                type: "text",
                text: JSON.stringify(x402Res.body, null, 2),
              },
            ],
          },
        };
      }
      payload = x402Res.body;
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
        simSorobanRead<bigint>(rpcUrl, activeRouterId, "preview_deposit", [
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
    } else if (toolName === "preview_withdraw") {
      const shares = Number(args.shares);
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
      const stroops = BigInt(Math.round(shares * STROOPS));
      const [rawAssets, state] = await Promise.all([
        simSorobanRead<bigint>(rpcUrl, activeRouterId, "preview_redeem", [
          nativeToScVal(stroops, { type: "i128" }),
        ]),
        simSorobanRead<{ idle_assets?: bigint }>(rpcUrl, activeRouterId, "get_vault_state"),
      ]);
      const assetsOut = Number(rawAssets) / STROOPS;
      const idleAssets = Number(state.idle_assets ?? 0) / STROOPS;
      payload = {
        vaultId: resolvedVault.id,
        shareSymbol: resolvedVault.shareSymbol,
        assetSymbol: resolvedVault.assetSymbol,
        sharesIn: shares,
        assetsOut,
        idleBufferAssets: idleAssets,
        instantFromIdleBuffer: assetsOut <= idleAssets,
      };
    } else if (toolName === "quote_smart_route") {
      const fromVault = requireVaultKey(args.fromAsset, "fromAsset");
      const toVault = requireVaultKey(args.toVault, "toVault");
      const amount = Number(args.amount);
      const slippageBps = parseSlippageBps(args.slippageBps);
      if (fromVault === toVault) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "fromAsset and toVault must be different assets." }],
          },
        };
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "amount must be a positive number." }],
          },
        };
      }
      const [quote, orderBook] = await Promise.all([
        quoteSmartRouteOnChain(rpcUrl, env, fromVault, toVault, amount, slippageBps),
        quoteOrderBook(
          rpcUrl,
          resolveVaultParam(toVault, env).routerId,
          fromVault,
          toVault,
          amount
        ),
      ]);
      payload = {
        zapperId: quote.zapperId,
        fromAsset: quote.fromAsset,
        toVault: quote.toVault,
        amountIn: quote.amountIn,
        slippageBps: quote.slippageBps,
        bestRoute:
          orderBook && orderBook.estimatedShares > quote.bestRoute.estimatedShares
            ? orderBook
            : { ...quote.bestRoute, transactions: 1 },
        candidates: { ...quote.candidates, orderBook },
      };
    } else if (toolName === "get_fx_rates") {
      const fx = await fetchLiveFxSummary();
      const toCurrency =
        typeof args.toCurrency === "string" && args.toCurrency.trim()
          ? args.toCurrency.trim().toUpperCase()
          : null;
      const amountUsd = args.amountUsd != null ? Number(args.amountUsd) : null;
      if (toCurrency) {
        const rate = fx.rates[toCurrency];
        if (!rate) {
          return {
            jsonrpc: "2.0",
            id,
            result: {
              isError: true,
              content: [{ type: "text", text: `Unsupported currency code: ${toCurrency}` }],
            },
          };
        }
        payload = {
          base: fx.base,
          toCurrency,
          rate,
          convertedAmount: amountUsd != null && Number.isFinite(amountUsd) ? amountUsd * rate : null,
        };
      } else {
        payload = fx;
      }
    } else if (toolName === "get_protocol30_status") {
      const makeOtherAsset = (sym: string) =>
        xdr.ScVal.scvVec([xdr.ScVal.scvSymbol("Other"), xdr.ScVal.scvSymbol(sym)]);
      const [timelockSeconds, pqNonce, muxed1042Vol, oracleDec, oracleUsdc, oracleXlm, oracleEurc, onChainOracle, alertsOut] =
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
            [makeOtherAsset("USDC")]
          ),
          simSorobanRead<{ price: bigint; timestamp: bigint } | null>(
            rpcUrl,
            REFLECTOR_ORACLE_ID,
            "lastprice",
            [makeOtherAsset("XLM")]
          ).catch(() => null),
          simSorobanRead<{ price: bigint; timestamp: bigint } | null>(
            rpcUrl,
            REFLECTOR_ORACLE_ID,
            "lastprice",
            [makeOtherAsset("EURC")]
          ).catch(() => null),
          simSorobanRead<{
            spot_price_1e7: bigint;
            twap_price_1e7: bigint;
            timestamp: bigint;
            healthy: boolean;
          }>(rpcUrl, routerId, "check_oracle_health").catch(() => null),
          fetchLiveSafetyAlerts(env).catch(() => null),
        ]);
      const oracleScale = 10 ** Number(oracleDec);
      payload = {
        routerId,
        network: "testnet",
        timelockSeconds: Number(timelockSeconds),
        cap87PqGuardianNonce: Number(pqNonce),
        cap84Muxed1042Volume: Number(muxed1042Vol) / STROOPS,
        assetSymbol: "XLM",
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
          usdcPriceUsd: Number(oracleUsdc.price) / oracleScale,
          xlmPriceUsd: oracleXlm ? Number(oracleXlm.price) / oracleScale : null,
          eurcPriceUsd: oracleEurc ? Number(oracleEurc.price) / oracleScale : null,
          timestamp: Number(oracleUsdc.timestamp),
        },
      };
    } else if (toolName === "build_deposit_xdr") {
      const userAddress = String(args.userAddress || "").trim();
      const amountUsdc = Number(args.amountUsdc);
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
      const minSharesStroops = minimumStroops(
        args.minSharesOut,
        "minSharesOut",
        await simSorobanRead<bigint>(rpcUrl, activeRouterId, "preview_deposit", [
          nativeToScVal(stroops, { type: "i128" }),
        ])
      );
      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(userAddress);
      const contract = new Contract(activeRouterId);
      const userSc = new Address(userAddress).toScVal();
      const hasMuxed = args.muxedId != null;
      if (hasMuxed && !isU64(args.muxedId)) {
        throw new Error("muxedId must be a whole number from 0 to 18446744073709551615. Send large IDs as a string.");
      }
      const methodName = hasMuxed ? "deposit_muxed" : "deposit_with_partner";
      const opArgs = hasMuxed
        ? [
            userSc,
            new Address(encodeMuxedContractAddress(activeRouterId, BigInt(args.muxedId as string | number))).toScVal(),
            nativeToScVal(stroops, { type: "i128" }),
            nativeToScVal(minSharesStroops, { type: "i128" }),
          ]
        : [
            userSc,
            nativeToScVal(stroops, { type: "i128" }),
            nativeToScVal(minSharesStroops, { type: "i128" }),
            nativeToScVal(0, { type: "u32" }),
          ];

      const built = new TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call(methodName, ...opArgs))
        .setTimeout(180)
        .build();
      const prepared = SorobanRpc.assembleTransaction(
        built,
        await withVaultHeadroom(server, Networks.TESTNET, userAddress, activeRouterId, await withRpcRetry(() => server.simulateTransaction(built)))
      ).build();
      payload = {
        networkPassphrase: Networks.TESTNET,
        vaultId: resolvedVault.id,
        shareSymbol: resolvedVault.shareSymbol,
        routerId: activeRouterId,
        method: methodName,
        amount: amountUsdc,
        minSharesOut: Number(minSharesStroops) / STROOPS,
        unsignedXdr: prepared.toXDR(),
      };
    } else if (toolName === "build_withdraw_xdr") {
      const userAddress = String(args.userAddress || "").trim();
      const shares = Number(args.shares);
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
      const minAssetsStroops = minimumStroops(
        args.minAssetsOut,
        "minAssetsOut",
        await simSorobanRead<bigint>(rpcUrl, activeRouterId, "preview_redeem", [
          nativeToScVal(shareStroops, { type: "i128" }),
        ])
      );
      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(userAddress);
      const contract = new Contract(activeRouterId);
      const methodName = "withdraw_min";
      const partnerId = args.partnerId != null && Number.isFinite(Number(args.partnerId)) ? Math.max(0, Math.trunc(Number(args.partnerId))) : 0;
      const opArgs = [
        new Address(userAddress).toScVal(),
        nativeToScVal(shareStroops, { type: "i128" }),
        nativeToScVal(minAssetsStroops, { type: "i128" }),
        nativeToScVal(partnerId, { type: "u32" }),
      ];

      const built = new TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call(methodName, ...opArgs))
        .setTimeout(180)
        .build();
      const prepared = SorobanRpc.assembleTransaction(
        built,
        await withVaultHeadroom(server, Networks.TESTNET, userAddress, activeRouterId, await withRpcRetry(() => server.simulateTransaction(built)))
      ).build();
      payload = {
        networkPassphrase: Networks.TESTNET,
        vaultId: resolvedVault.id,
        shareSymbol: resolvedVault.shareSymbol,
        routerId: activeRouterId,
        method: methodName,
        shares,
        minAssetsOut: Number(minAssetsStroops) / STROOPS,
        unsignedXdr: prepared.toXDR(),
      };
    } else if (toolName === "build_zap_deposit_xdr") {
      const userAddress = String(args.userAddress || "").trim();
      const fromVault = requireVaultKey(args.fromAsset, "fromAsset");
      const toVault = requireVaultKey(args.toVault, "toVault");
      const amount = Number(args.amount);
      const slippageBps = parseSlippageBps(args.slippageBps);
      const requestedKind = String(args.routeKind || "best");
      if (!["best", "direct", "multi_hop", "split"].includes(requestedKind)) {
        throw new Error("routeKind must be best, direct, multi_hop or split.");
      }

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
      if (fromVault === toVault) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "fromAsset and toVault must be different assets." }],
          },
        };
      }
      if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) {
        return {
          jsonrpc: "2.0",
          id,
          result: {
            isError: true,
            content: [{ type: "text", text: "amount must be a positive number." }],
          },
        };
      }

      const quote = await quoteSmartRouteOnChain(
        rpcUrl,
        env,
        fromVault,
        toVault,
        amount,
        slippageBps
      );
      const chosenKind = requestedKind === "best" ? quote.bestRoute.kind : requestedKind;
      const slipFactor = 1 - slippageBps / 10_000;
      const toResolved = resolveVaultParam(toVault, env);
      const stroops = BigInt(Math.round(amount * STROOPS));

      let minOut = quote.bestRoute.minSwappedOutStroops;
      let minShares = quote.bestRoute.minSharesOutStroops;
      if (chosenKind === "direct") {
        minOut = Math.max(1, Math.floor(quote.rawComparison.directAmountOut * slipFactor));
        minShares = Math.max(1, Math.floor(quote.rawComparison.directEstimatedShares * slipFactor));
      } else if (chosenKind === "multi_hop") {
        minOut = Math.max(1, Math.floor(quote.rawComparison.multiHopAmountOut * slipFactor));
        minShares = Math.max(1, Math.floor(quote.rawComparison.multiHopEstimatedShares * slipFactor));
      } else if (chosenKind === "split") {
        minOut = Math.max(1, Math.floor(quote.rawComparison.splitAmountOut * slipFactor));
        minShares = Math.max(1, Math.floor(quote.rawComparison.splitEstimatedShares * slipFactor));
      }

      if (minOut <= 1 || minShares <= 1) {
        throw new Error(`The ${chosenKind} route has no usable quote for this amount.`);
      }

      const userSc = new Address(userAddress).toScVal();
      const tokenInSc = new Address(VAULT_ASSETS[fromVault].assetId).toScVal();
      const amtSc = nativeToScVal(stroops, { type: "i128" });
      const targetVaultSc = new Address(toResolved.routerId).toScVal();
      const midTokenSc = new Address(VAULT_ASSETS[quote.topology.midVault].assetId).toScVal();
      const minOutSc = nativeToScVal(BigInt(minOut), { type: "i128" });
      const minSharesSc = nativeToScVal(BigInt(minShares), { type: "i128" });

      let contractMethod = "zap_deposit";
      let opArgs: xdr.ScVal[];
      if (chosenKind === "multi_hop") {
        contractMethod = "zap_deposit_multi_hop";
        opArgs = [
          userSc,
          tokenInSc,
          amtSc,
          targetVaultSc,
          new Address(quote.topology.pairA).toScVal(),
          midTokenSc,
          new Address(quote.topology.pairB).toScVal(),
          minOutSc,
          minSharesSc,
        ];
      } else if (chosenKind === "split") {
        contractMethod = "zap_deposit_split";
        const directBps = Math.max(1, Math.min(9999, quote.rawComparison.splitDirectBps || 5000));
        opArgs = [
          userSc,
          tokenInSc,
          amtSc,
          nativeToScVal(directBps, { type: "u32" }),
          targetVaultSc,
          new Address(quote.topology.directPair).toScVal(),
          new Address(quote.topology.pairA).toScVal(),
          midTokenSc,
          new Address(quote.topology.pairB).toScVal(),
          minOutSc,
          minSharesSc,
        ];
      } else {
        opArgs = [
          userSc,
          tokenInSc,
          amtSc,
          targetVaultSc,
          new Address(quote.topology.directPair).toScVal(),
          minOutSc,
          minSharesSc,
        ];
      }

      const server = new SorobanRpc.Server(rpcUrl);
      const account = await server.getAccount(userAddress);
      const contract = new Contract(VANE_ZAPPER_ID);
      const built = new TransactionBuilder(account, {
        fee: "100000",
        networkPassphrase: Networks.TESTNET,
      })
        .addOperation(contract.call(contractMethod, ...opArgs))
        .setTimeout(180)
        .build();
      const prepared = SorobanRpc.assembleTransaction(
        built,
        await withVaultHeadroom(server, Networks.TESTNET, userAddress, toResolved.routerId, await withRpcRetry(() => server.simulateTransaction(built)))
      ).build();

      payload = {
        networkPassphrase: Networks.TESTNET,
        zapperId: VANE_ZAPPER_ID,
        method: contractMethod,
        routeKind: chosenKind,
        fromAsset: quote.fromAsset,
        toVault: quote.toVault,
        amountIn: amount,
        slippageBps,
        minSwappedOut: minOut / STROOPS,
        minSharesOut: minShares / STROOPS,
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
