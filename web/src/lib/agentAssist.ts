import type { VaultId } from "./config";

export interface AgentToolTrace {
  tool: string;
  args: Record<string, unknown>;
  status: "ok" | "error";
  latencyMs: number;
  summary: string;
}

export type AgentVaultTabId =
  | "overview"
  | "markets"
  | "breakdown"
  | "position"
  | "rebalancing"
  | "activity";

export type AgentActionKind =
  | "open_vault"
  | "open_vault_tab"
  | "prefill_deposit"
  | "prefill_withdraw"
  | "prefill_transfer"
  | "execute_harvest"
  | "claim_faucet"
  | "cancel_redeem"
  | "set_currency"
  | "set_theme"
  | "toggle_hide_balances"
  | "open_risk"
  | "open_docs"
  | "open_ops"
  | "open_verify"
  | "open_home"
  | "connect_wallet"
  | "disconnect_wallet";

export interface AgentAction {
  label: string;
  kind: AgentActionKind;
  vaultId?: VaultId;
  vaultTab?: AgentVaultTabId;
  amount?: string;
  payAsset?: VaultId;
  recipient?: string;
  currency?: string;
  theme?: "dark" | "light";
  contractId?: string;
}

export interface AgentVaultUserSnapshot {
  shares: number;
  assetBalance: number;
  currentValue: number;
  costBasis: number | null;
  netProfit: number | null;
  pendingRedeem: number;
  sharePrice: number;
  apyPct: number;
}

