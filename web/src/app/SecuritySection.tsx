import { AnimatePresence, motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import { AnimatedHwmChart } from "../components/AnimatedHwmChart";
import { ExitReportPanel } from "../components/ExitReportPanel";
import { Tabs, TabsList, TabsTrigger } from "../components/ui/tabs";
import { InteractiveSecurityPipeline } from "../components/VisualStages";
import type { VaultRegistryEntry } from "../lib/config";
import type { VenueRiskInput } from "../lib/risk";
import type { LiveVaultState } from "../lib/stellar";

interface SecuritySectionProps {
  securityView: "exit" | "firewall" | "hwm";
  setSecurityView: Dispatch<SetStateAction<"exit" | "firewall" | "hwm">>;
  activeVault: VaultRegistryEntry;
  venues: VenueRiskInput[];
  vault: LiveVaultState | null;
}

export function SecuritySection({
  securityView,
  setSecurityView,
  activeVault,
  venues,
  vault,
}: SecuritySectionProps) {
  return (
    <section
      id="security"
      className="on-dark mt-20 scroll-mt-24 border-y border-[var(--band-line)] bg-[var(--band)] py-14 text-[var(--fg)]"
    >
      <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
        <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <h2 className="text-balance text-3xl font-medium leading-[1.06] text-[#EFEBE5] sm:text-[40px]">
              We test the way out before your money goes in
            </h2>
          </div>

          <div className="lg:col-span-4 lg:flex lg:justify-end">
            <Tabs
              value={securityView}
              onValueChange={(v) => setSecurityView(v as "exit" | "firewall" | "hwm")}
            >
              <TabsList>
                <TabsTrigger value="exit">Exit test</TabsTrigger>
                <TabsTrigger value="firewall">Safety controls</TabsTrigger>
                <TabsTrigger value="hwm">Fee curve</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={securityView}
            initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
            animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            className="mt-8 rounded-[20px] border border-[var(--band-line)] bg-[#141311] p-5 sm:p-6"
          >
            {securityView === "firewall" ? (
              <InteractiveSecurityPipeline />
            ) : securityView === "exit" ? (
              <ExitReportPanel vaultId={activeVault.id} venues={venues} />
            ) : (
              <AnimatedHwmChart
                vault={vault}
                unitPrefix={activeVault.unitPrefix}
                assetSymbol={activeVault.assetSymbol}
                shareSymbol={activeVault.shareSymbol}
              />
            )}
          </motion.div>
        </AnimatePresence>

        <div className="mt-8 grid grid-cols-2 gap-6 lg:grid-cols-4">
          {(() => {
            const positiveCaps = venues.map((v) => v.maxAllocationBps / 100).filter((c) => c > 0);
            const capSummary =
              positiveCaps.length > 0
                ? Math.min(...positiveCaps) === Math.max(...positiveCaps)
                  ? `${Math.min(...positiveCaps).toFixed(0)}% on-chain limits`
                  : `${Math.min(...positiveCaps).toFixed(0)}% to ${Math.max(...positiveCaps).toFixed(0)}% on-chain limits`
                : "Per-venue on-chain limits";
            return [
              {
                title: "Strict pool limits",
                sub: capSummary,
              },
              {
                title: "Automatic safety pause",
                sub: "Pauses deposits on sudden +/-5% price jumps",
              },
              {
                title: "24-hour exit window",
                sub: "24h notice to raise limits, 0s to cut them",
              },
              {
                title: "Keep full control",
                sub: `Hold ${activeVault.shareSymbol} in your own wallet anytime`,
              },
            ];
          })().map((pt) => (
            <div key={pt.title} className="border-t border-[var(--band-line)] pt-4">
              <div className="text-sm font-medium text-[#EFEBE5]">{pt.title}</div>
              <div className="mt-1 font-mono text-xs text-[#ABA398]">{pt.sub}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
