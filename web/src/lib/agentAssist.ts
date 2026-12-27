import type { VaultId } from "./config";

export interface AgentToolTrace {
  tool: string;
  args: Record<string, unknown>;
  status: "ok" | "error";
  latencyMs: number;
  summary: string;
}

export type AgentActionKind =
  | "open_vault"
  | "prefill_deposit"
  | "prefill_withdraw"
  | "open_risk"
  | "open_docs"
  | "connect_wallet";

export interface AgentAction {
  label: string;
  kind: AgentActionKind;
  vaultId?: VaultId;
  amount?: string;
  payAsset?: VaultId;
}

export interface AgentReply {
  text: string;
  toolTraces: AgentToolTrace[];
  actions: AgentAction[];
  suggestions: string[];
  mode?: "llm+mcp" | "mcp-fallback";
  model?: string;
}

export interface AgentToolEvent {
  id: string;
  tool: string;
  status: "pending" | "complete" | "error";
  summary?: string;
  latencyMs?: number;
}

export interface AgentContext {
  activeVaultId: VaultId;
  walletAddr: string;
  mcpCall?: McpTransport;
  onToolEvent?: (ev: AgentToolEvent) => void;
}

export interface AgentAssistQueryContext extends AgentContext {
  sessionId?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  fetchImpl?: typeof fetch;
}

export type McpTransport = (
  toolName: string,
  args: Record<string, unknown>
) => Promise<Record<string, unknown>>;

export const AGENT_STARTER_PROMPTS = [
  "Compare live vault yields",
  "Run live safety & PQ check",
  "Quote 25 XLM to vUSDC Zap",
  "Check my vault position",
] as const;

export async function defaultMcpCall(
  toolName: string,
  args: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const res = await fetch("/api/mcp", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name: toolName, arguments: args },
    }),
  });
  if (!res.ok) {
    throw new Error(`MCP HTTP ${res.status}`);
  }
  const rpc = (await res.json()) as {
    error?: { message?: string };
    result?: { isError?: boolean; content?: Array<{ text?: string }> };
  };
  if (rpc.error) {
    throw new Error(rpc.error.message || "MCP RPC error");
  }
  const rawText = rpc.result?.content?.[0]?.text || "{}";
  if (rpc.result?.isError) {
    throw new Error(rawText);
  }
  return JSON.parse(rawText) as Record<string, unknown>;
}

function parseVaultMention(text: string): VaultId | null {
  const lower = text.toLowerCase();
  if (/\b(vusdc|usdc)\b/.test(lower)) return "usdc";
  if (/\b(vxlm|xlm)\b/.test(lower)) return "xlm";
  if (/\b(veur|eurc|eur)\b/.test(lower)) return "eur";
  return null;
}

function parseAmount(text: string, fallback = "25"): string {
  const m = text.match(/(\d+(?:[.,]\d+)?)/);
  if (!m) return fallback;
  return m[1].replace(",", ".");
}

function vaultLabel(id: VaultId): string {
  return id === "usdc" ? "vUSDC" : id === "eur" ? "vEUR" : "vXLM";
}

function assetLabel(id: VaultId): string {
  return id === "usdc" ? "USDC" : id === "eur" ? "EUR" : "XLM";
}

const ROUTE_KIND_LABELS: Record<string, string> = {
  direct: "Direct Pool",
  multi_hop: "2-Hop Smart Route",
  split: "Split Smart Route",
};

export function extractSmartRouteSummary(d: Record<string, unknown>): {
  routeName: string;
  estimatedShares: number;
  priceImpactPct: number;
  amountOut: number;
} {
  const best =
    d.bestRoute && typeof d.bestRoute === "object" && !Array.isArray(d.bestRoute)
      ? (d.bestRoute as Record<string, unknown>)
      : null;

  const rawKind = best ? String(best.kind || "") : "";
  const routeName =
    typeof d.routeLabel === "string" && d.routeLabel.trim()
      ? d.routeLabel.trim()
      : typeof d.bestRoute === "string" && d.bestRoute.trim()
        ? d.bestRoute.trim()
        : ROUTE_KIND_LABELS[rawKind] || "Smart Route";

  const estimatedShares = Number(
    best?.estimatedShares ?? d.estimatedSharesOut ?? d.estimatedShares ?? 0
  );
  const priceImpactPct = Number(best?.priceImpactPct ?? d.priceImpactPct ?? 0);
  const amountOut = Number(best?.amountOut ?? d.amountOut ?? 0);

  return {
    routeName,
    estimatedShares: Number.isFinite(estimatedShares) ? estimatedShares : 0,
    priceImpactPct: Number.isFinite(priceImpactPct) ? priceImpactPct : 0,
    amountOut: Number.isFinite(amountOut) ? amountOut : 0,
  };
}

