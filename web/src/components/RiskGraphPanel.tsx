import { useEffect, useState } from "react";
import { INDEXER_URL } from "../lib/config";
import { type VenueRiskInput } from "../lib/risk";
import { fetchProtocol30Status, type LiveVaultState, type Protocol30Status } from "../lib/stellar";
import { VenueSelector } from "./risk/VenueSelector";
import { DependencyStack } from "./risk/DependencyStack";
import { X402Inspector } from "./risk/X402Inspector";
import { Protocol30Proof } from "./risk/Protocol30Proof";
import { SafetyAlertsCard } from "./risk/SafetyAlertsCard";

interface RiskGraphPanelProps {
  venues: VenueRiskInput[];
  vault: LiveVaultState | null;
  latestTxHash?: string;
  walletAddr?: string;
  onConnect?: () => void;
}

export function RiskGraphPanel({
  venues,
  vault,
  latestTxHash = "",
  walletAddr = "",
  onConnect,
}: RiskGraphPanelProps) {
  // By venue id: a vault can hold two venues of the same protocol.
  const [selectedId, setSelectedId] = useState<string>(venues[0]?.id ?? "");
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
      usdcInPeg: boolean | null;
      eurcInRange: boolean | null;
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
      !venues.some((v) => v.id === selectedId)
    ) {
      setSelectedId(venues[0].id);
    }
  }, [venues, selectedId]);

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
      <VenueSelector
        venues={venues}
        selectedId={selectedId}
        setSelectedId={setSelectedId}
      />

      {/* Selected Protocol 5-Layer Dependency Stack + Closed-Loop Proof */}
      <DependencyStack
        selectedId={selectedId}
        venues={venues}
      />

      {/* Open Yield Infrastructure & Live x402 API Inspector */}
      <X402Inspector
        vault={vault}
        apiLoading={apiLoading}
        apiStatus={apiStatus}
        activeEndpoint={activeEndpoint}
        callApi={callApi}
        txProofInput={txProofInput}
        setTxProofInput={setTxProofInput}
        walletAddr={walletAddr}
        onConnect={onConnect}
        setApiLoading={setApiLoading}
        setApiStatus={setApiStatus}
        setApiBody={setApiBody}
        apiBody={apiBody}
      />

      {/* Protocol 30 ("Bell") Native Capabilities Live On-Chain Proof */}
      <Protocol30Proof
        p30Status={p30Status}
      />

      {/* Live Safety Alerts & Mainnet Readiness */}
      <SafetyAlertsCard
        alertReport={alertReport}
      />
    </div>
  );
}
