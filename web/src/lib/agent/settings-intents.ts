import { parseCurrencyCode } from "./parse.js";
import { tracedCall } from "./tools.js";
import type { AgentReply, AgentTurn } from "./types.js";

export async function answerSlippage({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(slippage|toleransi)\b/.test(lower)) {
    const pctMatch = lower.match(/(\d+(?:[.,]\d+)?)\s*%/);
    const bpsMatch = lower.match(/(\d+)\s*bps/);
    const bps = pctMatch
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
  return null;
}

export async function answerCompactNumbers({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerCurrency({
  query,
  lower,
  isId,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  const requestedCurrency = parseCurrencyCode(query);
  if (
    requestedCurrency &&
    /\b(currency|mata uang|kurs|fx|ganti|ubah|pindahin|switch|set|pakai|convert|ke)\b/.test(
      lower,
    ) &&
    !/\b(zap|swap|depo|deposit|withdraw|tarik)\b/.test(lower)
  ) {
    const fx = await tracedCall(
      mcpCall,
      traces,
      "get_fx_rates",
      { toCurrency: requestedCurrency, amountUsd: 1 },
      (d) =>
        `1 USD = ${Number(d.rate || 1).toLocaleString("en-US", { maximumFractionDigits: 4 })} ${requestedCurrency}`,
      onToolEvent,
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
  return null;
}

export async function answerTheme({ lower, isId, traces }: AgentTurn): Promise<AgentReply | null> {
  if (
    /\b(dark mode|light mode|tema gelap|tema terang|dark theme|light theme|mode gelap|mode terang)\b/.test(
      lower,
    )
  ) {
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
  return null;
}

export async function answerHideBalances({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
  if (
    /\b(hide balance|show balance|sembunyikan saldo|tampilkan saldo|privacy mode)\b/.test(lower)
  ) {
    return {
      text: isId
        ? "Klik tombol di bawah untuk mengubah mode sembunyikan saldo (Hide Balances) di seluruh aplikasi."
        : "Click below to toggle Hide Balances privacy mode across the app.",
      toolTraces: traces,
      actions: [{ label: "Toggle Hide Balances", kind: "toggle_hide_balances" }],
      suggestions: ["Check my profit & positions"],
    };
  }
  return null;
}

export async function answerDisconnect({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}
