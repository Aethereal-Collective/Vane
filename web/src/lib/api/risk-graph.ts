import { getCache } from "@vercel/functions";
import { buildLiveRiskProfile, type ProtocolRiskProfile } from "../riskGraph.js";
import {
  DEFAULT_HORIZON_URL,
  DEFAULT_TESTNET_USDC_ISSUER,
  DEFAULT_X402_PAY_TO,
} from "./constants.js";
import { fetchLiveOnChainExposure, type LiveExposurePayload } from "./exposure.js";
import { DEFAULT_ROUTER_ID, resolveVaultParam } from "./vaults.js";

export interface ReplayStore {
  has(txHash: string): Promise<boolean> | boolean;
  add(txHash: string): Promise<unknown> | unknown;
}

export interface RiskGraphDeps {
  fetchFn?: typeof fetch;
  spentSet?: Set<string>;
  replayStore?: ReplayStore;
  loadExposureFn?: (
    env: Record<string, string | undefined>,
    vaultParam?: string,
  ) => Promise<
    | { status: 200; body: LiveExposurePayload }
    | { status: 503; body: { error: string; detail: string; routerId: string } }
  >;
}

const TX_HASH_RE = /^[0-9a-fA-F]{64}$/;
const SPENT_TX_HASHES = new Set<string>();

function createDefaultReplayStore(): ReplayStore {
  return {
    async has(txHash: string): Promise<boolean> {
      if (SPENT_TX_HASHES.has(txHash)) return true;
      try {
        const cache = getCache({ namespace: "vane-x402" });
        const hit = await cache.get(txHash);
        if (hit !== null && hit !== undefined) {
          SPENT_TX_HASHES.add(txHash);
          return true;
        }
      } catch {
        // Outside Vercel runtime (local dev / Vitest), fall back to in-memory set.
      }
      return false;
    },
    async add(txHash: string): Promise<void> {
      SPENT_TX_HASHES.add(txHash);
      try {
        const cache = getCache({ namespace: "vane-x402" });
        await cache.set(
          txHash,
          { redeemedAt: Date.now() },
          { ttl: 2_592_000, tags: ["x402-spent"] },
        );
      } catch {
        // Ignore when Vercel Runtime Cache is unavailable.
      }
    },
  };
}

interface HorizonOp {
  type?: string;
  to?: string;
  amount?: string;
  asset_type?: string;
  asset_code?: string;
  asset_issuer?: string;
}

const REDEEMING = new Set<string>();

/**
 * One proof buys one answer. Parallel requests inside one server instance are refused here.
 * ponytail: the shared cache has no set-if-absent, so two instances hit in the same second can both answer.
 * A durable store with an atomic insert closes that.
 */
export async function handleRiskGraphRequest(
  paymentHeader: string | null | undefined,
  env: Record<string, string | undefined> = {},
  deps: RiskGraphDeps = {},
  vaultParam?: string,
): ReturnType<typeof redeemRiskGraph> {
  const txHash = (paymentHeader?.trim() || "").toLowerCase();
  if (!txHash) return redeemRiskGraph(paymentHeader, env, deps, vaultParam);
  if (REDEEMING.has(txHash)) {
    return {
      status: 409,
      headers: {},
      body: { error: "This payment proof is already being redeemed by another request." },
    };
  }
  REDEEMING.add(txHash);
  try {
    return await redeemRiskGraph(paymentHeader, env, deps, vaultParam);
  } finally {
    REDEEMING.delete(txHash);
  }
}

