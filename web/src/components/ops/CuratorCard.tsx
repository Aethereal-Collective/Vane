import { type Dispatch, type SetStateAction, useState } from "react";
import { Skeleton } from "skullet/react";
import type { NetworkMode } from "../../lib/config";
import { shortAddr, type VenueRiskInput } from "../../lib/risk";
import {
  executeAcceptCapIncrease,
  executeRevokePendingCap,
  executeSetAdapterCaps,
  executeSetAdapterGroup,
  executeSetDepositLimit,
  executeSetGroupCap,
  executeSetIdleBufferBps,
  executeSetProfitUnlockPeriod,
  executeSetWithdrawQueue,
  executeSubmitCapIncrease,
  type VaultRoles,
} from "../../lib/stellar";
import { parsePlainNumber } from "../../lib/utils";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../ui/select";

interface CuratorCardProps {
  roles: VaultRoles | null;
  selectedAdapter: string;
  setSelectedAdapter: Dispatch<SetStateAction<string>>;
  venues: VenueRiskInput[];
  capBpsInput: string;
  setCapBpsInput: Dispatch<SetStateAction<string>>;
  absCapUsdInput: string;
  setAbsCapUsdInput: Dispatch<SetStateAction<string>>;
  busy: boolean;
  isCurator: boolean;
  network: NetworkMode;
  runAction: (label: string, fn: () => Promise<string>) => Promise<void>;
  walletAddr: string;
  isGuardian: boolean;
  setErrMsg: Dispatch<SetStateAction<string>>;
}

