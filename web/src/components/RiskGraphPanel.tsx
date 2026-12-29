import { useEffect, useState } from "react";
import { Bell, Lock, ShieldCheck, Terminal } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { StatusIcon } from "@/components/motion/status-icon";
import { TextMorph } from "@/components/motion/text-morph";
import { SPRING_SWAP } from "@/lib/ease";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { INDEXER_URL } from "../lib/config";
import { getPoolTvlUsd, shortVenueName, type VenueRiskInput } from "../lib/risk";
import { getRiskProfile, type LetterGrade } from "../lib/riskGraph";
import {
  executeX402Payment,
  fetchProtocol30Status,
  type LiveVaultState,
  type Protocol30Status,
} from "../lib/stellar";
import { ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

interface RiskGraphPanelProps {
  venues: VenueRiskInput[];
  vault: LiveVaultState | null;
  latestTxHash?: string;
  walletAddr?: string;
  onConnect?: () => void;
}

function gradeBadgeVariant(grade: LetterGrade): "positive" | "warning" | "danger" {
  if (grade.startsWith("A")) return "positive";
  if (grade.startsWith("B")) return "warning";
  return "danger";
}

export function RiskGraphPanel({
  venues,
  vault,
  latestTxHash = "",
  walletAddr = "",
  onConnect,
}: RiskGraphPanelProps) {
  const [selectedTag, setSelectedTag] = useState<string>(
    venues[0]?.protocolTag || "blend"
  );
  const [activeEndpoint, setActiveEndpoint] = useState<"exposure" | "challenge" | "paid">(
    "exposure"
  );
  const [txProofInput, setTxProofInput] = useState<string>(latestTxHash);
  const [apiStatus, setApiStatus] = useState<number | null>(null);
  const [apiBody, setApiBody] = useState<string>("");
  const [apiLoading, setApiLoading] = useState<boolean>(false);
  const [p30Status, setP30Status] = useState<Protocol30Status | null>(null);
  const [alertReport, setAlertReport] = useState<{
    latestLedger: number;
    lastRebalanceTs: number;
    pendingTimelocks: Array<{ label: string }>;
    roleSeparation: { distinctRoleCount: number };
    mainnetReadiness: {
      roleMultisigSeparated: boolean;
      externalAuditCompleted: boolean;
    };
    alerts: Array<{ severity: "critical" | "warning" | "info"; title: string; detail: string }>;
    pegGuard?: {
      priceUsd: number;
      twapUsd: number;
      updatedAt: number;
      ageSecs: number;
      healthy: boolean;
      reason?: string;
    } | null;
    oracleFeeds?: {
      contractId: string;
      usdcUsd: number | null;
      xlmUsd: number | null;
      eurcUsd: number | null;
      updatedAt: number;
      ageSecs: number;
      usdcInPeg: boolean;
      eurcInRange: boolean;
    } | null;
    issuerFlags?: Array<{
      assetSymbol: "USDC" | "XLM" | "EURC";
      issuer: string | null;
      isNative: boolean;
      authRequired: boolean;
      authRevocable: boolean;
      authImmutable: boolean;
      authClawbackEnabled: boolean;
      clawbackSafe: boolean;
    }>;
    ttlHealth?: {
      minRemainingLedgers: number;
      minRemainingDays: number;
      checkedContracts: number;
      healthy: boolean;
    } | null;
  } | null>(null);

  useEffect(() => {
    if (latestTxHash && !txProofInput) {
      setTxProofInput(latestTxHash);
    }
  }, [latestTxHash, txProofInput]);

  useEffect(() => {
    if (
      venues.length > 0 &&
      !venues.some((v) => v.protocolTag.toLowerCase() === selectedTag.toLowerCase())
    ) {
      setSelectedTag(venues[0].protocolTag);
    }
  }, [venues, selectedTag]);

  useEffect(() => {
    void fetchProtocol30Status("testnet").then(setP30Status);
    void fetch("/api/v1/alerts/check")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.alerts)) {
          setAlertReport(data);
        }
      })
      .catch(() => {
        // optional alert card fallback
      });
  }, []);

  const selectedVenue = venues.find(
    (v) => v.protocolTag.toLowerCase() === selectedTag.toLowerCase()
  );
  const profile = getRiskProfile(
    selectedTag,
    selectedVenue
      ? {
          protocolTag: selectedVenue.protocolTag,
          name: selectedVenue.name,
          riskTier: selectedVenue.riskTier,
          utilizationBps: selectedVenue.utilizationBps,
          maxUtilBps: selectedVenue.maxUtilBps,
          backstopBps: selectedVenue.backstopBps,
          maxAllocationBps: selectedVenue.maxAllocationBps,
          status: selectedVenue.status,
          poolTvlUsd: getPoolTvlUsd(selectedVenue.protocolTag),
        }
      : undefined
  );

  async function callApi(
    endpoint: "exposure" | "challenge" | "paid",
    path: string,
    txProof?: string
  ) {
    setActiveEndpoint(endpoint);
    setApiLoading(true);
    try {
      const targetUrl = INDEXER_URL
        ? `${INDEXER_URL.replace(/\/+$/, "")}${path}`
        : path;
      const headers: Record<string, string> = {};
      if (txProof !== undefined) {
        headers["X-PAYMENT"] = txProof.trim();
      }
      const res = await fetch(targetUrl, { headers });
      const text = await res.text();
      setApiStatus(res.status);
      setApiBody(text);
    } catch (err) {
      setApiStatus(503);
      setApiBody(
        JSON.stringify(
          {
            error: "Live API request failed",
            detail: err instanceof Error ? err.message : String(err),
          },
          null,
          2
        )
      );
    } finally {
      setApiLoading(false);
    }
  }

  useEffect(() => {
    void callApi("exposure", "/api/v1/vault/exposure");
  }, []);

  return (
    <div className="space-y-6">
      {/* Live Protocol Grade Selector Grid */}
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
        {venues.length === 0
          ? [0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} loading={true}>
                <div className="flex h-[88px] items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5">
                  <div className="space-y-1.5">
                    <div className="text-xs font-semibold">Soroswap LP</div>
                    <div className="text-[11px] text-[var(--muted)]">Grade A · 92/100</div>
                  </div>
                  <span className="font-mono text-sm font-semibold">8.10%</span>
                </div>
              </Skeleton>
            ))
          : venues.map((v) => {
          const p = getRiskProfile(v.protocolTag, {
            protocolTag: v.protocolTag,
            name: v.name,
            riskTier: v.riskTier,
            utilizationBps: v.utilizationBps,
            maxUtilBps: v.maxUtilBps,
            backstopBps: v.backstopBps,
            maxAllocationBps: v.maxAllocationBps,
            status: v.status,
            poolTvlUsd: getPoolTvlUsd(v.protocolTag),
          });
          const active = p.protocolTag === profile.protocolTag;
          return (
            <motion.button
              key={v.id}
              type="button"
              whileHover={{ y: -1 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => setSelectedTag(v.protocolTag)}
              className={`relative flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors duration-150 ${
                active
                  ? "border-[var(--accent)] bg-[var(--surface)]"
                  : "border-[var(--border)] bg-[var(--bg-2)] hover:bg-[var(--surface)]"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="risk-selector-ring"
                  transition={SPRING_SWAP}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-[var(--accent)]/60"
                  aria-hidden="true"
                />
              )}
              <div className="flex items-center gap-2 min-w-0">
                <ProtocolLogo
                  src={getVenueLogoPath(v.name)}
                  alt={v.name}
                  size={20}
                />
                <span className="truncate text-xs font-semibold text-[var(--fg)]">
                  {shortVenueName(v.name)}
                </span>
              </div>
              <Badge variant={gradeBadgeVariant(p.grade)}>{p.grade}</Badge>
            </motion.button>
          );
        })}
      </div>

      {/* Selected Protocol 5-Layer Dependency Stack + Closed-Loop Proof */}
      <Card className="overflow-hidden">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div className="flex items-center gap-3">
            <ProtocolLogo
              src={getVenueLogoPath(profile.name)}
              alt={profile.name}
              size={28}
            />
            <div>
              <CardTitle className="text-lg">
                <TextMorph>{profile.name}</TextMorph>
              </CardTitle>
              <div className="mt-0.5 font-mono text-xs text-[var(--muted)]">
                Annualized severe-loss probability: {(profile.lossProbBps / 100).toFixed(2)}%
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Badge variant={gradeBadgeVariant(profile.grade)}>
              Grade {profile.grade}
            </Badge>
            <Badge variant="outline" className="font-mono text-xs">
              {(() => {
                const tagMap: Record<string, string> = {
                  blend: "Blend v2.1",
                  defindex: "DeFindex",
                  aquarius: "Aquarius",
                  soroswap: "Soroswap",
                  soroswap_b: "Soroswap",
                };
                return `Live ${tagMap[profile.protocolTag] ?? "Soroban"} CPI`;
              })()}
            </Badge>
          </div>
        </CardHeader>

        <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={profile.protocolTag}
          initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
          transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
        >
        <CardContent className="space-y-5 p-5">
          {/* 5-Layer Dependency Stack */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            {profile.stack.map((node, idx) => (
              <motion.div
                key={node.layer}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.035, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] text-[var(--muted)]">
                    {node.layer}
                  </span>
                  <Badge variant={gradeBadgeVariant(node.grade)}>
                    {node.grade}
                  </Badge>
                </div>
                <div className="mt-2 text-xs font-semibold text-[var(--fg)]">
                  {node.entity}
                </div>
                <div className="mt-1 text-[11px] leading-snug text-[var(--fg-body)]">
                  {node.detail}
                </div>
              </motion.div>
            ))}
          </div>

          {/* Contagion Dependencies & Closed-Loop Adapter Guarantees */}
          <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-4 md:grid-cols-2">
            <div>
              <div className="text-xs font-medium text-[var(--muted)]">
                Contagion Dependencies
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {profile.dependsOn.map((dep) => (
                  <Badge key={dep} variant="outline" className="font-mono text-xs">
                    {dep}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-medium text-[var(--muted)]">
                Closed-Loop Adapter Guarantees
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="flex items-center gap-1.5 text-[var(--fg)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" />
                  Receiver: Vault Only
                </div>
                <div className="flex items-center gap-1.5 text-[var(--fg)]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[var(--positive)]" />
                  Approval Reset: 0
                </div>
                <div className="flex items-center gap-1.5 text-[var(--fg)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--positive)]" />
                  Arbitrary Calls: Blocked
                </div>
                <div className="flex items-center gap-1.5 text-[var(--fg)]">
                  <Lock className="h-3.5 w-3.5 text-[var(--positive)]" />
                  Rolling Anchor: +-5%
                </div>
              </div>
            </div>
          </div>
        </CardContent>
        </motion.div>
        </AnimatePresence>
      </Card>

      {/* Open Yield Infrastructure & Live x402 API Inspector */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Card className="lg:col-span-5">
          <CardContent className="divide-y divide-[var(--border)] p-0">
            <div className="p-4">
              <div className="font-mono text-xs text-[var(--accent)]">Soroban Router</div>
              <div className="mt-1 text-sm font-semibold text-[var(--fg)]">
                On-Chain Accounting
              </div>
              <p className="mt-1 text-xs text-[var(--fg-body)]">
                {vault ? `${vault.adapterCount} live CPI adapters` : "Live CPI adapters"} with hard caps, rolling price anchor, and async redemption queue.
              </p>
            </div>

            <div className="p-4">
              <div className="font-mono text-xs text-[var(--accent)]">Vault Exposure API</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                GET /api/v1/vault/exposure
              </div>
              <p className="mt-1 text-xs text-[var(--fg-body)]">
                Free public JSON endpoint returning live collateral weights, caps, and pool depths.
              </p>
            </div>

            <div className="p-4">
              <div className="font-mono text-xs text-[var(--accent)]">Agent Risk Graph (x402)</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                GET /api/v1/agent/risk-graph
              </div>
              <p className="mt-1 text-xs text-[var(--fg-body)]">
                HTTP 402 USDC challenge endpoint returning full A-F dependency stacks for AI agents.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Live API Tester */}
        <Card className="lg:col-span-7">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-[var(--accent)]" />
              <CardTitle className="text-sm">Live Risk Graph API Inspector</CardTitle>
            </div>
            {(apiLoading || apiStatus !== null) && (
              <div className="flex items-center gap-2">
                <StatusIcon
                  size={16}
                  decorative
                  status={
                    apiLoading
                      ? "syncing"
                      : apiStatus === 200
                        ? "success"
                        : apiStatus === 402
                          ? "warning"
                          : "error"
                  }
                />
                {apiStatus !== null && (
                  <Badge variant={apiStatus === 200 ? "positive" : apiStatus === 402 ? "warning" : "danger"}>
                    HTTP {apiStatus}
                  </Badge>
                )}
              </div>
            )}
          </CardHeader>
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant={activeEndpoint === "exposure" ? "accent" : "outline"}
                disabled={apiLoading}
                onClick={() => void callApi("exposure", "/api/v1/vault/exposure")}
                className="font-mono text-xs"
              >
                Free Exposure (Live RPC)
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeEndpoint === "challenge" ? "accent" : "outline"}
                disabled={apiLoading}
                onClick={() => void callApi("challenge", "/api/v1/agent/risk-graph")}
                className="font-mono text-xs"
              >
                x402 Challenge (402)
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="text"
                value={txProofInput}
                onChange={(e) => setTxProofInput(e.target.value)}
                placeholder="Paste 64-hex TX hash for X-PAYMENT"
                className="h-9 min-w-[260px] flex-1 rounded-lg border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs font-normal focus-visible:ring-1"
              />
              <Button
                type="button"
                size="sm"
                variant={activeEndpoint === "paid" ? "default" : "outline"}
                disabled={apiLoading || !txProofInput.trim()}
                onClick={() => void callApi("paid", "/api/v1/agent/risk-graph", txProofInput)}
                className="font-mono text-xs"
              >
                Verify TX (x402)
              </Button>
              <Button
                type="button"
                size="sm"
                variant="accent"
                disabled={apiLoading}
                onClick={async () => {
                  if (!walletAddr) {
                    onConnect?.();
                    return;
                  }
                  setApiLoading(true);
                  try {
                    const hash = await executeX402Payment(
                      walletAddr,
                      "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL"
                    );
                    setTxProofInput(hash);
                    await callApi("paid", "/api/v1/agent/risk-graph", hash);
                  } catch (err) {
                    setApiStatus(402);
                    setApiBody(
                      JSON.stringify(
                        {
                          error: "Wallet x402 payment failed",
                          detail: err instanceof Error ? err.message : String(err),
                        },
                        null,
                        2
                      )
                    );
                    setApiLoading(false);
                  }
                }}
                className="font-mono text-xs"
              >
                {walletAddr ? "Pay 0.01 XLM & Unlock" : "Connect Wallet (x402)"}
              </Button>
            </div>

            <Skeleton loading={apiLoading && !apiBody}>
              <AnimatePresence mode="wait" initial={false}>
                <motion.pre tabIndex={0}
                  key={`${activeEndpoint}-${apiStatus}-${apiBody.length}`}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                  className="max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]"
                >
                  {apiBody || '{\n  "vault": "Vane USDC Vault",\n  "blendedApyBps": 633,\n  "totalAssets": 25747100000\n}'}
                </motion.pre>
              </AnimatePresence>
            </Skeleton>
          </CardContent>
        </Card>
      </div>

      {/* Protocol 30 ("Bell") Native Capabilities Live On-Chain Proof */}
      <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-5 md:grid-cols-2">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--fg)]">
              CAP-84 Muxed Contract Sub-Accounts (W...)
            </span>
            <Badge variant="positive" className="font-mono text-xs">
              {p30Status ? `${p30Status.muxedVolumeUsd.toFixed(2)} XLM Routed` : "Live RPC"}
            </Badge>
          </div>
          <p className="font-mono text-xs text-[var(--muted)] break-all">
            {p30Status?.muxedAddress ||
              "WCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNCAAAAAAAAAAECKT2U"}
          </p>
          <a
            href="https://stellar.expert/explorer/testnet/tx/e3774dd506dc894039c41d09dba8ddcbc907b62b59dc71d37e005bbd8626aba4"
            target="_blank"
            rel="noreferrer"
            className="inline-block font-mono text-xs text-[var(--accent)] hover:underline"
          >
            Verify deposit_muxed TX on Stellar Expert
          </a>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-[var(--fg)]">
              CAP-87 Post-Quantum ML-DSA-65 Guardian
            </span>
            <Badge variant="positive" className="font-mono text-xs">
              {p30Status?.pqKeyConfigured
                ? `Active / Nonce #${p30Status.pqNonce}`
                : "FIPS-204 Ready"}
            </Badge>
          </div>
          <p className="text-xs text-[var(--fg-body)]">
            NIST FIPS-204 ML-DSA-65 emergency pause &amp; venue isolation verified natively via Soroban host crypto.
          </p>
          <div className="flex flex-wrap gap-4 font-mono text-xs">
            <a
              href="https://stellar.expert/explorer/testnet/tx/2a729c1e113ab3808442479d23b953cc117b0a635a0bd42b85b689d4c5a05aae"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline"
            >
              PQ Pause TX
            </a>
            <a
              href="https://stellar.expert/explorer/testnet/tx/dbe881d906be397beba2bf36ded03595a467a5b12dbf9cb2164b903516cc06b7"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline"
            >
              PQ Unpause TX
            </a>
            <a
              href="https://stellar.expert/explorer/testnet/tx/7e86aacf5a676b9b9e3dd2c8c37c93f70b95474f3a44e38c324076447cfa8f27"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline"
            >
              Timelocked Upgrade TX
            </a>
          </div>
        </div>
      </div>

      {/* Live Safety Alerts & Mainnet Readiness */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Bell className="h-4 w-4 text-[var(--accent)]" />
            <CardTitle className="text-base">Live safety alerts and status</CardTitle>
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs">
            {alertReport && (
              <span className="text-[var(--muted)]">
                Ledger #{alertReport.latestLedger.toLocaleString()}
              </span>
            )}
            <a
              href="https://discord.gg/aethereal"
              target="_blank"
              rel="noreferrer"
              className="text-[var(--accent)] underline"
            >
              Join Discord for live alerts
            </a>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          {alertReport ? (
            <>
              <div className="space-y-2">
                {alertReport.alerts.map((a, idx) => (
                  <div
                    key={`${a.title}-${idx}`}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-[var(--fg)]">{a.title}</div>
                      <div className="mt-0.5 text-[var(--fg-body)]">{a.detail}</div>
                    </div>
                    <Badge
                      variant={
                        a.severity === "critical"
                          ? "danger"
                          : a.severity === "warning"
                            ? "warning"
                            : "positive"
                      }
                      className="font-mono text-[10px]"
                    >
                      {a.severity === "critical"
                        ? "Action needed"
                        : a.severity === "warning"
                          ? "Watch"
                          : "Healthy"}
                    </Badge>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">Reflector SEP-40 Oracle</div>
                  <div
                    className={`mt-1 font-mono font-semibold ${
                      alertReport.pegGuard && !alertReport.pegGuard.healthy
                        ? "text-[var(--danger)]"
                        : "text-[var(--fg)]"
                    }`}
                  >
                    {alertReport.pegGuard
                      ? `$${alertReport.pegGuard.priceUsd.toFixed(4)} USDC (${
                          alertReport.pegGuard.healthy ? "Healthy" : "Depeg alert"
                        })`
                      : "Oracle checking"}
                  </div>
                  {alertReport.oracleFeeds && (alertReport.oracleFeeds.xlmUsd !== null || alertReport.oracleFeeds.eurcUsd !== null) && (
                    <div className="mt-1 font-mono text-[11px] text-[var(--muted)] tabular-nums">
                      {alertReport.oracleFeeds.xlmUsd !== null ? `XLM $${alertReport.oracleFeeds.xlmUsd.toFixed(4)}` : ""}
                      {alertReport.oracleFeeds.xlmUsd !== null && alertReport.oracleFeeds.eurcUsd !== null ? " · " : ""}
                      {alertReport.oracleFeeds.eurcUsd !== null ? `EURC $${alertReport.oracleFeeds.eurcUsd.toFixed(4)}` : ""}
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">Stellar Issuer Flags (Clawback)</div>
                  {alertReport.issuerFlags && alertReport.issuerFlags.length > 0 ? (() => {
                    const clawbackCount = alertReport.issuerFlags.filter((f) => f.authClawbackEnabled).length;
                    return (
                      <>
                        <div
                          className={`mt-1 font-mono font-semibold ${
                            clawbackCount > 0 ? "text-[var(--danger)]" : "text-[var(--positive)]"
                          }`}
                        >
                          {clawbackCount}/{alertReport.issuerFlags.length} Clawback Enabled ({clawbackCount === 0 ? "Safe" : "Risk"})
                        </div>
                        <div className="mt-1 font-mono text-[11px] text-[var(--muted)]">
                          {alertReport.issuerFlags
                            .map((f) => {
                              if (f.isNative) return `${f.assetSymbol} Native`;
                              if (f.authClawbackEnabled) return `${f.assetSymbol} Clawback`;
                              if (f.authRevocable) return `${f.assetSymbol} Revocable`;
                              return `${f.assetSymbol} Clear`;
                            })
                            .join(" · ")}
                        </div>
                      </>
                    );
                  })() : (
                    <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                      Checking Horizon
                    </div>
                  )}
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">Contract storage TTL</div>
                  <div
                    className={`mt-1 font-mono font-semibold ${
                      alertReport.ttlHealth && !alertReport.ttlHealth.healthy
                        ? "text-[var(--warning)]"
                        : "text-[var(--fg)]"
                    }`}
                  >
                    {alertReport.ttlHealth
                      ? `~${alertReport.ttlHealth.minRemainingDays} days (${
                          alertReport.ttlHealth.healthy ? "Healthy" : "Extend rent"
                        })`
                      : "Checking ledgers"}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">24-hour exit window</div>
                  <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                    {alertReport.pendingTimelocks.length > 0
                      ? `${alertReport.pendingTimelocks.length} active notice`
                      : "No pending limit hikes"}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">Multisig role separation</div>
                  <div className="mt-1 font-mono font-semibold text-[var(--fg)]">
                    {alertReport.mainnetReadiness.roleMultisigSeparated
                      ? "Separated on-chain"
                      : `${alertReport.roleSeparation.distinctRoleCount} of 4 keys distinct`}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-xs">
                  <div className="text-[var(--muted)]">External security audit</div>
                  <div className="mt-1 font-mono font-semibold text-[var(--warning)]">
                    {alertReport.mainnetReadiness.externalAuditCompleted
                      ? "Completed"
                      : "Scheduled"}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <Skeleton loading={true}>
              <div className="space-y-2.5">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
                  Guardian alert status check in progress across all active venues
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-xs">
                  Mainnet readiness checklist loading verification telemetry
                </div>
              </div>
            </Skeleton>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
