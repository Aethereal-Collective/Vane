import { useEffect, useRef, useState } from "react";
import { ShieldAlert, ShieldCheck, RefreshCw, Pause, Play, Zap } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { Skeleton } from "skullet/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { StatusIcon } from "@/components/motion/status-icon";
import { VAULTS, type NetworkMode, type VaultId } from "../lib/config";
import { parsePlainNumber } from "../lib/utils";
import { formatVaultAmount, shortAddr, type VenueRiskInput } from "../lib/risk";
import {
  executeAcceptCapIncrease,
  executeAcceptOwner,
  executeAcceptUpgrade,
  executeCheckPriceAnchor,
  executeEmergencyPause,
  executeForceDeallocate,
  executeForceMarkImpaired,
  executeHarvest,
  executeMarkImpairedAndUnwind,
  executeProposeOwner,
  executeRemoveAdapter,
  executeResetPriceAnchor,
  executeRevokePendingCap,
  executeRevokePendingUpgrade,
  executeRouteTo,
  executeSetAdapterCaps,
  executeSetAdapterGroup,
  executeSetDepositLimit,
  executeSetGroupCap,
  executeSetIdleBufferBps,
  executeSetProfitUnlockPeriod,
  executeSetWithdrawQueue,
  executeSubmitCapIncrease,
  executeSubmitUpgrade,
  executeSweepExcessTokens,
  executeSweepOtherToken,
  fetchVaultRoles,
  readCachedVaultRoles,
  type LiveVaultState,
  type VaultRoles,
} from "../lib/stellar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./ui/select";

interface OpsConsoleProps {
  vaultId: VaultId;
  network: NetworkMode;
  vault: LiveVaultState | null;
  venues: VenueRiskInput[];
  walletAddr: string;
  onConnect: () => void;
  onRefresh: () => Promise<void>;
}