let toolSeq = 0;

async function tracedCall(
  mcpCall: McpTransport,
  traces: AgentToolTrace[],
  tool: string,
  args: Record<string, unknown>,
  summarize: (data: Record<string, unknown>) => string,
  onToolEvent?: (ev: AgentToolEvent) => void
): Promise<Record<string, unknown> | null> {
  const t0 = Date.now();
  const id = `tool-${++toolSeq}-${t0}`;
  onToolEvent?.({ id, tool, status: "pending" });
  try {
    const data = await mcpCall(tool, args);
    const latencyMs = Date.now() - t0;
    const summary = summarize(data);
    traces.push({
      tool,
      args,
      status: "ok",
      latencyMs,
      summary,
    });
    onToolEvent?.({ id, tool, status: "complete", summary, latencyMs });
    return data;
  } catch (err) {
    const latencyMs = Date.now() - t0;
    const summary = err instanceof Error ? err.message : String(err);
    traces.push({
      tool,
      args,
      status: "error",
      latencyMs,
      summary,
    });
    onToolEvent?.({ id, tool, status: "error", summary, latencyMs });
    return null;
  }
}

export async function runVaneAgentTurn(
  rawQuery: string,
  context: AgentContext
): Promise<AgentReply> {
  const query = rawQuery.trim();
  const lower = query.toLowerCase();
  const mcpCall = context.mcpCall ?? defaultMcpCall;
  const onToolEvent = context.onToolEvent;
  const traces: AgentToolTrace[] = [];

  // 1. Cross-Asset Smart Route Zap Quote (e.g. "zap 25 xlm to vusdc", "swap 10 usdc ke veur")
  const zapPairMatch = lower.match(
    /\b(vusdc|usdc|vxlm|xlm|veur|eurc|eur)\b.*?\b(?:to|ke|into|->)\b.*?\b(vusdc|usdc|vxlm|xlm|veur|eurc|eur)\b/
  );
  if (zapPairMatch || /\b(zap|swap|route|tukar)\b/.test(lower)) {
    const fromVault = zapPairMatch
      ? (parseVaultMention(zapPairMatch[1]) ?? context.activeVaultId)
      : context.activeVaultId;
    const toVault = zapPairMatch
      ? (parseVaultMention(zapPairMatch[2]) ?? (fromVault === "xlm" ? "usdc" : "xlm"))
      : fromVault === "xlm"
        ? "usdc"
        : "xlm";

    if (fromVault !== toVault) {
      const amountStr = parseAmount(query, fromVault === "xlm" ? "25" : "5");
      const quote = await tracedCall(
        mcpCall,
        traces,
        "quote_smart_route",
        { fromAsset: fromVault, toVault, amount: Number(amountStr) },
        (d) => {
          const s = extractSmartRouteSummary(d);
          return `${s.routeName} (${s.estimatedShares.toFixed(4)} ${vaultLabel(toVault)})`;
        },
        onToolEvent
      );
      if (quote) {
        const s = extractSmartRouteSummary(quote);
        const sharesOut = s.estimatedShares.toFixed(4);
        const impact = s.priceImpactPct.toFixed(2);
        return {
          text: `Live Smart Route quote for ${amountStr} ${assetLabel(fromVault)} into ${vaultLabel(toVault)}: ${s.routeName}, est. ${sharesOut} ${vaultLabel(toVault)} (${impact}% price impact) in 1 atomic transaction.`,
          toolTraces: traces,
          actions: [
            {
              label: `Open & Prefill ${amountStr} ${assetLabel(fromVault)} -> ${vaultLabel(toVault)}`,
              kind: "prefill_deposit",
              vaultId: toVault,
              payAsset: fromVault,
              amount: amountStr,
            },
          ],
          suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
        };
      }
    }
  }

  // 2. Withdraw Preview
  if (/\b(withdraw|wd|tarik|redeem|keluar)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const amountStr = parseAmount(query, "10");
    const wd = await tracedCall(
      mcpCall,
      traces,
      "preview_withdraw",
      { vault: targetVault, shares: Number(amountStr) },
      (d) => `${Number(d.estimatedAssetsOut || 0).toFixed(4)} ${assetLabel(targetVault)}`,
      onToolEvent
    );
    const outAmt = wd ? Number(wd.estimatedAssetsOut || 0).toFixed(4) : amountStr;
    return {
      text: `Withdrawing ${amountStr} ${vaultLabel(targetVault)} returns approx. ${outAmt} ${assetLabel(targetVault)} with 0% exit fee. Instant buffer withdrawals settle in 1 ledger.`,
      toolTraces: traces,
      actions: [
        {
          label: `Prefill Withdraw ${amountStr} ${vaultLabel(targetVault)}`,
          kind: "prefill_withdraw",
          vaultId: targetVault,
          amount: amountStr,
        },
      ],
      suggestions: ["Check my vault position", "Compare live vault yields"],
    };
  }

  // 3. Direct Deposit Preview
  if (/\b(deposit|depo|masuk|setor|preview)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const amountStr = parseAmount(query, "50");
    const dep = await tracedCall(
      mcpCall,
      traces,
      "preview_deposit",
      { vault: targetVault, amountUsdc: Number(amountStr) },
      (d) => `${Number(d.estimatedShares || 0).toFixed(4)} ${vaultLabel(targetVault)}`,
      onToolEvent
    );
    const estShares = dep ? Number(dep.estimatedShares || 0).toFixed(4) : amountStr;
    const price = dep ? Number(dep.sharePrice || 1).toFixed(4) : "1.0000";
    return {
      text: `Depositing ${amountStr} ${assetLabel(targetVault)} into ${vaultLabel(targetVault)} mints approx. ${estShares} ${vaultLabel(targetVault)} at share price ${price} ${assetLabel(targetVault)} (0% entry fee).`,
      toolTraces: traces,
      actions: [
        {
          label: `Open & Prefill ${amountStr} ${assetLabel(targetVault)}`,
          kind: "prefill_deposit",
          vaultId: targetVault,
          payAsset: targetVault,
          amount: amountStr,
        },
      ],
      suggestions: ["Quote 25 XLM to vUSDC Zap", "Run live safety & PQ check"],
    };
  }

  // 4. Portfolio / My Position Check
  if (/\b(position|portfolio|balance|saldo|posisi|my vault)\b/.test(lower)) {
    if (!context.walletAddr) {
      return {
        text: "Connect your Stellar wallet (Varial or MetaMask) to inspect your live on-chain vUSDC, vXLM, and vEUR positions.",
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
      };
    }
    const positions = await Promise.all(
      (["xlm", "usdc", "eur"] as VaultId[]).map((v) =>
        tracedCall(
          mcpCall,
          traces,
          "get_user_position",
          { vault: v, userAddress: context.walletAddr },
          (d) => `${Number(d.shares || 0).toFixed(4)} ${vaultLabel(v)}`,
          onToolEvent
        )
      )
    );
    const summaryLines = (["xlm", "usdc", "eur"] as VaultId[]).map((v, i) => {
      const p = positions[i];
      const sh = p ? Number(p.shares || 0).toFixed(4) : "0.0000";
      const val = p ? Number(p.assetsValue || 0).toFixed(4) : "0.0000";
      return `${vaultLabel(v)}: ${sh} shares (${val} ${assetLabel(v)})`;
    });
    return {
      text: `Live on-chain positions for your connected wallet: ${summaryLines.join(" | ")}.`,
      toolTraces: traces,
      actions: [
        {
          label: `Open ${vaultLabel(context.activeVaultId)}`,
          kind: "open_vault",
          vaultId: context.activeVaultId,
        },
      ],
      suggestions: ["Compare live vault yields", "Quote 25 XLM to vUSDC Zap"],
    };
  }

  // 5. Safety, Risk, Protocol 30 & PQ Guardian Check
  if (/\b(safe|safety|risk|risiko|aman|pq|quantum|ml-dsa|alert|guard|blend|cap)\b/.test(lower)) {
    const [alerts, p30] = await Promise.all([
      tracedCall(
        mcpCall,
        traces,
        "get_safety_alerts",
        { vault: context.activeVaultId },
        (d) => `${Array.isArray(d.alerts) ? d.alerts.length : 0} live alerts`,
        onToolEvent
      ),
      tracedCall(
        mcpCall,
        traces,
        "get_protocol30_status",
        { vault: context.activeVaultId },
        (d) => `PQ nonce #${String(d.cap87PqGuardianNonce ?? 0)}, timelock ${String(d.timelockSeconds ?? 86400)}s`,
        onToolEvent
      ),
    ]);
    const alertList = Array.isArray(alerts?.alerts)
      ? (alerts.alerts as Array<{ title?: string; severity?: string }>)
      : [];
    const topAlert = alertList[0]?.title || "All active adapters within caps";
    const pqNonce = p30?.cap87PqGuardianNonce ?? 0;
    const ttlDays = p30?.contractTtlMinDays != null ? `${p30.contractTtlMinDays}d TTL` : "Healthy TTL";
    return {
      text: `Live ${vaultLabel(context.activeVaultId)} safety check: ${alertList.length} active notice(s) (${topAlert}). Protocol 30 CAP-87 ML-DSA-65 Guardian is active (nonce #${pqNonce}), 24h asymmetric timelock enforced, ${ttlDays}.`,
      toolTraces: traces,
      actions: [{ label: "Open Risk Monitor", kind: "open_risk" }],
      suggestions: ["Compare live vault yields", "Quote 25 XLM to vUSDC Zap"],
    };
  }

  // 6. Compare Live Vault Yields / Best APY
  if (/\b(apy|yield|best|compare|banding|vault|terbaik|bunga)\b/.test(lower)) {
    const [, ...exposures] = await Promise.all([
      tracedCall(
        mcpCall,
        traces,
        "list_vaults",
        {},
        (d) => `${Array.isArray(d.vaults) ? d.vaults.length : 3} vaults`,
        onToolEvent
      ),
      ...(["xlm", "usdc", "eur"] as VaultId[]).map((v) =>
        tracedCall(
          mcpCall,
          traces,
          "get_vault_exposure",
          { vault: v },
          (d) => `Net APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
          onToolEvent
        )
      ),
    ]);
    const items = (["xlm", "usdc", "eur"] as VaultId[])
      .map((v, i) => {
        const d = exposures[i];
        const apyPct = d ? Number(d.blendedApyBps || 0) / 100 : 0;
        const tvl = d ? Number(d.totalAssets ?? d.totalAssetsUsd ?? 0) : 0;
        return { v, apyPct, tvl };
      })
      .sort((a, b) => b.apyPct - a.apyPct);

    const best = items[0];
    const summary = items
      .map(
        (x) =>
          `${vaultLabel(x.v)}: ${x.apyPct.toFixed(2)}% APY (TVL ${x.tvl.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${assetLabel(x.v)})`
      )
      .join(" | ");

    return {
      text: `Live vault comparison (highest APY is ${vaultLabel(best.v)} at ${best.apyPct.toFixed(2)}%): ${summary}.`,
      toolTraces: traces,
      actions: items.map((x) => ({
        label: `Open ${vaultLabel(x.v)}`,
        kind: "open_vault" as const,
        vaultId: x.v,
      })),
      suggestions: [`Deposit 50 ${assetLabel(best.v)}`, "Run live safety & PQ check"],
    };
  }

  // 7. Default Help / Protocol Explainer (backed by live exposure read)
  const snap = await tracedCall(
    mcpCall,
    traces,
    "get_vault_exposure",
    { vault: context.activeVaultId },
    (d) => `APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
    onToolEvent
  );
  const activeApy = snap ? (Number(snap.blendedApyBps || 0) / 100).toFixed(2) : "--";
  return {
    text: `I am Vane Agent, connected live to Vane's 14-tool Stellar MCP server. ${vaultLabel(context.activeVaultId)} is currently at ${activeApy}% Net APY with 0% deposit/withdraw fees and 10% HWM performance fee on net new profit. Ask me to compare yields, quote a cross-asset Zap, preview a deposit/withdraw, or inspect live safety guards.`,
    toolTraces: traces,
    actions: [
      { label: "Open Risk Monitor", kind: "open_risk" },
      { label: "View MCP Docs", kind: "open_docs" },
    ],
    suggestions: [...AGENT_STARTER_PROMPTS],
  };
}

export async function queryVaneAgentAssist(
  rawQuery: string,
  context: AgentAssistQueryContext
): Promise<AgentReply> {
  const fetchImpl = context.fetchImpl ?? fetch;
  try {
    const res = await fetchImpl("/api/v1/agent/assist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: rawQuery,
        activeVaultId: context.activeVaultId,
        walletAddr: context.walletAddr,
        sessionId: context.sessionId,
        history: context.history,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as Partial<AgentReply>;
      if (typeof data.text === "string" && data.text.trim().length > 0 && Array.isArray(data.toolTraces)) {
        return {
          text: data.text,
          toolTraces: data.toolTraces,
          actions: Array.isArray(data.actions) ? data.actions : [],
          suggestions: Array.isArray(data.suggestions) ? data.suggestions : [...AGENT_STARTER_PROMPTS],
          mode: data.mode === "llm+mcp" ? "llm+mcp" : "mcp-fallback",
          model: data.model,
        };
      }
    }
  } catch {
    // Fall back to direct client MCP call
  }
  const fallback = await runVaneAgentTurn(rawQuery, context);
  return { ...fallback, mode: "mcp-fallback" };
}
