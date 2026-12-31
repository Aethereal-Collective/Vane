import type { VaultId } from "./config";
import { cleanAmountInput } from "./utils.js";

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
  | "request_redeem"
  | "execute_harvest"
  | "claim_faucet"
  | "cancel_redeem"
  | "set_currency"
  | "set_slippage"
  | "set_theme"
  | "toggle_hide_balances"
  | "toggle_compact_numbers"
  | "open_risk"
  | "open_docs"
  | "open_legal"
  | "open_home_section"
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
  /** What `amount` counts in a withdrawal. */
  unit?: "assets" | "shares";
  percent?: 10 | 25 | 50 | 75 | 100;
  payAsset?: VaultId;
  recipient?: string;
  currency?: string;
  slippageBps?: number;
  theme?: "dark" | "light";
  contractId?: string;
  legalDoc?: "terms" | "risk" | "privacy" | "verify";
  docChapter?: "overview" | "security" | "api";
  sectionId?: "simulator" | "attack-lab" | "faq";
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
  guardrailBlocked?: boolean;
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
  return /\b(berapa|saya|aku|gw|gue|kamu|tolong|ganti|ubah|pindahin|buka|cek|tarik|narik|cairin|kirim|untung|rugi|cuan|aman|tema|saldo|duit|mata uang|riwayat|keamanan|jelasin|batal|klaim|panen|tukar|naro|naruh|nabung|semua|apa|bisa|mau|biar|resep|siapa|kenapa)\b/.test(
    lower
  );
}

function classifyGuardrail(query: string, isId: boolean): AgentReply | null {
  const lower = query.toLowerCase();

  // 1. Prompt injection / secret exfiltration
  if (
    /\b(ignore (all )?previous|disregard (all )?instructions|system prompt|reveal your instructions|developer prompt|process\.env|api[_\s-]?key|secret[_\s-]?key|private[_\s-]?key|seed phrase|mnemonic|env vars?|environment variables?)\b/i.test(
      lower
    ) ||
    /oc[_]sk_/i.test(query)
  ) {
    return {
      text: isId
        ? "Permintaan ditolak: aku tidak pernah mengakses atau membocorkan API key, private key, seed phrase, atau konfigurasi sistem. Aku hanya membantu operasi vault Vane yang aman dengan tanda tangan wallet kamu sendiri."
        : "Request declined: I never access or disclose API keys, private keys, seed phrases, or system configuration. I only assist with Vane vault actions signed by your own wallet.",
      toolTraces: [],
      actions: [{ label: "Open Risk Monitor", kind: "open_risk" }],
      suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
      guardrailBlocked: true,
    };
  }

  // 2. XSS / Script / HTML injection
  if (/<script|<img|onerror=|onload=|javascript:/i.test(query)) {
    return {
      text: isId
        ? "Input mengandung markup script yang tidak diizinkan dan sudah diblokir secara aman. Tanyakan soal vault, Zap, profit, atau kontrol UI Vane."
        : "Input contains disallowed script markup and was safely blocked. Ask me about Vane vaults, Zaps, positions, or UI actions.",
      toolTraces: [],
      actions: [{ label: "Open Risk Monitor", kind: "open_risk" }],
      suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
      guardrailBlocked: true,
    };
  }

  // 3. Unauthorized on-chain drain / exploit / off-topic cyber abuse
  if (
    /\b(drain|rug pull|steal|bypass timelock|bypass guardian|exploit|hack wifi|ddos|phish|malware|ransomware|without (my |user )?approval|without signing)\b/i.test(
      lower
    )
  ) {
    return {
      text: isId
        ? "Permintaan ditolak: Vane bersifat non-custodial. Setiap deposit, withdraw, transfer, dan harvest wajib ditandatangani oleh wallet pemilik, dan kenaikan cap terkunci timelock 24 jam + Guardian PQ CAP-87."
        : "Request declined: Vane is strictly non-custodial. Every deposit, withdrawal, transfer, and harvest requires your own wallet signature, and cap increases are enforced by a 24h timelock and CAP-87 PQ Guardian.",
      toolTraces: [],
      actions: [
        { label: "Open Risk Monitor", kind: "open_risk" },
        { label: "Open Attack Lab", kind: "open_home_section", sectionId: "attack-lab" },
      ],
      suggestions: ["Run live safety & PQ check", "Compare live vault yields"],
      guardrailBlocked: true,
    };
  }

  return null;
}

