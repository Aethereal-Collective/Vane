import { useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowUpRight,
  ChevronDown,
  LogOut,
  RefreshCw,
  Wallet,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { CopyButton } from "@/components/motion/copy-button";
import { VAULTS, type NetworkMode, type VaultRegistryEntry } from "../lib/config";
import { formatVaultAmount, shortAddr } from "../lib/risk";
import { Button } from "./ui/button";

interface WalletMenuProps {
  walletAddr: string;
  network: NetworkMode;
  activeVault?: VaultRegistryEntry;
  userAssetBal: number;
  userShares: number;
  sharePrice: number;
  copiedId: string;
  onCopy: (text: string) => void;
  onConnect: () => void;
  onSwitchWallet: () => void;
  onSyncAddress: () => void;
  onDisconnect: () => void;
  hideBalances?: boolean;
}

export function WalletMenu({
  walletAddr,
  network,
  activeVault = VAULTS.xlm,
  userAssetBal,
  userShares,
  sharePrice,
  copiedId,
  onCopy,
  onConnect,
  onSwitchWallet,
  onSyncAddress,
  onDisconnect,
  hideBalances = false,
}: WalletMenuProps) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onMouseDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onMouseDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  if (!walletAddr) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onConnect}
        className="font-mono"
      >
        <Wallet className="h-3.5 w-3.5 text-[var(--accent)]" />
        Connect Wallet
      </Button>
    );
  }

  const accountExplorerUrl = `https://stellar.expert/explorer/${
    network === "testnet" ? "testnet" : "public"
  }/account/${walletAddr}`;
  const positionValueRaw = userShares * sharePrice;

  return (
    <div ref={menuRef} className="relative">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-expanded={open}
        aria-haspopup="menu"
        onClick={() => setOpen((v) => !v)}
        className="font-mono"
      >
        <Wallet className="h-3.5 w-3.5 text-[var(--accent)]" />
        {shortAddr(walletAddr)}
        <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
      </Button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, scale: 0.97, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.99, y: -2 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            style={{ transformOrigin: "top right" }}
            className="absolute right-0 mt-2 w-72 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-xl z-50"
          >
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-3">
              <div>
                <div className="text-[11px] text-[var(--muted)]">Connected Account</div>
                <div className="mt-0.5 font-mono text-xs font-semibold text-[var(--fg)]">
                  {shortAddr(walletAddr)}
                </div>
              </div>
              <div className="flex items-center gap-1">
                <CopyButton
                  value={walletAddr}
                  onCopy={() => onCopy(walletAddr)}
                  aria-label="Copy connected wallet address"
                  className="h-7 w-7 justify-center rounded-lg border-transparent"
                />
              <a
                href={accountExplorerUrl}
                target="_blank"
                rel="noreferrer"
                aria-label="View account on Stellar Expert"
                className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--fg)]"
              >
                <ArrowUpRight className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>

          <div className="space-y-2 border-b border-[var(--border)] py-3 font-mono text-xs tabular-nums">
            <div className="flex items-center justify-between" title={hideBalances ? formatVaultAmount(userAssetBal, { unitPrefix: activeVault.unitPrefix, assetSymbol: activeVault.assetSymbol }) : undefined}>
              <span className="text-[var(--muted)]">{activeVault.assetSymbol} Balance</span>
              <span className="font-medium text-[var(--fg)]">
                {hideBalances ? "••••••" : formatVaultAmount(userAssetBal, { unitPrefix: activeVault.unitPrefix, assetSymbol: activeVault.assetSymbol })}
              </span>
            </div>
            <div
              className="flex items-center justify-between"
              title={hideBalances ? `${(userShares / 10_000_000).toFixed(2)} ${activeVault.shareSymbol}` : undefined}
            >
              <span className="text-[var(--muted)]">{activeVault.shareSymbol} Shares</span>
              <span className="font-medium text-[var(--fg)]">
                {hideBalances ? "••••••" : `${(userShares / 10_000_000).toFixed(2)} ${activeVault.shareSymbol}`}
              </span>
            </div>
            <div className="flex items-center justify-between" title={hideBalances ? formatVaultAmount(positionValueRaw, { unitPrefix: activeVault.unitPrefix, assetSymbol: activeVault.assetSymbol }) : undefined}>
              <span className="text-[var(--muted)]">Position Value</span>
              <span className="font-semibold text-[var(--accent)]">
                {hideBalances ? "••••••" : formatVaultAmount(positionValueRaw, { unitPrefix: activeVault.unitPrefix, assetSymbol: activeVault.assetSymbol })}
              </span>
            </div>
          </div>

          <div className="mt-3 space-y-1.5">
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSwitchWallet();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--fg)] transition-colors hover:bg-[var(--bg)]"
            >
              <ArrowLeftRight className="h-3.5 w-3.5 text-[var(--accent)]" />
              Switch Wallet / Address
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onSyncAddress();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--fg)] transition-colors hover:bg-[var(--bg)]"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[var(--muted)]" />
              Sync Extension Account
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                onDisconnect();
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-[var(--danger)] transition-colors hover:bg-[var(--danger-soft)]"
            >
              <LogOut className="h-3.5 w-3.5" />
              Disconnect
            </button>
          </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
