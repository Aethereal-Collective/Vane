import {
  parseAmount,
  parsePercentToken,
  parseSignedAmountIssue,
  parseVaultMention,
} from "./parse.js";
import { assetLabel, extractSmartRouteSummary, vaultLabel } from "./text.js";
import { tracedCall } from "./tools.js";
import type { AgentReply, AgentTurn } from "./types.js";

export async function answerRequestRedeem({
  query,
  lower,
  isId,
  context,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
        actions: [
          { label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault },
        ],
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
  return null;
}

export async function answerCancelRedeem({
  query,
  lower,
  isId,
  context,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerFaucet({
  lower,
  isId,
  context,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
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
  return null;
}

export async function answerHarvest({
  query,
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(harvest|panen|accrue|compound)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const snap = await tracedCall(
      mcpCall,
      traces,
      "get_vault_exposure",
      { vault: targetVault },
      (d) => `Net APY ${(Number(d.blendedApyBps || 0) / 100).toFixed(2)}%`,
      onToolEvent,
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
  return null;
}

export async function answerTransfer({
  query,
  lower,
  isId,
  context,
  traces,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(transfer|kirim|send)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal transfer harus lebih besar dari 0 dan di bawah 10,000,000 unit. Contoh: 'transfer 5 vXLM ke G...'."
          : "Transfer amount must be greater than 0 and under 10,000,000 units. Example: 'transfer 5 vXLM to G...'.",
        toolTraces: traces,
        actions: [
          { label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault },
        ],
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
  return null;
}

export async function answerZap({
  query,
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  const zapPairMatch = lower.match(
    /\b(vusdc|usdc|vxlm|xlm|veur|eurc|eur)\b.*?\b(?:to|ke|into|->)\b.*?\b(vusdc|usdc|vxlm|xlm|veur|eurc|eur)\b/,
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
      onToolEvent,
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
  return null;
}

export async function answerWithdraw({
  query,
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(withdraw|wd|tarik|narik|cairin|redeem|keluar)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal withdraw harus lebih besar dari 0 dan di bawah 10,000,000 unit. Kamu juga bisa ketik 'tarik semua vXLM'."
          : "Withdraw amount must be greater than 0 and under 10,000,000 units. You can also say 'withdraw max vXLM'.",
        toolTraces: traces,
        actions: [
          { label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault },
        ],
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
            onToolEvent,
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
      estimate = isId
        ? " Estimasi tidak bisa dibaca saat ini."
        : " The estimate could not be read right now.";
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
  return null;
}

export async function answerDeposit({
  query,
  lower,
  isId,
  context,
  traces,
  mcpCall,
  onToolEvent,
}: AgentTurn): Promise<AgentReply | null> {
  if (/\b(deposit|depo|naro|naruh|nabung|masuk|setor|preview)\b/.test(lower)) {
    const targetVault = parseVaultMention(query) ?? context.activeVaultId;
    const issue = parseSignedAmountIssue(query);
    if (issue) {
      return {
        text: isId
          ? "Nominal deposit harus lebih besar dari 0 dan di bawah 10,000,000 unit. Contoh: 'deposit 50 XLM'."
          : "Deposit amount must be greater than 0 and under 10,000,000 units. Example: 'deposit 50 XLM'.",
        toolTraces: traces,
        actions: [
          { label: `Open ${vaultLabel(targetVault)}`, kind: "open_vault", vaultId: targetVault },
        ],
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
            onToolEvent,
          )
        : null;
    const what =
      `${pct ? (pct === 100 ? "Max" : `${pct}%`) : (amountStr ?? "")} ${assetLabel(targetVault)}`.trim();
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
  return null;
}
