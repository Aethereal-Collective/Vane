import { useState } from "react";
import { Skeleton } from "skullet/react";
import type { NetworkMode } from "../../lib/config";
import { shortAddr } from "../../lib/risk";
import {
  executeAcceptOwner,
  executeAcceptUpgrade,
  executeProposeOwner,
  executeRevokePendingUpgrade,
  executeSubmitUpgrade,
  executeSweepExcessTokens,
  executeSweepOtherToken,
  type VaultRoles,
} from "../../lib/stellar";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

interface OwnerCardProps {
  busy: boolean;
  isOwner: boolean;
  network: NetworkMode;
  runAction: (label: string, fn: () => Promise<string>) => Promise<void>;
  walletAddr: string;
  isGuardian: boolean;
  roles: VaultRoles | null;
}

export function OwnerCard({
  busy,
  isOwner,
  network,
  runAction,
  walletAddr,
  isGuardian,
  roles,
}: OwnerCardProps) {
  // Owner form state
  const [newOwnerInput, setNewOwnerInput] = useState("");
  const [sweepToInput, setSweepToInput] = useState("");
  const [otherTokenInput, setOtherTokenInput] = useState("");
  const [upgradeHashInput, setUpgradeHashInput] = useState("");

  return (
    <Card>
      <CardHeader className="border-b border-[var(--border)] pb-3">
        <CardTitle className="text-base">Owner Treasury &amp; Ownership</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="mb-1 block text-xs text-[var(--muted)]">
              2-Step New Owner (G...)
            </label>
            <Input
              aria-label="2-Step New Owner (G...)"
              placeholder="G..."
              value={newOwnerInput}
              onChange={(e) => setNewOwnerInput(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !isOwner || !newOwnerInput.trim() || network === "mainnet"}
            onClick={() =>
              void runAction("Propose Owner", () =>
                executeProposeOwner(walletAddr, newOwnerInput.trim()),
              )
            }
          >
            Propose
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !walletAddr || network === "mainnet"}
            onClick={() => void runAction("Accept Owner", () => executeAcceptOwner(walletAddr))}
          >
            Accept
          </Button>
        </div>

        <div className="space-y-2 border-t border-[var(--border)] pt-3">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--muted)]">
                Sweep Recipient (Donations / Rewards)
              </label>
              <Input
                aria-label="Sweep Recipient (Donations / Rewards)"
                placeholder="G... Treasury"
                value={sweepToInput}
                onChange={(e) => setSweepToInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isOwner || !sweepToInput.trim() || network === "mainnet"}
              onClick={() =>
                void runAction("Sweep Excess Assets", () =>
                  executeSweepExcessTokens(walletAddr, sweepToInput.trim()),
                )
              }
            >
              Sweep Excess
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--muted)]">
                Non-Underlying Reward Token (C...)
              </label>
              <Input
                aria-label="Non-Underlying Reward Token (C...)"
                placeholder="C..."
                value={otherTokenInput}
                onChange={(e) => setOtherTokenInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={
                busy ||
                !isOwner ||
                !otherTokenInput.trim() ||
                !sweepToInput.trim() ||
                network === "mainnet"
              }
              onClick={() =>
                void runAction("Sweep Reward Token", () =>
                  executeSweepOtherToken(walletAddr, otherTokenInput.trim(), sweepToInput.trim()),
                )
              }
            >
              Sweep Token
            </Button>
          </div>
        </div>
        <div className="space-y-2 border-t border-[var(--border)] pt-3">
          <label className="block text-xs text-[var(--muted)]">
            Timelocked WASM Upgrade (64-hex SHA-256, 24h Exit Window)
          </label>
          <Input
            aria-label="Timelocked WASM Upgrade (64-hex SHA-256, 24h Exit Window)"
            placeholder="64-hex WASM hash..."
            value={upgradeHashInput}
            onChange={(e) => setUpgradeHashInput(e.target.value)}
            className="h-9 font-mono text-xs"
          />
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isOwner || !upgradeHashInput.trim() || network === "mainnet"}
              onClick={() =>
                void runAction("Submit WASM Upgrade", () =>
                  executeSubmitUpgrade(walletAddr, upgradeHashInput.trim()),
                )
              }
            >
              Submit Upgrade
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isOwner || network === "mainnet"}
              onClick={() =>
                void runAction("Accept WASM Upgrade", () => executeAcceptUpgrade(walletAddr))
              }
            >
              Accept Upgrade
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isGuardian || network === "mainnet"}
              onClick={() =>
                void runAction("Revoke Pending Upgrade", () =>
                  executeRevokePendingUpgrade(walletAddr),
                )
              }
            >
              Guardian Revoke
            </Button>
          </div>
        </div>

        <div className="text-xs text-[var(--muted)]">
          Owner:{" "}
          <Skeleton loading={!roles}>
            <span className="font-mono">
              {roles ? shortAddr(roles.owner) : "GDKGQ6...HEGFXBCL"}
            </span>
          </Skeleton>
        </div>
      </CardContent>
    </Card>
  );
}