export function CuratorCard({
  roles,
  selectedAdapter,
  setSelectedAdapter,
  venues,
  capBpsInput,
  setCapBpsInput,
  absCapUsdInput,
  setAbsCapUsdInput,
  busy,
  isCurator,
  network,
  runAction,
  walletAddr,
  isGuardian,
  setErrMsg,
}: CuratorCardProps) {
  const [unlockSecondsInput, setUnlockSecondsInput] = useState("21600");
  const [idleBufferBpsInput, setIdleBufferBpsInput] = useState("1000");
  const [depositLimitUsdInput, setDepositLimitUsdInput] = useState("5000000");
  const [groupNameInput, setGroupNameInput] = useState("lending");
  const [groupCapBpsInput, setGroupCapBpsInput] = useState("5500");
  /** Runs `fn` with the typed numbers, or says which text is not a number. */
  function withNumbers(raw: string[], fn: (nums: number[]) => void) {
    const nums = raw.map(parsePlainNumber);
    const bad = nums.indexOf(null);
    if (bad >= 0) {
      setErrMsg(`"${raw[bad]}" is not a number. Use digits only, without commas.`);
      return;
    }
    fn(nums as number[]);
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <CardTitle className="text-base">Curator Risk Governance</CardTitle>
        <span className="font-mono text-[11px] text-[var(--muted)]">
          Curator:{" "}
          <Skeleton loading={!roles}>
            <span>{roles ? shortAddr(roles.curator) : "GA7ZQP...NUODWI2"}</span>
          </Skeleton>
        </span>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="sm:col-span-3">
            <label className="mb-1 block text-xs text-[var(--muted)]">Target Adapter</label>
            <Select value={selectedAdapter} onValueChange={setSelectedAdapter}>
              <SelectTrigger
                aria-label="Target Adapter"
                className="h-9 w-full bg-[var(--surface)] font-mono text-xs"
              >
                <SelectValue placeholder="Select adapter" />
              </SelectTrigger>
              <SelectContent>
                {venues.map((v) => (
                  <SelectItem key={v.id} value={v.id}>
                    {v.name} ({shortAddr(v.id)})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--muted)]">Max Alloc (bps)</label>
            <Input
              aria-label="Max Alloc (bps)"
              value={capBpsInput}
              onChange={(e) => setCapBpsInput(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs text-[var(--muted)]">Abs Cap (asset units)</label>
            <Input
              aria-label="Abs Cap (asset units)"
              value={absCapUsdInput}
              onChange={(e) => setAbsCapUsdInput(e.target.value)}
              className="h-9 font-mono text-xs"
            />
          </div>
          <div className="flex items-end gap-1.5">
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isCurator || !selectedAdapter || network === "mainnet"}
              onClick={() =>
                withNumbers(
                  [capBpsInput, absCapUsdInput],
                  ([bps, abs]) =>
                    void runAction("Submit Cap Increase", () =>
                      executeSubmitCapIncrease(
                        walletAddr,
                        selectedAdapter,
                        bps,
                        BigInt(Math.round(abs * 10_000_000)),
                        0,
                      ),
                    ),
                )
              }
            >
              Submit Hike
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isCurator || !selectedAdapter || network === "mainnet"}
              onClick={() =>
                withNumbers(
                  [capBpsInput, absCapUsdInput],
                  ([bps, abs]) =>
                    void runAction("Set Adapter Caps", () =>
                      executeSetAdapterCaps(
                        walletAddr,
                        selectedAdapter,
                        bps,
                        BigInt(Math.round(abs * 10_000_000)),
                        0,
                      ),
                    ),
                )
              }
            >
              Instant Cut
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !walletAddr || !selectedAdapter || network === "mainnet"}
            onClick={() =>
              void runAction("Accept Cap Increase", () =>
                executeAcceptCapIncrease(walletAddr, selectedAdapter),
              )
            }
          >
            Accept Pending Cap
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !isGuardian || !selectedAdapter || network === "mainnet"}
            onClick={() =>
              void runAction("Revoke Pending Cap", () =>
                executeRevokePendingCap(walletAddr, selectedAdapter),
              )
            }
          >
            Guardian Revoke Cap
          </Button>
        </div>

        <div className="grid gap-3 border-t border-[var(--border)] pt-3 sm:grid-cols-2">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--muted)]">Profit Unlock (sec)</label>
              <Input
                aria-label="Profit Unlock (sec)"
                value={unlockSecondsInput}
                onChange={(e) => setUnlockSecondsInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isCurator || network === "mainnet"}
              onClick={() =>
                withNumbers(
                  [unlockSecondsInput],
                  ([secs]) =>
                    void runAction("Set Unlock Period", () =>
                      executeSetProfitUnlockPeriod(walletAddr, secs),
                    ),
                )
              }
            >
              Apply
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--muted)]">Idle Buffer (bps)</label>
              <Input
                aria-label="Idle Buffer (bps)"
                value={idleBufferBpsInput}
                onChange={(e) => setIdleBufferBpsInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isCurator || network === "mainnet"}
              onClick={() =>
                withNumbers(
                  [idleBufferBpsInput],
                  ([bps]) =>
                    void runAction("Set Idle Buffer", () =>
                      executeSetIdleBufferBps(walletAddr, bps),
                    ),
                )
              }
            >
              Apply
            </Button>
          </div>
        </div>

        <div className="space-y-3 border-t border-[var(--border)] pt-3">
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label className="mb-1 block text-xs text-[var(--muted)]">
                Global Deposit Limit (asset units, 0 = unlimited)
              </label>
              <Input
                aria-label="Global Deposit Limit (asset units, 0 = unlimited)"
                value={depositLimitUsdInput}
                onChange={(e) => setDepositLimitUsdInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !isCurator || network === "mainnet"}
              onClick={() =>
                withNumbers(
                  [depositLimitUsdInput],
                  ([limit]) =>
                    void runAction("Set Deposit Limit", () =>
                      executeSetDepositLimit(walletAddr, BigInt(Math.round(limit * 10_000_000))),
                    ),
                )
              }
            >
              Set Limit
            </Button>
          </div>

          <div className="grid gap-2 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-[var(--muted)]">Group Symbol</label>
              <Input
                aria-label="Group Symbol"
                value={groupNameInput}
                onChange={(e) => setGroupNameInput(e.target.value)}
                placeholder="lending"
                className="h-9 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-[var(--muted)]">Group Cap (bps)</label>
              <Input
                aria-label="Group Cap (bps)"
                value={groupCapBpsInput}
                onChange={(e) => setGroupCapBpsInput(e.target.value)}
                className="h-9 font-mono text-xs"
              />
            </div>
            <div className="flex items-end gap-1.5">
              <Button
                size="sm"
                variant="outline"
                disabled={busy || !isCurator || !groupNameInput.trim() || network === "mainnet"}
                onClick={() =>
                  withNumbers(
                    [groupCapBpsInput],
                    ([bps]) =>
                      void runAction("Set Group Cap", () =>
                        executeSetGroupCap(walletAddr, groupNameInput.trim(), bps),
                      ),
                  )
                }
              >
                Set Cap
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={
                  busy ||
                  !isCurator ||
                  !selectedAdapter ||
                  !groupNameInput.trim() ||
                  network === "mainnet"
                }
                onClick={() =>
                  void runAction("Bind Adapter Group", () =>
                    executeSetAdapterGroup(walletAddr, selectedAdapter, groupNameInput.trim()),
                  )
                }
              >
                Bind
              </Button>
            </div>
          </div>

          <Button
            size="sm"
            variant="outline"
            disabled={busy || !isCurator || venues.length === 0 || network === "mainnet"}
            onClick={() => {
              const ordered = [...venues]
                .sort((a, b) => a.riskTier - b.riskTier || a.utilizationBps - b.utilizationBps)
                .map((v) => v.id);
              void runAction("Set Withdraw Queue", () =>
                executeSetWithdrawQueue(walletAddr, ordered),
              );
            }}
          >
            Apply Liquidity-First Withdraw Queue
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
