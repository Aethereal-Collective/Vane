import { useEffect, useRef, useState } from "react";
import { ShieldAlert, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { StatusIcon } from "@/components/motion/status-icon";
import { VAULTS, type NetworkMode, type VaultId } from "../lib/config";
import { shortAddr, type VenueRiskInput } from "../lib/risk";
import {
  fetchVaultRoles,
  readCachedVaultRoles,
  type LiveVaultState,
  type VaultRoles,
} from "../lib/stellar";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent } from "./ui/card";
import { OperatorControls } from "./ops/OperatorControls";
import { CuratorCard } from "./ops/CuratorCard";
import { OwnerCard } from "./ops/OwnerCard";
import { IsolationMatrix } from "./ops/IsolationMatrix";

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

      <OperatorControls
        vault={vault}
        busy={busy}
        isGuardian={isGuardian}
        network={network}
        runAction={runAction}
        walletAddr={walletAddr}
        roles={roles}
        vaultId={vaultId}
        isAllocator={isAllocator}
        selectedAdapter={selectedAdapter}
        venues={venues}
      />

      {/* Curator Risk Governance */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <CuratorCard
          roles={roles}
          selectedAdapter={selectedAdapter}
          setSelectedAdapter={setSelectedAdapter}
          venues={venues}
          capBpsInput={capBpsInput}
          setCapBpsInput={setCapBpsInput}
          absCapUsdInput={absCapUsdInput}
          setAbsCapUsdInput={setAbsCapUsdInput}
          busy={busy}
          isCurator={isCurator}
          network={network}
          runAction={runAction}
          walletAddr={walletAddr}
          isGuardian={isGuardian}
          setErrMsg={setErrMsg}
        />

        {/* Owner Treasury & Ownership */}
        <OwnerCard
          busy={busy}
          isOwner={isOwner}
          network={network}
          runAction={runAction}
          walletAddr={walletAddr}
          isGuardian={isGuardian}
          roles={roles}
        />
      </div>

      <IsolationMatrix
        venues={venues}
        assetSymbol={assetSymbol}
        busy={busy}
        walletAddr={walletAddr}
        network={network}
        runAction={runAction}
        isGuardian={isGuardian}
        isCurator={isCurator}
      />
    </main>
  );
}
