import type { Dispatch, SetStateAction } from "react";
import { AllocationMethodology } from "../components/AllocationMethodology";
import { TimeMachineCalculator } from "../components/TimeMachineCalculator";
import type { ActionTab } from "../components/VaultActionPanel";
import type { VaultRegistryEntry } from "../lib/config";
import type { VenueRiskInput } from "../lib/risk";
import type { AppView, ParsedRoute } from "../lib/router";
import type { LiveVaultState } from "../lib/stellar";

interface SimulatorSectionProps {
  activeVault: VaultRegistryEntry;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  parsedSimAmount: number;
  simAmount: string;
  setSimAmount: Dispatch<SetStateAction<string>>;
  weightedApyBps: number;
  setAmountInput: Dispatch<SetStateAction<string>>;
  setTab: Dispatch<SetStateAction<ActionTab>>;
  navigateTo: (next: Partial<ParsedRoute> & { view: AppView }, replace?: boolean) => void;
}

export function SimulatorSection({
  activeVault,
  vault,
  venues,
  parsedSimAmount,
  simAmount,
  setSimAmount,
  weightedApyBps,
  setAmountInput,
  setTab,
  navigateTo,
}: SimulatorSectionProps) {
  return (
    <section id="routing" className="mx-auto max-w-[1200px] scroll-mt-24 px-4 pt-16 sm:px-6">
      <h2 className="text-2xl font-medium leading-tight text-[var(--fg)] sm:text-3xl">
        Where your {activeVault.assetSymbol} earns
      </h2>

      <div className="mt-6">
        <AllocationMethodology
          activeVault={activeVault}
          vault={vault}
          venues={venues}
          simAmount={parsedSimAmount}
          simAmountStr={simAmount}
          onSimAmountChange={setSimAmount}
        />
      </div>

      <div className="mt-6">
        <TimeMachineCalculator
          activeVault={activeVault}
          blendedApyBps={weightedApyBps}
          venues={venues}
          onDepositAmount={(amt) => {
            setAmountInput(amt);
            setTab("deposit");
            navigateTo({ view: "vaults", vaultTab: "overview" });
          }}
        />
      </div>
    </section>
  );
}