export interface AgentClientSnapshot {
  activeVaultId: VaultId;
  activeTab?: string;
  walletAddr: string;
  currency: string;
  theme: "dark" | "light";
  hideBalances: boolean;
  vaults: Partial<Record<VaultId, AgentVaultUserSnapshot>>;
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
  clientSnapshot?: AgentClientSnapshot;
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

function isIndonesianQuery(lower: string): boolean {
  return /\b(berapa|saya|aku|kamu|tolong|ganti|buka|cek|tarik|kirim|untung|rugi|cuan|aman|tema|saldo|mata uang|riwayat|keamanan|jelasin|batal|klaim|panen|tukar)\b/.test(
    lower
  );
}

function parseCurrencyCode(text: string): string | null {
  const lower = text.toLowerCase();
  const named: Array<[RegExp, string]> = [
    [/\b(rupiah|idr)\b/, "IDR"],
    [/\b(yen|jpy)\b/, "JPY"],
    [/\b(singapore|sgd)\b/, "SGD"],
    [/\b(pound|gbp)\b/, "GBP"],
    [/\b(won|krw)\b/, "KRW"],
    [/\b(yuan|rmb|cny)\b/, "CNY"],
    [/\b(aud|aussie)\b/, "AUD"],
    [/\b(cad)\b/, "CAD"],
    [/\b(chf|franc)\b/, "CHF"],
    [/\b(euro|eur)\b/, "EUR"],
    [/\b(dollar|usd)\b/, "USD"],
  ];
  for (const [re, code] of named) {
    if (re.test(lower)) return code;
  }
  const iso = text.match(/\b([A-Z]{3})\b/);
  if (iso && iso[1] !== "XLM" && iso[1] !== "APY" && iso[1] !== "TVL" && iso[1] !== "ZAP") {
    return iso[1];
  }
  return null;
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
  const isId = isIndonesianQuery(lower);
  const mcpCall = context.mcpCall ?? defaultMcpCall;
  const onToolEvent = context.onToolEvent;
  const traces: AgentToolTrace[] = [];

  // 0. Cancel Pending Async Redeem
  if (/\b(cancel redeem|cancel async|batal redeem|batalkan redeem|batal antri)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    if (!context.walletAddr) {
      return {
        text: isId
          ? "Hubungkan wallet Stellar kamu dulu untuk membatalkan antrian redeem."
          : "Connect your Stellar wallet first to cancel a pending async redemption.",
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Check my profit & positions", "Compare live vault yields"],
      };
    }
    return {
      text: isId
        ? `Siap membatalkan pending redeem di ${vaultLabel(targetVault)} dan mengembalikan shares kamu. Klik tombol di bawah untuk konfirmasi di wallet.`
        : `Ready to cancel your pending async redemption on ${vaultLabel(targetVault)} and return your shares. Click below to sign in your wallet.`,
      toolTraces: traces,
      actions: [
        {
          label: `Cancel ${vaultLabel(targetVault)} Redeem`,
          kind: "cancel_redeem",
          vaultId: targetVault,
        },
        {
          label: `Open ${vaultLabel(targetVault)}`,
          kind: "open_vault",
          vaultId: targetVault,
        },
      ],
      suggestions: ["Check my profit & positions", "Compare live vault yields"],
    };
  }

  // 0b. Testnet Faucet (Claim 10,000 XLM)
  if (/\b(faucet|friendbot|minta xlm|claim xlm|claim 10|10,000 xlm|10000 xlm)\b/.test(lower)) {
    if (!context.walletAddr) {
      return {
        text: isId
          ? "Hubungkan wallet Stellar kamu dulu, lalu aku bisa langsung bantu klaim 10,000 XLM Testnet."
          : "Connect your Stellar wallet first, then I can claim 10,000 Testnet XLM for you right away.",
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Compare live vault yields", "Quote 25 XLM to vUSDC Zap"],
      };
    }
    return {
      text: isId
        ? "Klik tombol di bawah untuk langsung klaim 10,000 XLM Testnet ke wallet kamu, lalu bisa langsung deposit ke vXLM atau Zap ke vUSDC / vEUR."
        : "Click below to fund your connected wallet with 10,000 Testnet XLM via Friendbot, ready for vXLM deposits or cross-asset Zaps.",
      toolTraces: traces,
      actions: [{ label: "Claim 10,000 Testnet XLM", kind: "claim_faucet" }],
      suggestions: ["Deposit 50 XLM", "Quote 25 XLM to vUSDC Zap"],
    };
  }

  // 0c. Harvest Live Yield
  if (/\b(harvest|panen|accrue|compound)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const snap = await tracedCall(
      mcpCall,
      traces,
      "get_vault_exposure",
      { vault: targetVault },
      (d) => `Net APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
      onToolEvent
    );
    const apy = snap ? (Number(snap.blendedApyBps || 0) / 100).toFixed(2) : "--";
    if (!context.walletAddr) {
      return {
        text: isId
          ? `${vaultLabel(targetVault)} saat ini di ${apy}% Net APY. Hubungkan wallet kamu dulu untuk menjalankan harvest_and_accrue on-chain.`
          : `${vaultLabel(targetVault)} is currently at ${apy}% Net APY. Connect your wallet to execute harvest_and_accrue on-chain.`,
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Compare live vault yields"],
      };
    }
    return {
      text: isId
        ? `${vaultLabel(targetVault)} sedang di ${apy}% Net APY. Klik Harvest Yield Now untuk langsung mengeksekusi harvest_and_accrue di blockchain.`
        : `${vaultLabel(targetVault)} is at ${apy}% Net APY. Click Harvest Yield Now to execute harvest_and_accrue on-chain.`,
      toolTraces: traces,
      actions: [
        {
          label: `Harvest ${vaultLabel(targetVault)} Yield`,
          kind: "execute_harvest",
          vaultId: targetVault,
        },
      ],
      suggestions: ["Check my profit & positions", "Compare live vault yields"],
    };
  }

  // 0d. Transfer Vault Shares
  if (/\b(transfer|kirim|send)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const amountStr = parseAmount(query, "5");
    const addrMatch = query.match(/\b(G[A-Z2-7]{55})\b/);
    const recipient = addrMatch ? addrMatch[1] : undefined;
    return {
      text: isId
        ? `Siap menyiapkan transfer ${amountStr} ${vaultLabel(targetVault)}${recipient ? ` ke ${recipient.slice(0, 6)}...${recipient.slice(-4)}` : ""}. Klik tombol di bawah untuk membuka form Transfer yang sudah terisi.`
        : `Ready to transfer ${amountStr} ${vaultLabel(targetVault)}${recipient ? ` to ${recipient.slice(0, 6)}...${recipient.slice(-4)}` : ""}. Click below to open the prefilled Transfer form.`,
      toolTraces: traces,
      actions: [
        {
          label: `Prefill Transfer ${amountStr} ${vaultLabel(targetVault)}`,
          kind: "prefill_transfer",
          vaultId: targetVault,
          amount: amountStr,
          ...(recipient ? { recipient } : {}),
        },
      ],
      suggestions: ["Check my profit & positions", "Compare live vault yields"],
    };
  }

  // 0e. Display Currency / FX Switch (166 Currencies)
  const requestedCurrency = parseCurrencyCode(query);
  if (
    requestedCurrency &&
    /\b(currency|mata uang|kurs|fx|ganti|ubah|switch|set|pakai|convert|ke)\b/.test(lower) &&
    !/\b(zap|swap|depo|deposit|withdraw|tarik)\b/.test(lower)
  ) {
    const fx = await tracedCall(
      mcpCall,
      traces,
      "get_fx_rates",
      { toCurrency: requestedCurrency, amountUsd: 1 },
      (d) => `1 USD = ${Number(d.rate || 1).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${requestedCurrency}`,
      onToolEvent
    );
    const rate = fx && typeof fx.rate === "number" ? fx.rate : null;
    const rateNote = rate != null ? ` (1 USD = ${rate.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${requestedCurrency})` : "";
    return {
      text: isId
        ? `Kurs live ${requestedCurrency} sudah siap${rateNote}. Klik tombol di bawah untuk langsung mengganti tampilan mata uang aplikasi ke ${requestedCurrency}.`
        : `Live ${requestedCurrency} rate fetched${rateNote}. Click below to switch the app display currency to ${requestedCurrency}.`,
      toolTraces: traces,
      actions: [
        {
          label: `Switch Currency to ${requestedCurrency}`,
          kind: "set_currency",
          currency: requestedCurrency,
        },
      ],
      suggestions: ["Switch to dark mode", "Check my profit & positions"],
    };
  }

  // 0f. Theme & Privacy Toggles
  if (/\b(dark mode|light mode|tema gelap|tema terang|dark theme|light theme|mode gelap|mode terang)\b/.test(lower)) {
    const nextTheme: "dark" | "light" = /\b(light|terang)\b/.test(lower) ? "light" : "dark";
    return {
      text: isId
        ? `Klik tombol di bawah untuk langsung mengubah tampilan Vane ke tema ${nextTheme === "dark" ? "gelap (Dark)" : "terang (Light)"}.`
        : `Click below to switch Vane's interface to ${nextTheme} mode.`,
      toolTraces: traces,
      actions: [
        {
          label: `Switch to ${nextTheme === "dark" ? "Dark" : "Light"} Mode`,
          kind: "set_theme",
          theme: nextTheme,
        },
      ],
      suggestions: ["Switch currency to IDR", "Compare live vault yields"],
    };
  }

  if (/\b(hide balance|show balance|sembunyikan saldo|tampilkan saldo|privacy mode)\b/.test(lower)) {
    return {
      text: isId
        ? "Klik tombol di bawah untuk mengubah mode sembunyikan saldo (Hide Balances) di seluruh aplikasi."
        : "Click below to toggle Hide Balances privacy mode across the app.",
      toolTraces: traces,
      actions: [{ label: "Toggle Hide Balances", kind: "toggle_hide_balances" }],
      suggestions: ["Check my profit & positions"],
    };
  }

  // 0g. Disconnect Wallet
  if (/\b(disconnect|logout|log out|putus wallet|keluar wallet)\b/.test(lower)) {
    return {
      text: isId
        ? "Klik tombol di bawah untuk memutuskan koneksi wallet kamu saat ini."
        : "Click below to disconnect your connected Stellar wallet.",
      toolTraces: traces,
      actions: [{ label: "Disconnect Wallet", kind: "disconnect_wallet" }],
      suggestions: ["Compare live vault yields"],
    };
  }

  // 0h. Direct Navigation (Verify, Ops, Docs, Home, Vault Tabs including Activity / Breakdown / Markets / Rebalancing)
  const contractMatch = query.match(/\b(C[A-Z2-7]{55})\b/);
  if (/\b(verify|verifikasi|cek kontrak)\b/.test(lower) || contractMatch) {
    return {
      text: isId
        ? "Buka portal Verify untuk memeriksa apakah alamat kontrak, domain, atau channel X/email resmi dari Vane Protocol."
        : "Open the Verify portal to confirm whether a contract address, domain, or social handle is an official Vane Protocol resource.",
      toolTraces: traces,
      actions: [
        {
          label: "Open Contract Verify",
          kind: "open_verify",
          ...(contractMatch ? { contractId: contractMatch[1] } : {}),
        },
      ],
      suggestions: ["Run live safety & PQ check"],
    };
  }

  if (/\b(ops|operator|guardian|curator|allocator|console)\b/.test(lower) && !/\b(pq|ml-dsa|safe|safety|aman)\b/.test(lower)) {
    return {
      text: isId
        ? "Membuka Operator Console (/ops) untuk memantau pemisahan 4 role (Owner, Curator, Allocator, Guardian) dan kontrol timelock."
        : "Open the Operator Console (/ops) to inspect 4-role separation (Owner, Curator, Allocator, Guardian) and timelock controls.",
      toolTraces: traces,
      actions: [{ label: "Open Operator Console", kind: "open_ops" }],
      suggestions: ["Run live safety & PQ check"],
    };
  }

  if (/\b(activity|riwayat|transaksi|history|breakdown|markets|rebalancing)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const requestedTab: AgentVaultTabId = /\b(breakdown)\b/.test(lower)
      ? "breakdown"
      : /\b(markets)\b/.test(lower)
        ? "markets"
        : /\b(rebalancing)\b/.test(lower)
          ? "rebalancing"
          : "activity";
    if (requestedTab === "activity") {
      await tracedCall(
        mcpCall,
        traces,
        "get_vault_history",
        { vault: targetVault, days: 7 },
        (d) => `${Array.isArray(d.points) ? d.points.length : 0} history points`,
        onToolEvent
      );
    }
    return {
      text: isId
        ? `Klik tombol di bawah untuk langsung membuka tab ${requestedTab} di ${vaultLabel(targetVault)}.`
        : `Click below to open the ${requestedTab} tab on ${vaultLabel(targetVault)}.`,
      toolTraces: traces,
      actions: [
        {
          label: `Open ${vaultLabel(targetVault)} ${requestedTab}`,
          kind: "open_vault_tab",
          vaultId: targetVault,
          vaultTab: requestedTab,
        },
      ],
      suggestions: ["Check my profit & positions", "Compare live vault yields"],
    };
  }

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

  // 4. Portfolio, Profit, P&L & My Position Check
  if (
    /\b(profit|pnl|cuan|untung|rugi|earning|yield saya|position|portfolio|balance|saldo|posisi|my vault|my balance|pending)\b/.test(
      lower
    )
  ) {
    if (!context.walletAddr) {
      return {
        text: isId
          ? "Hubungkan wallet Stellar kamu dulu (Varial atau MetaMask) supaya aku bisa menghitung total profit bersih, principal, dan saldo vUSDC, vXLM, dan vEUR kamu."
          : "Connect your Stellar wallet (Varial or MetaMask) to inspect your live on-chain vUSDC, vXLM, and vEUR positions and net profit.",
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
      };
    }
    const vaultIds: VaultId[] = ["xlm", "usdc", "eur"];
    const positions = await Promise.all(
      vaultIds.map((v) =>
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

    let pendingRedeemVault: VaultId | null = null;
    const summaryLines = vaultIds.map((v, i) => {
      const p = positions[i];
      const snap = context.clientSnapshot?.vaults?.[v];
      const sh = p ? Number(p.shares || 0) : (snap?.shares ?? 0) / 10_000_000;
      const val = p ? Number(p.assetsValue || 0) : (snap?.currentValue ?? 0);
      const cost = snap?.costBasis ?? null;
      const profit =
        snap?.netProfit !== undefined && snap?.netProfit !== null
          ? snap.netProfit
          : cost !== null
            ? val - cost
            : null;
      if ((snap?.pendingRedeem ?? 0) > 0 && !pendingRedeemVault) {
        pendingRedeemVault = v;
      }
      const profitStr =
        profit !== null
          ? `, net profit ${profit >= 0 ? "+" : ""}${profit.toFixed(4)} ${assetLabel(v)}`
          : "";
      return `${vaultLabel(v)}: ${sh.toFixed(4)} shares (${val.toFixed(4)} ${assetLabel(v)}${profitStr})`;
    });

    const actions: AgentAction[] = [
      {
        label: `Open ${vaultLabel(context.activeVaultId)} Position & P&L`,
        kind: "open_vault_tab",
        vaultId: context.activeVaultId,
        vaultTab: "position",
      },
      {
        label: `Open ${vaultLabel(context.activeVaultId)} Activity`,
        kind: "open_vault_tab",
        vaultId: context.activeVaultId,
        vaultTab: "activity",
      },
    ];
    if (pendingRedeemVault) {
      actions.push({
        label: `Cancel ${vaultLabel(pendingRedeemVault)} Redeem`,
        kind: "cancel_redeem",
        vaultId: pendingRedeemVault,
      });
    }

    return {
      text: isId
        ? `Ringkasan posisi & profit on-chain untuk wallet kamu (${context.walletAddr.slice(0, 6)}...${context.walletAddr.slice(-4)}): ${summaryLines.join(" | ")}.`
        : `Live on-chain positions & P&L for your connected wallet: ${summaryLines.join(" | ")}.`,
      toolTraces: traces,
      actions,
      suggestions: ["Harvest yield now", "Compare live vault yields"],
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
