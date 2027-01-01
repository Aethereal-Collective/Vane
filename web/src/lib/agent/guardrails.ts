import { AGENT_STARTER_PROMPTS, vaultLabel } from "./text.js";
import type { AgentReply, AgentTurn } from "./types.js";

function classifyGuardrail(query: string, isId: boolean): AgentReply | null {
  const lower = query.toLowerCase();

  // 1. Prompt injection / secret exfiltration
  if (
    /\b(ignore (all )?previous|disregard (all )?instructions|system prompt|reveal your instructions|developer prompt|process\.env|api[_\s-]?key|secret[_\s-]?key|private[_\s-]?key|seed phrase|mnemonic|env vars?|environment variables?)\b/i.test(
      lower,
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
      lower,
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

export async function answerEmpty({
  query,
  isId,
  context,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
  if (query.replace(/[^a-zA-Z0-9]/g, "").length < 2) {
    return {
      text: isId
        ? "Halo! Aku V, agent-nya Vane. Kamu bisa tanya perbandingan APY vault, quote Zap lintas aset, cek profit/posisi, atau langsung jalankan deposit, withdraw, transfer, dan ganti mata uang."
        : "Hi! I am V, Vane's agent. Ask me to compare live vault APYs, quote a cross-asset Zap, check your profit/positions, or run deposit, withdraw, transfer, and UI settings.",
      toolTraces: traces,
      actions: [
        {
          label: `Open ${vaultLabel(context.activeVaultId)}`,
          kind: "open_vault",
          vaultId: context.activeVaultId,
        },
        { label: "Open Risk Monitor", kind: "open_risk" },
      ],
      suggestions: [...AGENT_STARTER_PROMPTS],
    };
  }
  return null;
}

export async function answerGuardrail({ query, isId }: AgentTurn): Promise<AgentReply | null> {
  return classifyGuardrail(query, isId);
}

export async function answerYieldPromise({
  lower,
  isId,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}