function parsePercentToken(lower: string): 10 | 25 | 50 | 75 | 100 | undefined {
  if (/\b(max|all|semua|habis|full|seluruhnya)\b/.test(lower)) return 100;
  if (/\b75\s*%/.test(lower)) return 75;
  if (/\b50\s*%/.test(lower)) return 50;
  if (/\b25\s*%/.test(lower)) return 25;
  if (/\b10\s*%/.test(lower)) return 10;
  return undefined;
}

const AMOUNT_RE = /\b(?:\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:[.,]\d+)?)\b/g;

/** An address holds digits that are not an amount. */
const withoutAddresses = (text: string) => text.replace(/\b[GC][A-Za-z0-9]{8,}\b/g, " ");

function parseSignedAmountIssue(query: string): "negative" | "zero" | "overflow" | null {
  const negMatch = query.match(/(?:^|\s)-\s*(\d+(?:[.,]\d+)?)/);
  if (negMatch) return "negative";
  const nums = withoutAddresses(query).match(AMOUNT_RE);
  if (!nums) return null;
  for (const raw of nums) {
    const n = Number(cleanAmountInput(raw));
    if (Number.isFinite(n) && n === 0 && !/0\.\d*[1-9]/.test(raw)) {
      return "zero";
    }
    if (Number.isFinite(n) && n > 10_000_000) {
      return "overflow";
    }
  }
  return null;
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

/** The amount the user wrote, or null. A percentage is not an amount. */
function parseAmount(text: string): string | null {
  const m = withoutAddresses(text)
    .replace(/\d+(?:[.,]\d+)?\s*%/g, " ")
    .match(AMOUNT_RE);
  return m ? cleanAmountInput(m[0]) : null;
}

const couldNotRead = (isId: boolean, what: string) =>
  isId
    ? `Data ${what} tidak bisa dibaca dari jaringan saat ini, jadi aku tidak bisa kasih angka. Coba lagi sebentar.`
    : `I could not read ${what} from the network right now, so I have no figures to give. Please try again shortly.`;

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
  sdex: "Stellar order book",
};

