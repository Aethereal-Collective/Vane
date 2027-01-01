import { Skeleton } from "skullet/react";
import type { NetworkMode } from "../../lib/config";
import { formatVaultAmount, shortAddr, type VenueRiskInput } from "../../lib/risk";
import {
  executeForceDeallocate,
  executeForceMarkImpaired,
  executeMarkImpairedAndUnwind,
  executeRemoveAdapter,
} from "../../lib/stellar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";

interface IsolationMatrixProps {
  venues: VenueRiskInput[];
  assetSymbol: string;
  busy: boolean;
  walletAddr: string;
  network: NetworkMode;
  runAction: (label: string, fn: () => Promise<string>) => Promise<void>;
  isGuardian: boolean;
  isCurator: boolean;
}

export function IsolationMatrix({
  venues,
  assetSymbol,
  busy,
  walletAddr,
  network,
  runAction,
  isGuardian,
  isCurator,
}: IsolationMatrixProps) {
  return (
    <Card>
      <CardHeader className="border-b border-[var(--border)] pb-3">
        <CardTitle className="text-base">Adapter Isolation Matrix</CardTitle>
      </CardHeader>
      <CardContent className="p-0">
        <div className="divide-y divide-[var(--border)]">
          {venues.length === 0 ? (
            <Skeleton loading={true}>
              <div className="space-y-3 p-5">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-xs">
                    <span className="font-medium">Soroswap Liquidity Pool</span>
                    <span className="font-mono">Tier 1 · Cap 40%</span>
                  </div>
                ))}
              </div>
            </Skeleton>
          ) : (
            venues.map((v) => (
              <div
                key={v.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-[var(--fg)]">{v.name}</span>
                    <Badge variant={v.status === "Active" ? "positive" : "warning"}>
                      {v.status}
                    </Badge>
                  </div>
                  <div className="font-mono text-[11px] text-[var(--muted)]">
                    {shortAddr(v.id)} · Allocated{" "}
                    {formatVaultAmount(v.realAssets, {
                      unitPrefix: "",
                      assetSymbol,
                      preserveNative: true,
                    })}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {v.realAssets > 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !walletAddr || network === "mainnet"}
                      onClick={() =>
                        void runAction(`Force Deallocate ${v.name}`, () =>
                          executeForceDeallocate(walletAddr, v.id, BigInt(v.realAssets)),
                        )
                      }
                    >
                      Force Deallocate
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      busy || !isGuardian || v.status === "Impaired" || network === "mainnet"
                    }
                    onClick={() =>
                      void runAction(`Impair & Unwind ${v.name}`, () =>
                        executeMarkImpairedAndUnwind(walletAddr, v.id),
                      )
                    }
                  >
                    Impair &amp; Unwind
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={
                      busy || !isGuardian || v.status === "Impaired" || network === "mainnet"
                    }
                    onClick={() =>
                      void runAction(`Force Impair ${v.name}`, () =>
                        executeForceMarkImpaired(walletAddr, v.id),
                      )
                    }
                  >
                    Force Impair
                  </Button>
                  {v.status === "Removed" && v.realAssets === 0 && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busy || !isCurator || network === "mainnet"}
                      onClick={() =>
                        void runAction(`Remove ${v.name}`, () =>
                          executeRemoveAdapter(walletAddr, v.id),
                        )
                      }
                    >
                      Remove Slot
                    </Button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  );
}