async function redeemRiskGraph(
  paymentHeader: string | null | undefined,
  env: Record<string, string | undefined> = {},
  deps: RiskGraphDeps = {},
  vaultParam?: string,
): Promise<{ status: number; headers: Record<string, string>; body: Record<string, unknown> }> {
  const routerId = vaultParam
    ? resolveVaultParam(vaultParam, env).routerId
    : env.VITE_VANE_ROUTER_ID || DEFAULT_ROUTER_ID;
  const payTo = env.X402_PAY_TO || DEFAULT_X402_PAY_TO;
  const usdcIssuer = env.X402_USDC_ISSUER || DEFAULT_TESTNET_USDC_ISSUER;
  const horizonUrl = (env.STELLAR_HORIZON_URL || DEFAULT_HORIZON_URL).replace(/\/+$/, "");
  const fetchFn = deps.fetchFn || fetch;
  const replayStore: ReplayStore = deps.replayStore || deps.spentSet || createDefaultReplayStore();
  const loadExposureFn = deps.loadExposureFn || fetchLiveOnChainExposure;

  const challenge = {
    x402Version: 1,
    scheme: "exact",
    network: "stellar:testnet",
    asset: "USDC/XLM",
    usdcIssuer,
    minAmountDecimal: "0.001",
    maxAmountRequired: "10000",
    payTo,
    routerId,
    verifyVia: `${horizonUrl}/transactions/{txHash}/operations`,
    description: "Vane Risk Graph A-F dependency grades & contagion map",
  };

  const txHash = (paymentHeader?.trim() || "").toLowerCase();
  if (!txHash) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: challenge,
    };
  }

  if (!TX_HASH_RE.test(txHash)) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: {
        ...challenge,
        error:
          "Invalid X-PAYMENT header: expected a confirmed 64-hex Stellar Testnet transaction hash.",
      },
    };
  }

  if (await replayStore.has(txHash)) {
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: {
        ...challenge,
        txHash,
        error: "Payment proof already redeemed (replay protection).",
      },
    };
  }

  try {
    let txRes = await fetchFn(`${horizonUrl}/transactions/${txHash}`);
    for (let attempt = 0; attempt < 3 && txRes.status === 404; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      txRes = await fetchFn(`${horizonUrl}/transactions/${txHash}`);
    }
    if (!txRes.ok) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Transaction not found on Stellar Testnet Horizon (HTTP ${txRes.status}).`,
        },
      };
    }
    const txData = (await txRes.json()) as {
      successful?: boolean;
      ledger?: number;
      created_at?: string;
      source_account?: string;
    };
    if (txData.successful !== true) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: "Transaction was not successful on Stellar Testnet Horizon.",
        },
      };
    }
    if (txData.created_at) {
      const txAgeMs = Date.now() - Date.parse(txData.created_at);
      if (Number.isFinite(txAgeMs) && txAgeMs > 86_400_000) {
        return {
          status: 402,
          headers: { "X-Payment-Required": JSON.stringify(challenge) },
          body: {
            ...challenge,
            txHash,
            error: "Payment transaction is older than 24 hours.",
          },
        };
      }
    }

    const opsRes = await fetchFn(`${horizonUrl}/transactions/${txHash}/operations?limit=20`);
    if (!opsRes.ok) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Unable to inspect Horizon transaction operations (HTTP ${opsRes.status}).`,
        },
      };
    }
    const opsData = (await opsRes.json()) as {
      _embedded?: { records?: HorizonOp[] };
    };
    const records = opsData._embedded?.records ?? [];
    const matchingOp = records.find((op) => {
      const isPay =
        op.type === "payment" ||
        op.type === "path_payment_strict_receive" ||
        op.type === "path_payment_strict_send";
      if (!isPay || op.to !== payTo) return false;
      const amt = Number(op.amount ?? 0);
      if (!Number.isFinite(amt)) return false;
      if (op.asset_type === "native") return amt >= 0.01;
      return op.asset_code === "USDC" && op.asset_issuer === usdcIssuer && amt >= 0.001;
    });

    if (!matchingOp) {
      return {
        status: 402,
        headers: { "X-Payment-Required": JSON.stringify(challenge) },
        body: {
          ...challenge,
          txHash,
          error: `Transaction does not contain a qualifying >= 0.001 USDC or >= 0.01 XLM payment operation to ${payTo}.`,
        },
      };
    }

    const exposureRes = await loadExposureFn(env, vaultParam);
    if (exposureRes.status !== 200) {
      return {
        status: 503,
        headers: {},
        body: {
          error:
            "Live vault data is unavailable. Your payment proof was not used, so send it again shortly.",
          txHash,
        },
      };
    }
    const profiles: Record<string, ProtocolRiskProfile> = {};
    for (const exp of exposureRes.body.exposures) {
      profiles[exp.tag] = buildLiveRiskProfile({
        protocolTag: exp.tag,
        name: exp.protocol,
        riskTier: exp.tier === "TIER A" ? 1 : exp.tier === "TIER B" ? 2 : 3,
        utilizationBps: exp.utilizationBps,
        backstopBps: exp.backstopBps,
        maxAllocationBps: Math.round(exp.capPct * 100),
        status: exp.status,
        poolTvlUsd: exp.poolTvlUsd,
      });
    }
    await replayStore.add(txHash);

    return {
      status: 200,
      headers: {},
      body: {
        x402Settled: true,
        txHash,
        paidTo: payTo,
        paidAmount: matchingOp.amount,
        paidAsset: matchingOp.asset_code || "XLM",
        verifiedOnLedger: txData.ledger ?? null,
        verifiedAt: txData.created_at ?? null,
        sourceAccount: txData.source_account ?? null,
        explorerUrl: `https://stellar.expert/explorer/testnet/tx/${txHash}`,
        routerId,
        liveVault: exposureRes.body,
        profiles,
      },
    };
  } catch (err) {
    return {
      status: 503,
      headers: {},
      body: {
        error: "Stellar Testnet Horizon verification failed",
        detail: err instanceof Error ? err.message : String(err),
      },
    };
  }
}