export function OpsConsole({
  vaultId,
  network,
  vault,
  venues,
  walletAddr,
  onConnect,
  onRefresh,
}: OpsConsoleProps) {
  const [roles, setRoles] = useState<VaultRoles | null>(() => readCachedVaultRoles());
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState("");
  const [errMsg, setErrMsg] = useState("");

  // Curator form state
  const [selectedAdapter, setSelectedAdapter] = useState<string>(venues[0]?.id ?? "");
  const [capBpsInput, setCapBpsInput] = useState("2500");
  const [absCapUsdInput, setAbsCapUsdInput] = useState("250000");
  const [unlockSecondsInput, setUnlockSecondsInput] = useState("21600");
  const [idleBufferBpsInput, setIdleBufferBpsInput] = useState("1000");
  const [depositLimitUsdInput, setDepositLimitUsdInput] = useState("5000000");
  const [groupNameInput, setGroupNameInput] = useState("lending");
  const [groupCapBpsInput, setGroupCapBpsInput] = useState("5500");

  // Owner form state
  const [newOwnerInput, setNewOwnerInput] = useState("");
  const [sweepToInput, setSweepToInput] = useState("");
  const [otherTokenInput, setOtherTokenInput] = useState("");
  const [upgradeHashInput, setUpgradeHashInput] = useState("");

  useEffect(() => {
    void fetchVaultRoles(vaultId).then((r) => setRoles(r));
  }, [network, walletAddr, vaultId]);

  useEffect(() => {
    if (!selectedAdapter && venues[0]?.id) {
      setSelectedAdapter(venues[0].id);
    }
  }, [venues, selectedAdapter]);

  // Loads the on-chain caps once per venue. A refresh must not overwrite what the curator is typing.
  const venuesLoaded = venues.length > 0;
  useEffect(() => {
    const match = venues.find((v) => v.id === selectedAdapter);
    if (!match) return;
    setCapBpsInput(String(match.maxAllocationBps));
    setAbsCapUsdInput(String(match.maxAbsoluteCap / 10_000_000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAdapter, venuesLoaded]);

  const assetSymbol = VAULTS[vaultId].assetSymbol;

  const isGuardian = Boolean(walletAddr && roles?.guardian === walletAddr);
  const isAllocator = Boolean(walletAddr && roles?.allocator === walletAddr);
  const isCurator = Boolean(walletAddr && roles?.curator === walletAddr);
  const isOwner = Boolean(walletAddr && roles?.owner === walletAddr);

  // `busy` reaches the buttons a render late, so a fast double click needs a synchronous lock.
  const busyRef = useRef(false);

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

  async function runAction(label: string, fn: () => Promise<string>) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setErrMsg("");
    setStatusMsg("");
    try {
      const hash = await fn();
      setStatusMsg(`${label} confirmed (${shortAddr(hash)})`);
      await onRefresh();
    } catch (e) {
      setErrMsg(e instanceof Error ? e.message : `${label} failed`);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="animate-panel-enter mx-auto max-w-[1200px] px-4 py-10 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-[var(--fg)]">
            Operator &amp; Guardian Console
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-body)]">
            Role-gated circuit breakers, Curator risk governance, and Owner treasury controls on Stellar.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {!walletAddr ? (
            <Button onClick={onConnect}>Connect Operator Wallet</Button>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              {isOwner && <Badge variant="positive">Owner</Badge>}
              {isCurator && <Badge variant="positive">Curator</Badge>}
              {isAllocator && <Badge variant="positive">Allocator</Badge>}
              {isGuardian && <Badge variant="warning">Guardian</Badge>}
              {!isOwner && !isCurator && !isAllocator && !isGuardian && (
                <Badge variant="outline">Read-Only ({shortAddr(walletAddr)})</Badge>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-[var(--muted)]">Vault Status</div>
            <div className="mt-1 flex items-center gap-2 font-mono text-base font-semibold">
              {vault?.paused ? (
                <>
                  <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                  <span className="text-[var(--danger)]">PAUSED</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="h-4 w-4 text-[var(--positive)]" />
                  <span className="text-[var(--positive)]">ACTIVE</span>
                </>
              )}
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-[var(--muted)]">Total Vault TVL</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums">
              <NumberTicker
                value={(vault?.totalAssets ?? 0) / 10_000_000}
                decimals={2}
                suffix={` ${assetSymbol}`}
                locale="en-US"
                startOnView={false}
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-[var(--muted)]">Idle Buffer</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums">
              <NumberTicker
                value={(vault?.idleAssets ?? 0) / 10_000_000}
                decimals={2}
                suffix={` ${assetSymbol}`}
                locale="en-US"
                startOnView={false}
              />
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="text-xs text-[var(--muted)]">Share Price / HWM</div>
            <div className="mt-1 font-mono text-base font-semibold tabular-nums">
              <NumberTicker
                value={(vault?.sharePrice ?? 10_000_000) / 10_000_000}
                decimals={4}
                startOnView={false}
              />
              <span className="ml-1.5 text-xs font-normal text-[var(--muted)]">
                / {((vault?.highWaterMark ?? 10_000_000) / 10_000_000).toFixed(4)}
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      <AnimatePresence>
        {statusMsg && (
          <motion.div
            key={statusMsg}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="flex items-center gap-2 rounded-lg border border-[var(--positive)]/30 bg-[var(--positive-soft)] px-4 py-3 text-xs text-[var(--positive)]"
          >
            <StatusIcon status="success" size={16} decorative />
            <span>{statusMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>
      <AnimatePresence>
        {errMsg && (
          <motion.div
            key={errMsg}
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2 }}
            className="t-input is-error is-shaking flex items-center gap-2 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-4 py-3 text-xs text-[var(--danger)]"
          >
            <StatusIcon status="error" size={16} decorative />
            <span>{errMsg}</span>
          </motion.div>
        )}
      </AnimatePresence>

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
                  void runAction(
                    vault?.paused ? "Unpause Vault" : "Emergency Pause",
                    () => executeEmergencyPause(walletAddr, !vault?.paused)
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
            <p className="text-xs text-[var(--muted)]">
              Guardian: <Skeleton loading={!roles}><span className="font-mono">{roles ? shortAddr(roles.guardian) : "GBVIE7...OY2H3U6"}</span></Skeleton>.
              Reset Price Anchor is enabled only while the vault is paused.
            </p>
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
                onClick={() => void runAction("Harvest Yield", () => executeHarvest(walletAddr, vaultId))}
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
                disabled={busy || !isAllocator || !selectedAdapter || vault?.paused || network === "mainnet"}
                onClick={() =>
                  void runAction("Route Idle Capital", () => executeRouteTo(walletAddr, selectedAdapter))
                }
              >
                <Zap className="mr-1.5 h-3.5 w-3.5" /> Route idle to {venues.find((v) => v.id === selectedAdapter)?.name ?? "venue"}
              </Button>
            </div>
            <p className="text-xs text-[var(--muted)]">
              Allocator: <Skeleton loading={!roles}><span className="font-mono">{roles ? shortAddr(roles.allocator) : "GAUQYE...CMCWOK"}</span></Skeleton>
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Curator Risk Governance */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
            <CardTitle className="text-base">Curator Risk Governance</CardTitle>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              Curator: <Skeleton loading={!roles}><span>{roles ? shortAddr(roles.curator) : "GA7ZQP...NUODWI2"}</span></Skeleton>
            </span>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs text-[var(--muted)]">Target Adapter</label>
                <Select value={selectedAdapter} onValueChange={setSelectedAdapter}>
                  <SelectTrigger aria-label="Target Adapter" className="h-9 w-full bg-[var(--surface)] font-mono text-xs">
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
                <Input aria-label="Max Alloc (bps)"
                  value={capBpsInput}
                  onChange={(e) => setCapBpsInput(e.target.value)}
                  className="h-9 font-mono text-xs"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs text-[var(--muted)]">Abs Cap (asset units)</label>
                <Input aria-label="Abs Cap (asset units)"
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
                    withNumbers([capBpsInput, absCapUsdInput], ([bps, abs]) => void runAction("Submit Cap Increase", () =>
                      executeSubmitCapIncrease(walletAddr, selectedAdapter, bps, BigInt(Math.round(abs * 10_000_000)), 0)
                    ))
                  }
                >
                  Submit Hike
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !isCurator || !selectedAdapter || network === "mainnet"}
                  onClick={() =>
                    withNumbers([capBpsInput, absCapUsdInput], ([bps, abs]) => void runAction("Set Adapter Caps", () =>
                      executeSetAdapterCaps(walletAddr, selectedAdapter, bps, BigInt(Math.round(abs * 10_000_000)), 0)
                    ))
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
                    executeAcceptCapIncrease(walletAddr, selectedAdapter)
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
                    executeRevokePendingCap(walletAddr, selectedAdapter)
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
                  <Input aria-label="Profit Unlock (sec)"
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
                    withNumbers([unlockSecondsInput], ([secs]) => void runAction("Set Unlock Period", () =>
                      executeSetProfitUnlockPeriod(walletAddr, secs)
                    ))
                  }
                >
                  Apply
                </Button>
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="mb-1 block text-xs text-[var(--muted)]">Idle Buffer (bps)</label>
                  <Input aria-label="Idle Buffer (bps)"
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
                    withNumbers([idleBufferBpsInput], ([bps]) => void runAction("Set Idle Buffer", () =>
                      executeSetIdleBufferBps(walletAddr, bps)
                    ))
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
                  <Input aria-label="Global Deposit Limit (asset units, 0 = unlimited)"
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
                    withNumbers([depositLimitUsdInput], ([limit]) => void runAction("Set Deposit Limit", () =>
                      executeSetDepositLimit(walletAddr, BigInt(Math.round(limit * 10_000_000)))
                    ))
                  }
                >
                  Set Limit
                </Button>
              </div>

              <div className="grid gap-2 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs text-[var(--muted)]">Group Symbol</label>
                  <Input aria-label="Group Symbol"
                    value={groupNameInput}
                    onChange={(e) => setGroupNameInput(e.target.value)}
                    placeholder="lending"
                    className="h-9 font-mono text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-[var(--muted)]">Group Cap (bps)</label>
                  <Input aria-label="Group Cap (bps)"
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
                      withNumbers([groupCapBpsInput], ([bps]) => void runAction("Set Group Cap", () =>
                        executeSetGroupCap(walletAddr, groupNameInput.trim(), bps)
                      ))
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
                        executeSetAdapterGroup(walletAddr, selectedAdapter, groupNameInput.trim())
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
                    executeSetWithdrawQueue(walletAddr, ordered)
                  );
                }}
              >
                Apply Liquidity-First Withdraw Queue
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Owner Treasury & Ownership */}
        <Card>
          <CardHeader className="border-b border-[var(--border)] pb-3">
            <CardTitle className="text-base">Owner Treasury &amp; Ownership</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <label className="mb-1 block text-xs text-[var(--muted)]">2-Step New Owner (G...)</label>
                <Input aria-label="2-Step New Owner (G...)"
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
                    executeProposeOwner(walletAddr, newOwnerInput.trim())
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
                  <Input aria-label="Sweep Recipient (Donations / Rewards)"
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
                      executeSweepExcessTokens(walletAddr, sweepToInput.trim())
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
                  <Input aria-label="Non-Underlying Reward Token (C...)"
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
                      executeSweepOtherToken(
                        walletAddr,
                        otherTokenInput.trim(),
                        sweepToInput.trim()
                      )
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
              <Input aria-label="Timelocked WASM Upgrade (64-hex SHA-256, 24h Exit Window)"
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
                      executeSubmitUpgrade(walletAddr, upgradeHashInput.trim())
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
                      executeRevokePendingUpgrade(walletAddr)
                    )
                  }
                >
                  Guardian Revoke
                </Button>
              </div>
            </div>

            <p className="text-xs text-[var(--muted)]">
              Owner: <Skeleton loading={!roles}><span className="font-mono">{roles ? shortAddr(roles.owner) : "GDKGQ6...HEGFXBCL"}</span></Skeleton>
            </p>
          </CardContent>
        </Card>
      </div>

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
                    {shortAddr(v.id)} · Allocated {formatVaultAmount(v.realAssets, { unitPrefix: "", assetSymbol, preserveNative: true })}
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
                          executeForceDeallocate(walletAddr, v.id, BigInt(v.realAssets))
                        )
                      }
                    >
                      Force Deallocate
                    </Button>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !isGuardian || v.status === "Impaired" || network === "mainnet"}
                    onClick={() =>
                      void runAction(`Impair & Unwind ${v.name}`, () =>
                        executeMarkImpairedAndUnwind(walletAddr, v.id)
                      )
                    }
                  >
                    Impair &amp; Unwind
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy || !isGuardian || v.status === "Impaired" || network === "mainnet"}
                    onClick={() =>
                      void runAction(`Force Impair ${v.name}`, () =>
                        executeForceMarkImpaired(walletAddr, v.id)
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
                          executeRemoveAdapter(walletAddr, v.id)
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
    </main>
  );
}
