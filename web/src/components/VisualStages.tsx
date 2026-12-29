import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Activity, Lock, Play, ShieldAlert, ShieldCheck } from "lucide-react";
import { TextMorph } from "@/components/motion/text-morph";
import { Badge } from "./ui/badge";
import { Tabs, TabsList, TabsTrigger } from "./ui/tabs";
import {
  shortAddr,
} from "../lib/risk";
import {
  runLiveOnChainAttackLab,
  type LiveAttackProbeResult,
} from "../lib/stellar";
import { SecurityGateSvg } from "./SvgAnimations";

type SecurityScenario = "normal" | "overcap" | "impaired" | "shock";

const SCENARIO_DATA: Record<
  SecurityScenario,
  {
    verdict: string;
    variant: "positive" | "warning" | "danger";
    steps: { label: string; detail: string; state: "pass" | "block" | "unwind" }[];
  }
> = {
  normal: {
    verdict: "Settled",
    variant: "positive",
    steps: [
      { label: "1. Role Auth", detail: "Allocator signed", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "64% <= 90% max", state: "pass" },
      { label: "3. Virtual Offset", detail: "Share math intact", state: "pass" },
      { label: "4. HWM Accounting", detail: "Share price updated", state: "pass" },
    ],
  },
  overcap: {
    verdict: "Reverted: Cap Exceeded",
    variant: "danger",
    steps: [
      { label: "1. Role Auth", detail: "Allocator signed", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "Exceeds cap limit", state: "block" },
      { label: "3. Virtual Offset", detail: "Tx aborted", state: "block" },
      { label: "4. HWM Accounting", detail: "No state change", state: "block" },
    ],
  },
  shock: {
    verdict: "Auto-Paused: >5% Deviation",
    variant: "danger",
    steps: [
      { label: "1. Role Auth", detail: "Automated monitor", state: "pass" },
      { label: "2. Rolling Price Anchor", detail: "+20% spike > 5% cap", state: "block" },
      { label: "3. Circuit Breaker", detail: "Vault auto-paused", state: "block" },
      { label: "4. Share Mint/Burn", detail: "Blocked atomically", state: "block" },
    ],
  },
  impaired: {
    verdict: "Unwound to Buffer",
    variant: "warning",
    steps: [
      { label: "1. Role Auth", detail: "Guardian invoked", state: "pass" },
      { label: "2. Cap & Util Guard", detail: "Marked Impaired", state: "unwind" },
      { label: "3. Virtual Offset", detail: "Excluded from NAV", state: "unwind" },
      { label: "4. HWM Accounting", detail: "Liquidity returned", state: "pass" },
    ],
  },
};

export function InteractiveSecurityPipeline() {
  const [scenario, setScenario] = useState<SecurityScenario>("normal");
  const [attackResults, setAttackResults] = useState<LiveAttackProbeResult[] | null>(null);
  const [attackRunning, setAttackRunning] = useState(false);
  const current = SCENARIO_DATA[scenario];

  async function handleRunAttackLab() {
    setAttackRunning(true);
    try {
      const res = await runLiveOnChainAttackLab("testnet");
      setAttackResults(res);
    } finally {
      setAttackRunning(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={scenario} onValueChange={(v) => setScenario(v as SecurityScenario)}>
          <TabsList>
            <TabsTrigger value="normal">Normal Rebalance</TabsTrigger>
            <TabsTrigger value="overcap">Over-Cap</TabsTrigger>
            <TabsTrigger value="shock">Price Shock</TabsTrigger>
            <TabsTrigger value="impaired">Impaired Unwind</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={attackRunning}
            onClick={() => void handleRunAttackLab()}
            className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--accent-fg)] transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {attackRunning ? "Probing Live Contracts..." : "Run Live On-Chain Attack Lab"}
          </button>

          <Badge variant={current.variant}>
            <TextMorph>{current.verdict}</TextMorph>
          </Badge>
        </div>
      </div>

      {attackResults && (
        <div className="rounded-xl border border-[var(--band-line)] bg-[#141210] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-xs font-semibold text-[#EFEBE5]">
              Live On-Chain Attack Lab ({attackResults.filter((r) => r.passed).length}/{attackResults.length} Blocked On-Chain, No Wallet Required)
            </div>
            <span className="font-mono text-[11px] text-[#ABA398]">
              Direct Soroban RPC simulateTransaction
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
            {attackResults.map((probe) => (
              <div
                key={probe.id}
                className="rounded-lg border border-[var(--band-line)] bg-[#1D1B18] p-3 font-mono text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#EFEBE5]">{probe.title}</span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                      probe.passed
                        ? "bg-[var(--positive-soft)] text-[var(--positive)]"
                        : "bg-[var(--danger)]/20 text-[var(--danger)]"
                    }`}
                  >
                    {probe.passed ? "BLOCKED ON-CHAIN" : "UNEXPECTED"}
                  </span>
                </div>
                <div className="mt-1 text-[#ABA398]">
                  {probe.target} ({shortAddr(probe.contractId)}) · {probe.latencyMs}ms
                </div>
                <div className="mt-1 text-[var(--accent)]">{probe.expectedGuard}</div>
                <div className="mt-1 truncate text-[10px] text-[#8F8A83]" title={probe.rawOutcome}>
                  RPC: {probe.rawOutcome}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <SecurityGateSvg scenario={scenario} />

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={scenario}
          initial={{ opacity: 0, y: 6, filter: "blur(2px)" }}
          animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
          exit={{ opacity: 0, y: -4, filter: "blur(2px)" }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          {current.steps.map((step, idx) => {
            const Icon =
              step.state === "pass"
                ? ShieldCheck
                : step.state === "block"
                  ? ShieldAlert
                  : step.state === "unwind"
                    ? Activity
                    : Lock;
            const color =
              step.state === "pass"
                ? "var(--accent)"
                : step.state === "block"
                  ? "var(--danger)"
                  : "var(--warning)";

            return (
              <motion.div
                key={`${scenario}-${step.label}`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                className="rounded-xl border border-[var(--band-line)] bg-[#1D1B18] p-4 transition-[border-color,background-color] duration-150"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-semibold text-[#EFEBE5]">
                    {step.label}
                  </span>
                  <Icon className="h-4 w-4" style={{ color }} />
                </div>
                <div
                  className="mt-3 font-mono text-xs font-medium"
                  style={{ color }}
                >
                  {step.detail}
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
