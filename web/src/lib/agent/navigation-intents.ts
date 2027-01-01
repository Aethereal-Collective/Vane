import { parseVaultMention } from "./parse.js";
import { vaultLabel } from "./text.js";
import { tracedCall } from "./tools.js";
import type { AgentReply, AgentTurn, AgentVaultTabId } from "./types.js";

export async function answerVerify({
  query,
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerLegal({ lower, isId, traces }: AgentTurn): Promise<AgentReply | null> {
  if (
    /\b(terms|ketentuan|syarat penggunaan|privacy|privasi|cookie|risk disclosure|pengungkapan risiko)\b/.test(
      lower,
    )
  ) {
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
  return null;
}

export async function answerHomeSection({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerDocs({ lower, isId, traces }: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerOperatorConsole({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
  if (
    /\b(ops|operator|guardian|curator|allocator|console)\b/.test(lower) &&
    !/\b(pq|ml-dsa|safe|safety|aman)\b/.test(lower)
  ) {
    return {
      text: isId
        ? "Membuka Operator Console (/ops) untuk memantau pemisahan 4 role (Owner, Curator, Allocator, Guardian) dan kontrol timelock."
        : "Open the Operator Console (/ops) to inspect 4-role separation (Owner, Curator, Allocator, Guardian) and timelock controls.",
      toolTraces: traces,
      actions: [{ label: "Open Operator Console", kind: "open_ops" }],
      suggestions: ["Run live safety & PQ check"],
    };
  }
  return null;
}

export async function answerVaultTab({
  query,
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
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
        { vault: targetVault, range: "7D" },
        (d) => `${Array.isArray(d.points) ? d.points.length : 0} history points`,
        onToolEvent,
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
  return null;
}
