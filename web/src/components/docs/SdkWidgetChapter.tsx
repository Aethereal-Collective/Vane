import { ArrowUpRight } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { Skeleton } from "skullet/react";
import { VANE_CONTRACTS } from "../../lib/config";
import { encodePartnerMuxedAddress } from "../../lib/stellar";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

interface SdkWidgetChapterProps {
  partnerVolLoading: boolean;
  partnerVol: { directUsd: number; muxedUsd: number } | null;
  cleanPartnerId: string;
  partnerIdInput: string;
  setPartnerIdInput: Dispatch<SetStateAction<string>>;
  embedAmountInput: string;
  setEmbedAmountInput: Dispatch<SetStateAction<string>>;
  setEmbedTheme: Dispatch<SetStateAction<"dark" | "light">>;
  embedTheme: "dark" | "light";
  setIntegrationTab: Dispatch<SetStateAction<"iframe" | "sdk" | "muxed">>;
  integrationTab: "iframe" | "sdk" | "muxed";
  onCopy: (text: string) => void;
  copiedId: string;
}

export function SdkWidgetChapter({
  partnerVolLoading,
  partnerVol,
  cleanPartnerId,
  partnerIdInput,
  setPartnerIdInput,
  embedAmountInput,
  setEmbedAmountInput,
  setEmbedTheme,
  embedTheme,
  setIntegrationTab,
  integrationTab,
  onCopy,
  copiedId,
}: SdkWidgetChapterProps) {
  const cleanAmountNum = Number(embedAmountInput);
  const cleanAmount =
    Number.isFinite(cleanAmountNum) && cleanAmountNum > 0 ? String(cleanAmountNum) : "500";
  const embedPath = `/vaults?partner=${cleanPartnerId}&theme=${embedTheme}&amount=${cleanAmount}&compact=1`;
  const embedFullUrl = `https://vane.aethereal.top${embedPath}`;
  const muxedPartnerAddress = encodePartnerMuxedAddress(
    VANE_CONTRACTS.routerId || "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3",
    Number(cleanPartnerId),
  );
  const iframeSnippet = `<iframe
  src="${embedFullUrl}"
  title="Vane Vaults"
  style="width:100%;min-height:560px;border:0;border-radius:12px;"
  allow="clipboard-write"
></iframe>

// Or generate via @vane/sdk:
import { createVaneWidgetIframeHtml } from "@vane/sdk";
const html = createVaneWidgetIframeHtml({ partnerId: ${cleanPartnerId}, theme: "${embedTheme}", defaultAmount: ${cleanAmount}, compact: true });`;
  const headlessSnippet = `import { VaneClient } from "@vane/sdk";

const vane = new VaneClient({
  network: "testnet",
  routerId: "${VANE_CONTRACTS.routerId || "CBPEKNTCNKROGIAZWHAXI5VBPBTGHBQSGFUEFVZ4BJDGU6U2SZ5UBON3"}",
  partnerId: ${cleanPartnerId},
});

// 1. Streamable HTTP MCP (14 tools + 3 resources): https://vane.aethereal.top/api/mcp
//    Tools: list_vaults, get_vault_exposure, get_user_position, get_safety_alerts, get_risk_graph,
//           get_vault_history, preview_deposit, preview_withdraw, quote_smart_route, get_fx_rates,
//           get_protocol30_status, build_deposit_xdr, build_withdraw_xdr, build_zap_deposit_xdr
// 2. Stdio MCP Connector, built from packages/mcp in the Vane repository:
//    { "mcpServers": { "vane-protocol": { "command": "node", "args": ["/path/to/Vane/packages/mcp/dist/index.js"] } } }`;
  const muxedSnippet = `// Send XLM/USDC directly to this deterministic CAP-84 W... address from any Stellar wallet:
// ${muxedPartnerAddress}
// Volume is attributed on-chain to muxed_volume(${cleanPartnerId}) without extra Soroban wrappers.`;

  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)]">
          <CardTitle className="text-base">
            Partner Gateway, Slippage Quotes &amp; On-Chain Attribution
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5 text-sm leading-relaxed text-[var(--fg-body)]">
          <p>
            Wallets and Stellar applications can embed Vane vaults using the unified gateway
            entrypoints on <span className="font-mono text-[var(--fg)]">VaneRouter</span>. Every
            partner call enforces explicit slippage protection and records cumulative attributed
            volume on-chain by <span className="font-mono text-[var(--fg)]">partner_id</span>.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {[
              {
                fn: "deposit_with_partner(user, amount, min_shares_out, partner_id)",
                desc: "Mints vault shares with slippage protection and increments persistent PartnerVolume(partner_id).",
              },
              {
                fn: "withdraw_min(user, shares, min_assets_out, partner_id)",
                desc: "Burns vault shares and returns the asset only if redeemed assets meet or exceed min_assets_out.",
              },
              {
                fn: "partner_volume(partner_id) -> i128",
                desc: "Public read-only getter returning the total asset stroops deposited via a partner ID.",
              },
              {
                fn: "get_user_position(user) -> UserPosition",
                desc: "Returns shares, pending redeems, on-chain cost basis, current value, and unrealized P&L.",
              },
            ].map((item) => (
              <div
                key={item.fn}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
              >
                <div className="font-mono text-xs font-semibold text-[var(--fg)]">{item.fn}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--fg-body)]">{item.desc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <CardTitle className="text-base">Partner Widget &amp; Integration Playground</CardTitle>
            {(partnerVolLoading || partnerVol) && (
              <Skeleton loading={partnerVolLoading && !partnerVol}>
                <div className="mt-1 font-mono text-xs text-[var(--muted)]">
                  {partnerVol
                    ? `On-chain Partner #${cleanPartnerId} Volume: Direct $${partnerVol.directUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} · CAP-84 Muxed $${partnerVol.muxedUsd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                    : `On-chain Partner #${cleanPartnerId} Volume: Direct $0.00 · CAP-84 Muxed $0.00`}
                </div>
              </Skeleton>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-1.5">
              <label htmlFor="vane-partner-id" className="font-mono text-xs text-[var(--muted)]">
                Partner ID
              </label>
              <Input
                id="vane-partner-id"
                type="text"
                value={partnerIdInput}
                onChange={(e) => setPartnerIdInput(e.target.value)}
                className="h-8 w-20 rounded-lg border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs font-normal focus-visible:ring-1"
              />
            </div>
            <div className="flex items-center gap-1.5">
              <label htmlFor="vane-embed-amount" className="font-mono text-xs text-[var(--muted)]">
                Amount
              </label>
              <Input
                id="vane-embed-amount"
                type="text"
                value={embedAmountInput}
                onChange={(e) => setEmbedAmountInput(e.target.value)}
                className="h-8 w-20 rounded-lg border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs font-normal focus-visible:ring-1"
              />
            </div>
            <div className="flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 font-mono text-xs">
              <button
                type="button"
                onClick={() => setEmbedTheme("dark")}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  embedTheme === "dark"
                    ? "bg-[var(--accent)] text-[#0C0A08] font-semibold"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Dark
              </button>
              <button
                type="button"
                onClick={() => setEmbedTheme("light")}
                className={`rounded-md px-2.5 py-1 transition-colors ${
                  embedTheme === "light"
                    ? "bg-[var(--accent)] text-[#0C0A08] font-semibold"
                    : "text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Light
              </button>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5 font-mono text-xs">
              <button
                type="button"
                onClick={() => setIntegrationTab("iframe")}
                className={`rounded-lg border px-3 py-1.5 transition-colors ${
                  integrationTab === "iframe"
                    ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Iframe Widget
              </button>
              <button
                type="button"
                onClick={() => setIntegrationTab("sdk")}
                className={`rounded-lg border px-3 py-1.5 transition-colors ${
                  integrationTab === "sdk"
                    ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                Headless SDK / MCP
              </button>
              <button
                type="button"
                onClick={() => setIntegrationTab("muxed")}
                className={`rounded-lg border px-3 py-1.5 transition-colors ${
                  integrationTab === "muxed"
                    ? "border-[var(--accent)] bg-[var(--surface-subtle)] text-[var(--fg)] font-semibold"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                CAP-84 W-Address
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                const txt =
                  integrationTab === "iframe"
                    ? iframeSnippet
                    : integrationTab === "sdk"
                      ? headlessSnippet
                      : muxedPartnerAddress;
                onCopy(txt);
              }}
              className="font-mono text-xs text-[var(--accent)] hover:underline"
            >
              {copiedId ===
              (integrationTab === "iframe"
                ? iframeSnippet
                : integrationTab === "sdk"
                  ? headlessSnippet
                  : muxedPartnerAddress)
                ? "Copied"
                : "Copy"}
            </button>
          </div>

          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3.5 font-mono text-xs text-[#E5E2DC]"
          >
            {integrationTab === "iframe"
              ? iframeSnippet
              : integrationTab === "sdk"
                ? headlessSnippet
                : muxedSnippet}
          </pre>

          {integrationTab === "muxed" && muxedPartnerAddress && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface-subtle)] p-3 font-mono text-xs break-all text-[var(--fg)]">
              {muxedPartnerAddress}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)]">
          <CardTitle className="text-base">Live Embedded Widget</CardTitle>
          <a
            href={embedPath}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-mono text-xs text-[var(--accent)] hover:underline"
          >
            Open standalone
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </CardHeader>
        <CardContent className="flex justify-center p-4 sm:p-6">
          <iframe
            key={embedPath}
            src={embedPath}
            title="Vane USDC Vault Live Embed"
            className="h-[580px] w-full max-w-[440px] rounded-2xl border border-[var(--border)] bg-[var(--bg)]"
          />
        </CardContent>
      </Card>
    </>
  );
}
