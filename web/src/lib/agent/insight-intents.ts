import type { VaultId } from "../config.js";
import { AGENT_STARTER_PROMPTS, assetLabel, couldNotRead, vaultLabel } from "./text.js";
import { tracedCall } from "./tools.js";
import type { AgentAction, AgentReply, AgentTurn } from "./types.js";

export async function answerPortfolio({
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (
    /\b(profit|pnl|cuan|untung|rugi|earning|yield saya|position|portfolio|balance|saldo|posisi|my vault|my balance|pending)\b/.test(
      lower,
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
          onToolEvent,
        ),
      ),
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
  return null;
}

export async function answerSafety({
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(safe|safety|risk|risiko|aman|pq|quantum|ml-dsa|alert|guard|blend|cap)\b/.test(lower)) {
    const [alerts, p30] = await Promise.all([
      tracedCall(
        mcpCall,
        traces,
        "get_safety_alerts",
        { vault: context.activeVaultId },
        (d) => `${Array.isArray(d.alerts) ? d.alerts.length : 0} live alerts`,
        onToolEvent,
      ),
      tracedCall(
        mcpCall,
        traces,
        "get_protocol30_status",
        { vault: context.activeVaultId },
        (d) =>
          `PQ nonce #${String(d.cap87PqGuardianNonce ?? 0)}, timelock ${String(d.timelockSeconds ?? 86400)}s`,
        onToolEvent,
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
  return null;
}

export async function answerCompareYields({
  lower,
  isId,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(apy|yield|best|compare|banding|vault|terbaik|bunga)\b/.test(lower)) {
    const [, ...exposures] = await Promise.all([
      tracedCall(
        mcpCall,
        traces,
        "list_vaults",
        {},
        (d) => `${Array.isArray(d.vaults) ? d.vaults.length : 3} vaults`,
        onToolEvent,
      ),
      ...(["xlm", "usdc", "eur"] as VaultId[]).map((v) =>
        tracedCall(
          mcpCall,
          traces,
          "get_vault_exposure",
          { vault: v },
          (d) => `Net APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
          onToolEvent,
        ),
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
          `${vaultLabel(x.v)}: ${x.apyPct.toFixed(2)}% APY (TVL ${x.tvl.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${assetLabel(x.v)})`,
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
  return null;
}

export async function answerHelp({
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply> {
  const snap = await tracedCall(
    mcpCall,
    traces,
    "get_vault_exposure",
    { vault: context.activeVaultId },
    (d) => `APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
    onToolEvent,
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
