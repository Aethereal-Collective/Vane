import { Pause, Play, RefreshCw, Zap } from "lucide-react";
import { Skeleton } from "skullet/react";
import type { NetworkMode, VaultId } from "../../lib/config";
import { shortAddr, type VenueRiskInput } from "../../lib/risk";
import {
  executeCheckPriceAnchor,
  executeEmergencyPause,
  executeHarvest,
  executeResetPriceAnchor,
  executeRouteTo,
  type LiveVaultState,
  type VaultRoles,
} from "../../lib/stellar";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface OperatorControlsProps {
  vault: LiveVaultState | null;
  busy: boolean;
  isGuardian: boolean;
  network: NetworkMode;
  runAction: (label: string, fn: () => Promise<string>) => Promise<void>;
  walletAddr: string;
  roles: VaultRoles | null;
  vaultId: VaultId;
  isAllocator: boolean;
  selectedAdapter: string;
  venues: VenueRiskInput[];
}

export function OperatorControls({
  vault,
  busy,
  isGuardian,
  network,
  runAction,
  walletAddr,
  roles,
  vaultId,
  isAllocator,
  selectedAdapter,
  venues,
}: OperatorControlsProps) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">Guardian Emergency Controls</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant={vault?.paused ? "default" : "outline"}
              size="sm"
              disabled={busy || !isGuardian || network === "mainnet"}
              onClick={() =>
                void runAction(vault?.paused ? "Unpause Vault" : "Emergency Pause", () =>
                  executeEmergencyPause(walletAddr, !vault?.paused),
                )
              }
            >
              {vault?.paused ? (
                <>
                  <Play className="mr-1.5 h-3.5 w-3.5" /> Unpause Vault
                </>
              ) : (
                <>
                  <Pause className="mr-1.5 h-3.5 w-3.5" /> Emergency Pause
                </>
              )}
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !isGuardian || !vault?.paused || network === "mainnet"}
              onClick={() =>
                void runAction("Reset Price Anchor", () => executeResetPriceAnchor(walletAddr))
              }
            >
              Reset Price Anchor
            </Button>
          </div>
          <div className="text-xs text-[var(--muted)]">
            Guardian:{" "}
            <Skeleton loading={!roles}>
              <span className="font-mono">
                {roles ? shortAddr(roles.guardian) : "GBVIE7...OY2H3U6"}
              </span>
            </Skeleton>
            . Reset Price Anchor is enabled only while the vault is paused.
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-3">
          <CardTitle className="text-base">Allocator Operations</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !walletAddr || network === "mainnet"}
              onClick={() =>
                void runAction("Harvest Yield", () => executeHarvest(walletAddr, vaultId))
              }
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Harvest &amp; Accrue
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || !walletAddr || network === "mainnet"}
              onClick={() =>
                void runAction("Check Price Anchor", () => executeCheckPriceAnchor(walletAddr))
              }
            >
              Check Price Anchor
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={
                busy || !isAllocator || !selectedAdapter || vault?.paused || network === "mainnet"
              }
              onClick={() =>
                void runAction("Route Idle Capital", () =>
                  executeRouteTo(walletAddr, selectedAdapter),
                )
              }
            >
              <Zap className="mr-1.5 h-3.5 w-3.5" /> Route idle to{" "}
              {venues.find((v) => v.id === selectedAdapter)?.name ?? "venue"}
            </Button>
          </div>
          <div className="text-xs text-[var(--muted)]">
            Allocator:{" "}
            <Skeleton loading={!roles}>
              <span className="font-mono">
                {roles ? shortAddr(roles.allocator) : "GAUQYE...CMCWOK"}
              </span>
            </Skeleton>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