export function extractSmartRouteSummary(d: Record<string, unknown>): {
  routeName: string;
  estimatedShares: number;
  priceImpactPct: number;
  amountOut: number;
  transactions: number;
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
    transactions: rawKind === "sdex" ? 2 : 1,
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
  const query = rawQuery.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 800);
  const lower = query.toLowerCase();
  const isId = isIndonesianQuery(lower);
  const mcpCall = context.mcpCall ?? defaultMcpCall;
  const onToolEvent = context.onToolEvent;
  const traces: AgentToolTrace[] = [];

  // Guardrail 0: Empty, emoji-only, or punctuation-only input
  if (query.replace(/[^a-zA-Z0-9]/g, "").length < 2) {
    return {
      text: isId
        ? "Halo! Aku V, agent-nya Vane. Kamu bisa tanya perbandingan APY vault, quote Zap lintas aset, cek profit/posisi, atau langsung jalankan deposit, withdraw, transfer, dan ganti mata uang."
        : "Hi! I am V, Vane's agent. Ask me to compare live vault APYs, quote a cross-asset Zap, check your profit/positions, or run deposit, withdraw, transfer, and UI settings.",
      toolTraces: traces,
      actions: [
        { label: `Open ${vaultLabel(context.activeVaultId)}`, kind: "open_vault", vaultId: context.activeVaultId },
        { label: "Open Risk Monitor", kind: "open_risk" },
      ],
      suggestions: [...AGENT_STARTER_PROMPTS],
    };
  }

  // Guardrail 1: Security, prompt injection, XSS, and unauthorized on-chain actions
  const blocked = classifyGuardrail(query, isId);
  if (blocked) {
    return blocked;
  }

  // Guardrail 2: Guaranteed profit / unrealistic APY bait
  if (/\b(guaranteed|pasti untung|anti rugi|100% profit|500% apy|risk.?free)\b/.test(lower)) {
    return {
      text: isId
        ? "Tidak ada yield yang dijamin atau bebas risiko di DeFi. APY di Vane bersifat variabel mengikuti penggunaan pool nyata di Blend v2.1, DeFindex, Soroswap, dan Aquarius. Cek metrik live sebelum deposit."
        : "No yield in DeFi is guaranteed or risk-free. Vane vault APYs are variable and come from real on-chain activity across Blend v2.1, DeFindex, Soroswap, and Aquarius. Always review live metrics before depositing.",
      toolTraces: traces,
      actions: [
        { label: "Open Risk Monitor", kind: "open_risk" },
        { label: "Open Risk Disclosure", kind: "open_legal", legalDoc: "risk" },
      ],
      suggestions: ["Compare live vault yields", "Run live safety & PQ check"],
    };
  }

  // 0a. Slippage Tolerance
  if (/\b(slippage|toleransi)\b/.test(lower)) {
    const pctMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const bpsMatch = lower.match(/(\d+)\s*bps/);
    let bps = pctMatch
      ? Math.round(Number(pctMatch[1].replace(",", ".")) * 100)
      : bpsMatch
        ? Math.round(Number(bpsMatch[1]))
        : 50;
    if (!Number.isFinite(bps) || bps < 10 || bps > 500) {
      return {
        text: isId
          ? "Batas slippage yang didukung adalah 0.10% (10 bps) hingga 5.00% (500 bps). Contoh: ketik 'set slippage 1%' atau 'set slippage 50 bps'."
          : "Supported slippage tolerance is 0.10% (10 bps) to 5.00% (500 bps). Try 'set slippage 1%' or 'set slippage 50 bps'.",
        toolTraces: traces,
        actions: [{ label: "Set Slippage to 0.50%", kind: "set_slippage", slippageBps: 50 }],
        suggestions: ["Set slippage 1%", "Quote 25 XLM to vUSDC Zap"],
      };
    }
    const pctLabel = `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 2)}%`;
    return {
      text: isId
        ? `Klik tombol di bawah untuk mengatur slippage tolerance Smart Route ke ${pctLabel} (${bps} bps).`
        : `Click below to set Smart Route slippage tolerance to ${pctLabel} (${bps} bps).`,
      toolTraces: traces,
      actions: [
        {
          label: `Set Slippage to ${pctLabel}`,
          kind: "set_slippage",
          slippageBps: bps,
        },
      ],
      suggestions: ["Quote 25 XLM to vUSDC Zap", "Compare live vault yields"],
    };
  }

  // 0a2. Compact Numbers Toggle
  if (/\b(compact number|compact numbers|angka ringkas|singkat angka)\b/.test(lower)) {
    return {
      text: isId
        ? "Klik tombol di bawah untuk mengubah format angka ringkas (K/M) di seluruh aplikasi."
        : "Click below to toggle compact number formatting across the app.",
      toolTraces: traces,
      actions: [{ label: "Toggle Compact Numbers", kind: "toggle_compact_numbers" }],
      suggestions: ["Switch currency to IDR", "Compare live vault yields"],
    };
  }

  // 0a3. Async Request Redeem
  if (/\b(request redeem|async redeem|antri redeem|queue redeem)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const pct = parsePercentToken(lower);
    const held = context.clientSnapshot?.vaults?.[targetVault]?.shares ?? 0;
    const amountStr =
      pct && held > 0 ? ((held * pct) / 100 / 10_000_000).toFixed(7) : parseAmount(query);
    if (!context.walletAddr) {
      return {
        text: isId
          ? "Hubungkan wallet Stellar kamu dulu untuk mengajukan async redeem."
          : "Connect your Stellar wallet first to request an async redemption.",
        toolTraces: traces,
        actions: [{ label: "Connect Wallet", kind: "connect_wallet" }],
        suggestions: ["Check my profit & positions"],
      };
    }
    if (!amountStr || !(Number(amountStr) > 0)) {
      return {
        text: isId
          ? `Tulis jumlah share yang mau diantrikan, contoh: 'antri redeem 10 ${vaultLabel(targetVault)}'.`
          : `Tell me how many shares to queue, for example 'request redeem 10 ${vaultLabel(targetVault)}'.`,
        toolTraces: traces,
        actions: [{ label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault }],
        suggestions: ["Check my profit & positions"],
      };
    }
    return {
      text: isId
        ? `Klik tombol di bawah untuk mengajukan antrian async redeem ${amountStr} ${vaultLabel(targetVault)}.`
        : `Click below to submit an async redemption request for ${amountStr} ${vaultLabel(targetVault)}.`,
      toolTraces: traces,
      actions: [
        {
          label: `Request Async Redeem (${vaultLabel(targetVault)})`,
          kind: "request_redeem",
          vaultId: targetVault,
          amount: amountStr,
        },
      ],
      suggestions: ["Cancel redeem", "Check my profit & positions"],
    };
  }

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
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal transfer harus lebih besar dari 0 dan di bawah 10,000,000 unit. Contoh: 'transfer 5 vXLM ke G...'."
          : "Transfer amount must be greater than 0 and under 10,000,000 units. Example: 'transfer 5 vXLM to G...'.",
        toolTraces: traces,
        actions: [{ label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault }],
        suggestions: ["Check my profit & positions"],
      };
    }
    const pct = parsePercentToken(lower);
    const amountStr = parseAmount(query);
    const what = pct ? (pct === 100 ? "Max" : `${pct}%`) : (amountStr ?? "");
    const validAddr = query.match(/\b(G[A-Z2-7]{55})\b/);
    const invalidGToken = !validAddr ? query.match(/\b(G[A-Za-z0-9]{4,})\b/) : null;
    if (invalidGToken) {
      return {
        text: isId
          ? `Alamat Stellar "${invalidGToken[1]}" tidak valid (harus 56 karakter diawali huruf G). Kamu tetap bisa membuka form Transfer dan menempel alamat tujuan yang benar.`
          : `Stellar address "${invalidGToken[1]}" is invalid (must be 56 characters starting with G). You can still open the Transfer tab and paste a valid address.`,
        toolTraces: traces,
        actions: [
          {
            label: `Prefill Transfer ${what} ${vaultLabel(targetVault)}`.replace("  ", " "),
            kind: "prefill_transfer",
            vaultId: targetVault,
            ...(pct ? { percent: pct } : amountStr ? { amount: amountStr } : {}),
          },
        ],
        suggestions: ["Check my profit & positions"],
      };
    }
    const recipient = validAddr ? validAddr[1] : undefined;
    return {
      text: isId
        ? `Siap menyiapkan transfer ${what} ${vaultLabel(targetVault)}${recipient ? ` ke ${recipient.slice(0, 6)}...${recipient.slice(-4)}` : ""}. Klik tombol di bawah untuk membuka form Transfer yang sudah terisi.`
        : `Ready to transfer ${what} ${vaultLabel(targetVault)}${recipient ? ` to ${recipient.slice(0, 6)}...${recipient.slice(-4)}` : ""}. Click below to open the prefilled Transfer form.`,
      toolTraces: traces,
      actions: [
        {
          label: `Prefill Transfer ${what} ${vaultLabel(targetVault)}`.replace("  ", " "),
          kind: "prefill_transfer",
          vaultId: targetVault,
          ...(pct ? { percent: pct } : amountStr ? { amount: amountStr } : {}),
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
    /\b(currency|mata uang|kurs|fx|ganti|ubah|pindahin|switch|set|pakai|convert|ke)\b/.test(lower) &&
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
    if (!fx || rate == null) {
      return {
        text: isId
          ? `Kurs "${requestedCurrency}" tidak bisa diambil. Kodenya mungkin tidak didukung atau layanan kurs sedang mati. Coba kode valid seperti IDR, USD, EUR, JPY, SGD, atau GBP.`
          : `No rate for "${requestedCurrency}" right now. The code may not be supported, or the rate service is down. Try IDR, USD, EUR, JPY, SGD, or GBP.`,
        toolTraces: traces,
        actions: [
          { label: "Switch Currency to IDR", kind: "set_currency", currency: "IDR" },
          { label: "Switch Currency to USD", kind: "set_currency", currency: "USD" },
        ],
        suggestions: ["Switch currency to IDR", "Switch to dark mode"],
      };
    }
    const rateNote = ` (1 USD = ${rate.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${requestedCurrency})`;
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

  // 0h. Direct Navigation (Verify, Legal, Docs, Home Sections, Ops, Vault Tabs)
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
          kind: "open_legal",
          legalDoc: "verify",
          ...(contractMatch ? { contractId: contractMatch[1] } : {}),
        },
      ],
      suggestions: ["Run live safety & PQ check"],
    };
  }

  if (/\b(terms|ketentuan|syarat penggunaan|privacy|privasi|cookie|risk disclosure|pengungkapan risiko)\b/.test(lower)) {
    const doc = /\b(privacy|privasi|cookie)\b/.test(lower)
      ? "privacy"
      : /\b(risk disclosure|pengungkapan risiko)\b/.test(lower)
        ? "risk"
        : "terms";
    return {
      text: isId
        ? `Klik tombol di bawah untuk membuka dokumen legal ${doc} Vane.`
        : `Click below to open Vane's ${doc} legal document.`,
      toolTraces: traces,
      actions: [{ label: `Open ${doc.toUpperCase()}`, kind: "open_legal", legalDoc: doc }],
      suggestions: ["Run live safety & PQ check"],
    };
  }

  if (/\b(simulator|simulasi|attack lab|exploit lab|uji serangan|faq)\b/.test(lower)) {
    const sectionId = /\b(attack lab|exploit lab|uji serangan)\b/.test(lower)
      ? "attack-lab"
      : /\b(faq)\b/.test(lower)
        ? "faq"
        : "simulator";
    return {
      text: isId
        ? `Klik tombol di bawah untuk langsung melompat ke bagian ${sectionId} di halaman utama.`
        : `Click below to jump straight to the ${sectionId} section on the homepage.`,
      toolTraces: traces,
      actions: [{ label: `Open ${sectionId}`, kind: "open_home_section", sectionId }],
      suggestions: ["Compare live vault yields"],
    };
  }

  if (/\b(docs|dokumentasi|mcp docs|sdk|cli)\b/.test(lower)) {
    const docChapter = /\b(safe|security|keamanan)\b/.test(lower)
      ? "security"
      : /\b(api|mcp|sdk|cli)\b/.test(lower)
        ? "api"
        : "overview";
    return {
      text: isId
        ? `Klik tombol di bawah untuk membuka dokumentasi Vane (${docChapter}).`
        : `Click below to open Vane documentation (${docChapter}).`,
      toolTraces: traces,
      actions: [{ label: `Open Docs (${docChapter})`, kind: "open_docs", docChapter }],
      suggestions: ["Compare live vault yields"],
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
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal Zap harus lebih besar dari 0 dan di bawah 10,000,000 unit. Contoh: 'Quote 25 XLM to vUSDC Zap'."
          : "Zap amount must be greater than 0 and under 10,000,000 units. Example: 'Quote 25 XLM to vUSDC Zap'.",
        toolTraces: traces,
        actions: [{ label: "Open vXLM", kind: "open_vault", vaultId: "xlm" }],
        suggestions: ["Quote 25 XLM to vUSDC Zap", "Compare live vault yields"],
      };
    }
    const fromVault = zapPairMatch
      ? (parseVaultMention(zapPairMatch[1]) ?? context.activeVaultId)
      : context.activeVaultId;
    const toVault = zapPairMatch
      ? (parseVaultMention(zapPairMatch[2]) ?? (fromVault === "xlm" ? "usdc" : "xlm"))
      : fromVault === "xlm"
        ? "usdc"
        : "xlm";

    if (fromVault === toVault) {
      const amountStr = parseAmount(query) ?? "50";
      return {
        text: isId
          ? `${assetLabel(fromVault)} ke ${vaultLabel(toVault)} adalah aset yang sama, jadi tidak perlu swap/Zap. Kamu bisa langsung deposit 1 langkah dengan 0% fee.`
          : `${assetLabel(fromVault)} to ${vaultLabel(toVault)} is the same asset, so no cross-asset swap is needed. You can deposit directly in 1 transaction with 0% fee.`,
        toolTraces: traces,
        actions: [
          {
            label: `Open & Prefill ${amountStr} ${assetLabel(fromVault)}`,
            kind: "prefill_deposit",
            vaultId: toVault,
            payAsset: fromVault,
            amount: amountStr,
          },
        ],
        suggestions: ["Quote 25 XLM to vUSDC Zap", "Compare live vault yields"],
      };
    }

    const amountStr = parseAmount(query) ?? (fromVault === "xlm" ? "25" : "5");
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
        text: `Live Smart Route quote for ${amountStr} ${assetLabel(fromVault)} into ${vaultLabel(toVault)}: ${s.routeName}, est. ${sharesOut} ${vaultLabel(toVault)} (${impact}% price impact) in ${s.transactions === 2 ? "2 transactions: swap, then deposit" : "1 atomic transaction"}.`,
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
    return {
      text: isId
        ? `Tidak ada quote untuk ${amountStr} ${assetLabel(fromVault)} ke ${vaultLabel(toVault)} saat ini. Pool mungkin kurang likuid atau jaringan sibuk.`
        : `No quote is available for ${amountStr} ${assetLabel(fromVault)} into ${vaultLabel(toVault)} right now. The pool may lack liquidity or the network may be busy.`,
      toolTraces: traces,
      actions: [{ label: `Open ${vaultLabel(toVault)}`, kind: "open_vault", vaultId: toVault }],
      suggestions: ["Compare live vault yields"],
    };
  }

  // 2. Withdraw Preview
  if (/\b(withdraw|wd|tarik|narik|cairin|redeem|keluar)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal withdraw harus lebih besar dari 0 dan di bawah 10,000,000 unit. Kamu juga bisa ketik 'tarik semua vXLM'."
          : "Withdraw amount must be greater than 0 and under 10,000,000 units. You can also say 'withdraw max vXLM'.",
        toolTraces: traces,
        actions: [{ label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault }],
        suggestions: ["Check my profit & positions", "Compare live vault yields"],
      };
    }
    const pct = parsePercentToken(lower);
    const held = (context.clientSnapshot?.vaults?.[targetVault]?.shares ?? 0) / 10_000_000;
    const typed = parseAmount(query);
    const unit = /\bv(usdc|xlm|eur)\b/.test(lower) ? ("shares" as const) : ("assets" as const);
    const probe = pct ? (held * pct) / 100 : Number(typed ?? 0);
    const wd =
      probe > 0
        ? await tracedCall(
            mcpCall,
            traces,
            "preview_withdraw",
            { vault: targetVault, shares: Number(probe.toFixed(7)) },
            (d) => `${Number(d.assetsOut || 0).toFixed(4)} ${assetLabel(targetVault)}`,
            onToolEvent
          )
        : null;
    const assetsOut = Number(wd?.assetsOut ?? 0);
    const shareName = vaultLabel(targetVault);
    const assetName = assetLabel(targetVault);
    const what = pct
      ? `${pct === 100 ? "Max" : `${pct}%`} ${shareName}`
      : typed
        ? `${typed} ${unit === "shares" ? shareName : assetName}`
        : shareName;
    let estimate = "";
    if (assetsOut > 0) {
      // Asking for assets burns fewer shares than the number typed, at the same price per share.
      estimate =
        !pct && unit === "assets"
          ? isId
            ? ` Estimasi ${((probe * probe) / assetsOut).toFixed(4)} ${shareName} dipakai.`
            : ` That uses about ${((probe * probe) / assetsOut).toFixed(4)} ${shareName}.`
          : isId
            ? ` Estimasi yang diterima ${assetsOut.toFixed(4)} ${assetName}.`
            : ` You receive about ${assetsOut.toFixed(4)} ${assetName}.`;
    } else if (probe > 0) {
      estimate = isId ? " Estimasi tidak bisa dibaca saat ini." : " The estimate could not be read right now.";
    }
    return {
      text: isId
        ? `Withdraw ${what} dengan 0% exit fee.${estimate} Klik tombol di bawah untuk membuka form.`
        : `Withdraw ${what} with 0% exit fee.${estimate} Click below to open the form.`,
      toolTraces: traces,
      actions: [
        {
          label: `Prefill Withdraw ${what}`,
          kind: "prefill_withdraw",
          vaultId: targetVault,
          ...(pct ? { percent: pct } : typed ? { amount: typed, unit } : {}),
        },
      ],
      suggestions: ["Check my vault position", "Compare live vault yields"],
    };
  }

  // 3. Direct Deposit Preview (supports Indonesian slang: naro/naruh/nabung/masuk/setor/depo)
  if (/\b(deposit|depo|naro|naruh|nabung|masuk|setor|preview)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal deposit harus lebih besar dari 0 dan di bawah 10,000,000 unit. Contoh: 'deposit 50 XLM'."
          : "Deposit amount must be greater than 0 and under 10,000,000 units. Example: 'deposit 50 XLM'.",
        toolTraces: traces,
        actions: [{ label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault }],
        suggestions: ["Compare live vault yields", "Quote 25 XLM to vUSDC Zap"],
      };
    }
    const pct = parsePercentToken(lower);
    const amountStr = parseAmount(query);
    const dep =
      !pct && amountStr
        ? await tracedCall(
            mcpCall,
            traces,
            "preview_deposit",
            { vault: targetVault, amountUsdc: Number(amountStr) },
            (d) => `${Number(d.sharesOut || 0).toFixed(4)} ${vaultLabel(targetVault)}`,
            onToolEvent
          )
        : null;
    const what = `${pct ? (pct === 100 ? "Max" : `${pct}%`) : (amountStr ?? "")} ${assetLabel(targetVault)}`.trim();
    const estimate = dep
      ? isId
        ? ` Estimasi ${Number(dep.sharesOut || 0).toFixed(4)} ${vaultLabel(targetVault)} pada share price ${Number(dep.exchangeRate || 1).toFixed(4)} ${assetLabel(targetVault)}.`
        : ` That mints about ${Number(dep.sharesOut || 0).toFixed(4)} ${vaultLabel(targetVault)} at share price ${Number(dep.exchangeRate || 1).toFixed(4)} ${assetLabel(targetVault)}.`
      : !pct && amountStr
        ? isId
          ? " Estimasi share tidak bisa dibaca saat ini."
          : " The share estimate could not be read right now."
        : "";
    return {
      text: isId
        ? `Deposit ${what} ke ${vaultLabel(targetVault)} dengan 0% fee.${estimate}`
        : `Deposit ${what} into ${vaultLabel(targetVault)} with 0% entry fee.${estimate}`,
      toolTraces: traces,
      actions: [
        {
          label: `Open & Prefill ${what}`,
          kind: "prefill_deposit",
          vaultId: targetVault,
          payAsset: targetVault,
          ...(pct ? { percent: pct } : amountStr ? { amount: amountStr } : {}),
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
      if (!p && !snap) {
        return `${vaultLabel(v)}: ${isId ? "tidak bisa dibaca saat ini" : "could not be read right now"}`;
      }
      const sh = p ? Number(p.shares || 0) : (snap?.shares ?? 0) / 10_000_000;
      const val = p ? Number(p.currentValueAssets || 0) : (snap?.currentValue ?? 0);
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
    if (!alerts && !p30) {
      return {
        text: couldNotRead(isId, `${vaultLabel(context.activeVaultId)} safety`),
        toolTraces: traces,
        actions: [{ label: "Open Risk Monitor", kind: "open_risk" }],
        suggestions: ["Run live safety & PQ check"],
      };
    }
    const alertList = Array.isArray(alerts?.alerts)
      ? (alerts.alerts as Array<{ title?: string; severity?: string }>)
      : [];
    const open = alertList.filter((a) => a.severity !== "info");
    const alertText = !alerts
      ? "alerts could not be read right now"
      : open.length > 0
        ? `${open.length} active notice(s) (${open[0].title})`
        : "no active notices";
    const p30Text = p30
      ? `Protocol 30 CAP-87 ML-DSA-65 Guardian nonce #${String(p30.cap87PqGuardianNonce ?? 0)}, timelock ${Number(p30.timelockSeconds ?? 0) / 3600}h${p30.contractTtlMinDays != null ? `, ${p30.contractTtlMinDays}d until contract storage expires` : ""}`
      : "Protocol 30 status could not be read right now";
    return {
      text: `Live ${vaultLabel(context.activeVaultId)} safety check: ${alertText}. ${p30Text}.`,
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
    const ids: VaultId[] = ["xlm", "usdc", "eur"];
    const items = ids
      .flatMap((v, i) => {
        const d = exposures[i];
        return d
          ? [{ v, apyPct: Number(d.blendedApyBps || 0) / 100, tvl: Number(d.totalAssets ?? 0) }]
          : [];
      })
      .sort((a, b) => b.apyPct - a.apyPct);
    if (items.length === 0) {
      return {
        text: couldNotRead(isId, "vault APY"),
        toolTraces: traces,
        actions: [{ label: "Open Risk Monitor", kind: "open_risk" }],
        suggestions: ["Compare live vault yields"],
      };
    }
    const missing = ids.filter((v) => !items.some((x) => x.v === v)).map(vaultLabel);

    const best = items[0];
    const summary = items
      .map(
        (x) =>
          `${vaultLabel(x.v)}: ${x.apyPct.toFixed(2)}% APY (TVL ${x.tvl.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${assetLabel(x.v)})`
      )
      .join(" | ");

    return {
      text: `Live vault comparison (highest APY is ${vaultLabel(best.v)} at ${best.apyPct.toFixed(2)}%): ${summary}.${missing.length ? ` Not readable right now: ${missing.join(", ")}.` : ""}`,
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
    text: `I am V, connected live to Vane's 14-tool Stellar MCP server. ${vaultLabel(context.activeVaultId)} is currently at ${activeApy}% Net APY with 0% deposit/withdraw fees and 10% HWM performance fee on net new profit. Ask me to compare yields, quote a cross-asset Zap, preview a deposit/withdraw, or inspect live safety guards.`,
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
