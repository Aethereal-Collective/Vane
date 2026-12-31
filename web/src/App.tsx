import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StrKey } from "@stellar/stellar-sdk";

function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === "string" && err.trim()) return err;
  if (typeof err === "object" && err !== null && "message" in err) {
    const msg = (err as { message?: unknown }).message;
    if (typeof msg === "string" && msg.trim()) return msg;
  }
  return fallback;
}
import { forgetShapes } from "skullet";
import { Skeleton, SkulletProvider } from "skullet/react";
import { AlertTriangle, ArrowRight, Menu, Moon, Search, Sun, X } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from "motion/react";
import { NumberTicker } from "@/components/motion/number-ticker";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { SPRING_SWAP } from "@/lib/ease";
import { AnimatedHwmChart } from "./components/AnimatedHwmChart";
import { AllocationMethodology } from "./components/AllocationMethodology";
import {
  COOKIE_STORAGE_KEY,
  CookieConsentBar,
  LEGAL_VERSION,
  TERMS_STORAGE_KEY,
  TermsAcceptanceModal,
} from "./components/ComplianceModals";
import { CommandPalette, type CommandItem } from "./components/CommandPalette";
import { DocsPortal, type DocChapterId } from "./components/DocsPortal";
import { ExitReportPanel } from "./components/ExitReportPanel";
import { FaqSection } from "./components/FaqSection";
import { LegalPortal, type LegalDocId } from "./components/LegalPortal";
import { OpsConsole } from "./components/OpsConsole";
import { RiskGraphPanel } from "./components/RiskGraphPanel";
import { SettingsPopover } from "./components/SettingsPopover";
import { SiteFooter } from "./components/SiteFooter";
import { HeroCircuitSvg } from "./components/SvgAnimations";
import { TimeMachineCalculator } from "./components/TimeMachineCalculator";
import { ToastStack, type ToastItem } from "./components/ToastStack";
import { VaultsDashboard } from "./components/VaultsDashboard";
import { VenueRiskTable } from "./components/VenueRiskTable";
import { InteractiveSecurityPipeline } from "./components/VisualStages";
import { AgentLogo } from "./components/AgentLogo";
import { VaneLogo } from "./components/VaneLogo";
import { VaneAgentDrawer } from "./components/VaneAgentDrawer";
import type { AgentClientSnapshot } from "./lib/agentAssist";
import { VaultActionPanel, type ActionTab } from "./components/VaultActionPanel";
import { WalletMenu } from "./components/WalletMenu";
import { Button } from "./components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { TooltipProvider } from "./components/ui/tooltip";
import {
  NETWORK_CONFIG,
  VANE_CONTRACTS,
  VAULT_LIST,
  VAULTS,
  type NetworkMode,
  type VaultId,
} from "./lib/config";
import {
  fetchLiveFxRates,
  useDisplayCurrency,
} from "./lib/currency";
import { getRouteTopology, type SmartRouteCandidate } from "./lib/smartRouter";
import {
  computeVaultNetApyBps,
  formatApy,
  formatUsd,
  formatVaultAmount,
  setLivePoolTvlMap,
  type VenueRiskInput,
} from "./lib/risk";
import {
  ensureVaultAssetTrustline,
  executeCancelRedeem,
  executeDepositWithPartner,
  executeFulfillRedeem,
  executeHarvest,
  executeRequestRedeem,
  executeSdexSwapAndDeposit,
  executeTransferShares,
  executeWithdrawAssets,
  executeWithdrawMin,
  fetchVaultRoles,
  UNCONFIRMED,
  executeZapDeposit,
  executeZapDepositMultiHop,
  executeZapDepositSplit,
  fetchAllVaultSummaries,
  fetchFastExposureSnapshot,
  fetchIndexerHistory,
  fetchLivePoolTvl,
  fetchUserBalances,
  fetchUserPosition,
  fetchVaultActivity,
  fetchVaultSnapshot,
  fetchLiveQuote,
  fundTestnetAccount,
  readCachedSnapshot,
  setActiveVaultId,
  type IndexedHistoryPoint,
  type LiveVaultState,
  type VaultActivityEvent,
  type VaultSummaryItem,
} from "./lib/stellar";
import {
  buildPath,
  parsePathname,
  routeTitle,
  type AppView,
  type ParsedRoute,
  type VaultTabId,
} from "./lib/router";
import {
  connectStellarWallet,
  disconnectStellarWallet,
  fetchLiveWalletState,
  getActiveWalletAddress,
  getWalletNetworkPassphrase,
  subscribeWalletChanges,
  syncWalletModalTheme,
} from "./lib/wallet";

const VANE_SKULLET_THEME = {
  light: { base: "rgb(12 10 8 / 0.07)", highlight: "rgb(255 255 255 / 0.65)" },
  dark: { base: "rgb(255 255 255 / 0.08)", highlight: "rgb(255 255 255 / 0.14)" },
  animation: "shimmer" as const,
  speed: "fast" as const,
  radius: "6px",
};

const STALE_MSG = "Stellar is not answering, so these numbers may be out of date. Refresh to try again.";

export default function App() {
  const [initialRoute] = useState<ParsedRoute>(() => {
    const parsed =
      typeof window !== "undefined"
        ? parsePathname(window.location.pathname)
        : { view: "overview" as const, vaultId: "xlm" as const, vaultTab: "overview" as const, docChapter: "overview" as const, legalDoc: "terms" as const };
    setActiveVaultId(parsed.vaultId);
    return parsed;
  });
  const [view, setView] = useState<AppView>(initialRoute.view);
  const [vaultId, setVaultId] = useState<VaultId>(initialRoute.vaultId);
  const activeVault = VAULTS[vaultId];
  const [allVaultSummaries, setAllVaultSummaries] = useState<VaultSummaryItem[]>([]);
  const [vaultTab, setVaultTab] = useState<VaultTabId>(initialRoute.vaultTab);
  const [docChapter, setDocChapter] = useState<DocChapterId>(initialRoute.docChapter);
  const [legalDoc, setLegalDoc] = useState<LegalDocId>(initialRoute.legalDoc);
  const [termsAccepted, setTermsAccepted] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return localStorage.getItem(TERMS_STORAGE_KEY) === LEGAL_VERSION;
  });
  const [cookieConsent, setCookieConsent] = useState<"all" | "essential" | null>(() => {
    if (typeof window === "undefined") return null;
    const saved = localStorage.getItem(COOKIE_STORAGE_KEY);
    return saved === "all" || saved === "essential" ? saved : null;
  });
  const [termsModalOpen, setTermsModalOpen] = useState(false);
  const [pendingAfterTerms, setPendingAfterTerms] = useState<"vaults" | "connect" | null>(null);
  const [isEmbedMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("compact") === "1";
  });
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window !== "undefined") {
      const q = new URLSearchParams(window.location.search).get("theme");
      if (q === "dark" || q === "light") return q;
      const saved = localStorage.getItem("vane-theme");
      return saved === "dark" ? "dark" : "light";
    }
    return "light";
  });
  const [hideBalances, setHideBalances] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      const raw = localStorage.getItem("vane-prefs-v1");
      return raw ? Boolean(JSON.parse(raw).hideBalances) : false;
    } catch {
      return false;
    }
  });
  const [compactNumbers, setCompactNumbers] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    try {
      const raw = localStorage.getItem("vane-prefs-v1");
      return raw ? Boolean(JSON.parse(raw).compactNumbers) : false;
    } catch {
      return false;
    }
  });

  useEffect(() => {
    localStorage.setItem(
      "vane-prefs-v1",
      JSON.stringify({ hideBalances, compactNumbers })
    );
  }, [hideBalances, compactNumbers]);

  const { currency, setCurrency, rates: fxRates, allCodes: allCurrencies } = useDisplayCurrency();

  useEffect(() => {
    void fetchLiveFxRates();
  }, []);
  const initialSnap = useMemo(() => readCachedSnapshot(initialRoute.vaultId), [initialRoute.vaultId]);
  const network: NetworkMode = "testnet";
  const [vault, setVault] = useState<LiveVaultState | null>(() => initialSnap?.vault ?? null);
  const [venues, setVenues] = useState<VenueRiskInput[]>(() => initialSnap?.venues ?? []);
  const [loading, setLoading] = useState(!initialSnap);
  const [walletAddr, setWalletAddr] = useState<string>("");
  const [walletNetworkMismatch, setWalletNetworkMismatch] = useState<boolean>(false);
  const [walletNetworkName, setWalletNetworkName] = useState<string>("");
  const [userVaultMap, setUserVaultMap] = useState<
    Partial<
      Record<
        VaultId,
        {
          vaultShares: number;
          assetBalance: number;
          pendingRedeem: number;
          costBasisUsd: number | null;
          loaded: boolean;
        }
      >
    >
  >({});
  const activeUserVault = userVaultMap[vaultId] ?? {
    vaultShares: 0,
    assetBalance: 0,
    pendingRedeem: 0,
    costBasisUsd: null,
    loaded: false,
  };
  const userShares = activeUserVault.vaultShares;
  const userAssetBal = activeUserVault.assetBalance;
  const userPendingRedeem = activeUserVault.pendingRedeem;
  const userCostBasisUsd = activeUserVault.costBasisUsd;
  const userVaultLoading = Boolean(walletAddr && !userVaultMap[vaultId]?.loaded);
  const summariesLoading = allVaultSummaries.length === 0;
  const [historyByVault, setHistoryByVault] = useState<
    Partial<Record<string, IndexedHistoryPoint[] | null>>
  >({});
  const [historyDays, setHistoryDays] = useState<number>(30);
  const historyKey = `${vaultId}:${historyDays}`;
  const historyPoints = historyByVault[historyKey] ?? null;
  const historyLoading = !(historyKey in historyByVault);
  const [activityEvents, setActivityEvents] = useState<VaultActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState<boolean>(false);
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [partnerId] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const raw = new URLSearchParams(window.location.search).get("partner");
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 && n <= 0xffffffff ? n : 0;
  });

  const [simAmount, setSimAmount] = useState<string>("10000");
  const [securityView, setSecurityView] = useState<"exit" | "firewall" | "hwm">("exit");

  const [tab, setTab] = useState<ActionTab>("deposit");
  const [withdrawUnit, setWithdrawUnit] = useState<"assets" | "shares">("assets");
  const [amountInput, setAmountInput] = useState<string>(() => {
    if (typeof window === "undefined") return "100";
    const raw = new URLSearchParams(window.location.search).get("amount");
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) && n > 0 ? String(n) : "100";
  });
  const [transferTo, setTransferTo] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [txHash, setTxHash] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string>("");
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [cmdOpen, setCmdOpen] = useState<boolean>(false);
  const [agentOpen, setAgentOpen] = useState<boolean>(false);
  const [verifyContractPrefill, setVerifyContractPrefill] = useState<string>("");
  const [agentPrefill, setAgentPrefill] = useState<{
    targetVault: VaultId;
    tab: ActionTab;
    payAsset?: VaultId;
    amount?: string;
    unit?: "assets" | "shares";
    percent?: 10 | 25 | 50 | 75 | 100;
    nonce: number;
  } | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  useEffect(() => {
    if (isEmbedMode) return;
    function onGlobalKeyDown(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((prev) => !prev);
      }
    }
    window.addEventListener("keydown", onGlobalKeyDown);
    return () => window.removeEventListener("keydown", onGlobalKeyDown);
  }, [isEmbedMode]);
  const activeAddrRef = useRef<string>("");
  const lastNetworkMismatchRef = useRef<boolean>(false);
  const activeVaultIdRef = useRef<VaultId>(vaultId);
  activeVaultIdRef.current = vaultId;
  const snapshotReqIdRef = useRef<number>(0);
  const activityReqIdRef = useRef<number>(0);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (item: Omit<ToastItem, "id">, autoCloseMs = 5500): string => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-3), { ...item, id }]);
      if (item.status !== "syncing" && autoCloseMs > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, autoCloseMs);
      }
      return id;
    },
    []
  );

  const updateToast = useCallback(
    (id: string, patch: Partial<Omit<ToastItem, "id">>, autoCloseMs = 5500) => {
      setToasts((prev) =>
        prev.map((t) => (t.id === id ? { ...t, ...patch } : t))
      );
      if (patch.status && patch.status !== "syncing" && autoCloseMs > 0) {
        window.setTimeout(() => {
          setToasts((prev) => prev.filter((t) => t.id !== id));
        }, autoCloseMs);
      }
    },
    []
  );

  const resetUserState = useCallback(() => {
    setUserVaultMap({});
    setTxHash("");
    setErrorMsg("");
    setTransferTo("");
  }, []);

  const applyConnectedAddress = useCallback(
    async (addr: string) => {
      activeAddrRef.current = addr;
      resetUserState();
      setWalletAddr(addr);
      if (network === "testnet") {
        const ordered = [
          VAULTS[activeVaultIdRef.current],
          ...VAULT_LIST.filter((v) => v.id !== activeVaultIdRef.current),
        ];
        await Promise.allSettled(
          ordered.map(async (v) => {
            const [bals, pos] = await Promise.all([
              fetchUserBalances(addr, v.id),
              fetchUserPosition(addr, v.id),
            ]);
            if (activeAddrRef.current !== addr) return;
            setUserVaultMap((prev) => ({
              ...prev,
              [v.id]: {
                vaultShares: bals.vaultShares,
                assetBalance: bals.assetBalance,
                pendingRedeem: bals.pendingRedeem,
                costBasisUsd: pos ? pos.costBasisAssets / 10_000_000 : null,
                loaded: true,
              },
            }));
          })
        );
      }
    },
    [network, resetUserState]
  );

  const handleDisconnectWallet = useCallback(() => {
    disconnectStellarWallet();
    forgetShapes();
    activeAddrRef.current = "";
    lastNetworkMismatchRef.current = false;
    setWalletAddr("");
    setWalletNetworkMismatch(false);
    setWalletNetworkName("");
    resetUserState();
    pushToast({ status: "warning", title: "Wallet disconnected" }, 3000);
  }, [resetUserState, pushToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    if (!isEmbedMode) {
      localStorage.setItem("vane-theme", theme);
    }
    syncWalletModalTheme(theme === "dark");
  }, [theme, isEmbedMode]);

  const loadActivity = useCallback(async () => {
    if (activeVaultIdRef.current !== vaultId) return;
    const reqId = ++activityReqIdRef.current;
    const targetVaultId = vaultId;
    setActivityLoading(true);
    try {
      const evs = await fetchVaultActivity(network, targetVaultId);
      if (reqId !== activityReqIdRef.current || activeVaultIdRef.current !== targetVaultId) return;
      setActivityEvents(evs);
    } finally {
      if (reqId === activityReqIdRef.current && activeVaultIdRef.current === targetVaultId) {
        setActivityLoading(false);
      }
    }
  }, [network, vaultId]);

  useEffect(() => {
    setErrorMsg("");
    setTxHash("");
  }, [vaultId]);

  const loadSnapshot = useCallback(
    async (silent = false) => {
      // Called late from another vault's transaction, this would cancel the load of the vault now on screen.
      if (activeVaultIdRef.current !== vaultId) return;
      const reqId = ++snapshotReqIdRef.current;
      const targetVaultId = vaultId;
      if (!silent) {
        setLoading(true);
        setErrorMsg("");
      }
      if (network !== "testnet") {
        setVault(null);
        setVenues([]);
        setLoading(false);
        return;
      }
      try {
        const snap = await fetchVaultSnapshot(network, targetVaultId);
        if (reqId !== snapshotReqIdRef.current || activeVaultIdRef.current !== targetVaultId) return;
        setVault(snap.vault);
        setVenues(snap.venues);
        // Keeps the vault tabs on the same numbers as the page below them.
        setAllVaultSummaries((prev) =>
          prev.map((s) =>
            s.id === targetVaultId
              ? {
                  ...s,
                  totalAssets: snap.vault.totalAssets,
                  sharePrice: snap.vault.sharePrice,
                  paused: snap.vault.paused,
                  blendedApyBps: computeVaultNetApyBps(
                    snap.venues,
                    snap.vault.totalAssets,
                    snap.vault.idleBufferBps,
                    snap.vault.performanceFeeBps
                  ),
                }
              : s
          )
        );
        setErrorMsg((prev) => (prev === STALE_MSG ? "" : prev));
        if (walletAddr) {
          const [bals, pos] = await Promise.all([
            fetchUserBalances(walletAddr, targetVaultId),
            fetchUserPosition(walletAddr, targetVaultId),
          ]);
          if (reqId !== snapshotReqIdRef.current || activeAddrRef.current !== walletAddr) return;
          setUserVaultMap((prev) => ({
            ...prev,
            [targetVaultId]: {
              vaultShares: bals.vaultShares,
              assetBalance: bals.assetBalance,
              pendingRedeem: bals.pendingRedeem,
              costBasisUsd: pos ? pos.costBasisAssets / 10_000_000 : null,
              loaded: true,
            },
          }));
        }
      } catch {
        if (reqId !== snapshotReqIdRef.current || activeVaultIdRef.current !== targetVaultId) return;
        // A failed background refresh must not leave old numbers looking live.
        setErrorMsg((prev) => (silent && prev ? prev : STALE_MSG));
      } finally {
        if (reqId === snapshotReqIdRef.current && activeVaultIdRef.current === targetVaultId && !silent) {
          setLoading(false);
        }
      }
    },
    [network, vaultId, walletAddr]
  );

  // Prefetch all 3 vaults + live pool TVL once on mount (populates 0ms memory/storage cache)
  useEffect(() => {
    let active = true;
    if (network === "testnet") {
      void fetchAllVaultSummaries(network).then((items) => {
        if (!active || items.length === 0) return;
        setAllVaultSummaries(items);
        const warmed = readCachedSnapshot(activeVaultIdRef.current);
        if (warmed) {
          setVault((prev) => prev ?? warmed.vault);
          setVenues((prev) => (prev.length > 0 ? prev : warmed.venues));
          setLoading(false);
        }
      });
      void Promise.allSettled(
        VAULT_LIST.map((v) => fetchVaultSnapshot(network, v.id))
      );
      void fetchLivePoolTvl().then((tvlMap) => {
        if (active && tvlMap) setLivePoolTvlMap(tvlMap);
      });
    }
    return () => {
      active = false;
    };
  }, [network]);

  useEffect(() => {
    let active = true;
    setActiveVaultId(vaultId);
    const cached = readCachedSnapshot(vaultId);
    if (cached) {
      setVault(cached.vault);
      setVenues(cached.venues);
      setLoading(false);
    } else if (network === "testnet" && vaultId === "xlm") {
      void fetchFastExposureSnapshot().then((fast) => {
        if (!active || !fast) return;
        setVault((prev) => prev ?? fast.vault);
        setVenues((prev) => (prev.length > 0 ? prev : fast.venues));
        setLoading(false);
      });
    } else {
      setVault(null);
      setVenues([]);
      setLoading(true);
    }
    void loadSnapshot(Boolean(cached));
    if (view === "vaults") {
      void loadActivity();
    }
    return () => {
      active = false;
    };
  }, [network, vaultId, view, loadSnapshot, loadActivity]);

  useEffect(() => {
    let cancelled = false;
    const key = `${vaultId}:${historyDays}`;
    void fetchIndexerHistory(historyDays, vaultId).then((pts) => {
      if (!cancelled) {
        setHistoryByVault((prev) => ({ ...prev, [key]: pts }));
      }
    });
    return () => {
      cancelled = true;
    };
  }, [vaultId, historyDays]);

  const [allocatorAddr, setAllocatorAddr] = useState("");
  useEffect(() => {
    let active = true;
    setAllocatorAddr("");
    if (walletAddr && network === "testnet") {
      void fetchVaultRoles(vaultId).then((r) => {
        if (active) setAllocatorAddr(r?.allocator ?? "");
      });
    }
    return () => {
      active = false;
    };
  }, [walletAddr, vaultId, network]);

  // Silent background polling every 25s when tab is active on Testnet
  useEffect(() => {
    if (network !== "testnet") return;
    const id = window.setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      void loadSnapshot(true);
    }, 25_000);
    return () => window.clearInterval(id);
  }, [network, loadSnapshot]);

  // Silent auto-reconnect saved wallet session on mount
  useEffect(() => {
    if (walletAddr) return;
    let cancelled = false;
    void getActiveWalletAddress().then((addr) => {
      if (!cancelled && addr && !activeAddrRef.current) {
        void applyConnectedAddress(addr);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [walletAddr, applyConnectedAddress]);

  const weightedApyBps = useMemo(() => {
    return computeVaultNetApyBps(
      venues,
      vault?.totalAssets ?? 0,
      vault?.idleBufferBps ?? 1_000,
      vault?.performanceFeeBps ?? 1_000
    );
  }, [vault, venues]);

  const parsedSimAmount = useMemo(() => {
    const n = parseFloat(simAmount);
    return Number.isFinite(n) && n > 0 ? n : 10000;
  }, [simAmount]);


  async function handleConnect() {
    setErrorMsg("");
    try {
      const addr = await connectStellarWallet();
      await applyConnectedAddress(addr);
      const live = await fetchLiveWalletState();
      const walletPassphrase = live.networkPassphrase || (await getWalletNetworkPassphrase());
      const expectedPassphrase = NETWORK_CONFIG[network].networkPassphrase;
      if (walletPassphrase && walletPassphrase !== expectedPassphrase) {
        const displayNet =
          live.network || (walletPassphrase.includes("Public") ? "Main Net" : "another network");
        setWalletNetworkMismatch(true);
        setWalletNetworkName(displayNet);
        lastNetworkMismatchRef.current = true;
        pushToast(
          {
            status: "warning",
            title: "Wrong wallet network",
            detail: `Your wallet is on ${displayNet}. Select Stellar Test Net in your wallet extension to sign transactions.`,
          },
          7000
        );
      } else {
        setWalletNetworkMismatch(false);
        setWalletNetworkName("");
        lastNetworkMismatchRef.current = false;
        pushToast(
          {
            status: "success",
            title: "Wallet connected",
            detail: `${addr.slice(0, 6)}...${addr.slice(-4)}`,
          },
          3500
        );
      }
    } catch (e) {
      const msg = extractErrorMessage(e, "Wallet error");
      if (!msg.toLowerCase().includes("closed the modal") && msg !== "Wallet modal closed") {
        setErrorMsg(msg);
        pushToast({ status: "error", title: "Wallet connection failed", detail: msg });
      }
    }
  }

  const isWalletConnected = Boolean(walletAddr);
  const loadSnapshotRef = useRef(loadSnapshot);
  loadSnapshotRef.current = loadSnapshot;

  useEffect(() => {
    if (!isWalletConnected) return;
    return subscribeWalletChanges(
      (live) => {
        if (live.address && live.address !== activeAddrRef.current) {
          void applyConnectedAddress(live.address);
          pushToast(
            {
              status: "success",
              title: "Wallet account updated",
              detail: `${live.address.slice(0, 6)}...${live.address.slice(-4)}`,
            },
            3500
          );
        }
        if (live.networkPassphrase) {
          const expected = NETWORK_CONFIG[network].networkPassphrase;
          const isMismatch = live.networkPassphrase !== expected;
          const displayNet =
            live.network ||
            (live.networkPassphrase.includes("Public") ? "Main Net" : "another network");
          setWalletNetworkMismatch(isMismatch);
          setWalletNetworkName(isMismatch ? displayNet : "");
          if (isMismatch && !lastNetworkMismatchRef.current) {
            lastNetworkMismatchRef.current = true;
            pushToast(
              {
                status: "warning",
                title: "Wrong wallet network",
                detail: `Wallet changed to ${displayNet}. Select Stellar Test Net in your wallet extension to sign transactions.`,
              },
              7000
            );
          } else if (!isMismatch && lastNetworkMismatchRef.current) {
            lastNetworkMismatchRef.current = false;
            pushToast(
              {
                status: "success",
                title: "Wallet network synced",
                detail: "Connected to Stellar Test Net.",
              },
              3500
            );
            void loadSnapshotRef.current(true);
          }
        }
      },
      () => {
        if (activeAddrRef.current) {
          activeAddrRef.current = "";
          lastNetworkMismatchRef.current = false;
          setWalletAddr("");
          setWalletNetworkMismatch(false);
          setWalletNetworkName("");
          resetUserState();
        }
      },
      2000
    );
  }, [isWalletConnected, network, applyConnectedAddress, pushToast, resetUserState]);

  // State updates a render late, so a fast double click needs a synchronous lock.
  function beginSubmit(): boolean {
    if (submittingRef.current) return false;
    submittingRef.current = true;
    setSubmitting(true);
    return true;
  }

  function endSubmit() {
    submittingRef.current = false;
    setSubmitting(false);
  }

  /** A transaction nobody has confirmed may still land, so it is not shown as failed. */
  function reportFailure(toastId: string, title: string, msg: string) {
    const unknown = msg.startsWith(UNCONFIRMED);
    updateToast(
      toastId,
      { status: unknown ? "warning" : "error", title: unknown ? "Not confirmed yet" : title, detail: msg },
      unknown ? 20_000 : undefined
    );
    if (unknown) void loadSnapshot(true);
  }

  async function handleZapDeposit(params: {
    payVaultId: VaultId;
    amountStroops: number;
    route: SmartRouteCandidate;
    minSwappedOut: number;
    minSharesOut: number;
  }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const payVault = VAULTS[params.payVaultId];
    const topology = getRouteTopology(params.payVaultId, activeVault.id);
    if (!payVault || !topology) {
      setErrorMsg("Cross-asset route is unavailable.");
      return;
    }
    if (!Number.isSafeInteger(params.amountStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (params.amountStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const amtNum = params.amountStroops / 10_000_000;
    const amtLabel = amtNum < 0.01 ? amtNum.toFixed(4) : amtNum.toFixed(2);
    const toastId = pushToast({
      status: "syncing",
      title: `Routing ${amtLabel} ${payVault.assetSymbol} -> ${activeVault.shareSymbol}`,
      detail:
        params.route.kind === "sdex"
          ? `Step 1/2: Approve Stellar SDEX swap in your wallet...`
          : `Approve atomic ${params.route.label} + Vault Zap in your wallet...`,
    });
    try {
      const midAssetId = VAULTS[topology.midVaultId].assetId;
      let hash: string;
      if (params.route.kind === "sdex") {
        hash = await executeSdexSwapAndDeposit({
          userAddress: walletAddr,
          fromVaultId: params.payVaultId,
          toVaultId: activeVault.id,
          amountStroops: params.amountStroops,
          minSwappedOut: params.minSwappedOut,
          pathAssets: params.route.sdexPathAssets ?? [],
          onProgress: (stepMsg) => {
            updateToast(toastId, {
              status: "syncing",
              title: `Routing ${amtLabel} ${payVault.assetSymbol} -> ${activeVault.shareSymbol}`,
              detail: stepMsg,
            });
          },
        });
      } else if (params.route.kind === "multi_hop") {
        hash = await executeZapDepositMultiHop(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          activeVault.routerId,
          topology.pairA,
          midAssetId,
          topology.pairB,
          params.minSwappedOut,
          params.minSharesOut
        );
      } else if (params.route.kind === "split") {
        hash = await executeZapDepositSplit(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          params.route.directBps,
          activeVault.routerId,
          topology.directPair,
          topology.pairA,
          midAssetId,
          topology.pairB,
          params.minSwappedOut,
          params.minSharesOut
        );
      } else {
        hash = await executeZapDeposit(
          walletAddr,
          payVault.assetId,
          params.amountStroops,
          activeVault.routerId,
          topology.directPair,
          params.minSwappedOut,
          params.minSharesOut
        );
      }
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: "Swap & Deposit confirmed",
        detail: `${amtLabel} ${payVault.assetSymbol} routed (${params.route.label}) into ${activeVault.shareSymbol}`,
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Zap deposit failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Swap & Deposit failed", msg);
      void loadSnapshot(true);
    } finally {
      endSubmit();
    }
  }

  async function handleSubmitAction(opts?: { isMax?: boolean }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!VANE_CONTRACTS.routerId) {
      setErrorMsg("Router contract ID is not configured.");
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive amount.");
      return;
    }
    const rawStroops = Math.round(val * 10_000_000);
    if (!Number.isSafeInteger(rawStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (!opts?.isMax && rawStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (opts?.isMax && tab === "deposit" && activeVault.id === "xlm" && userAssetBal <= 20_000_000) {
      setErrorMsg("Keep at least 2 XLM in your wallet for Stellar network reserve.");
      return;
    }
    if (opts?.isMax && tab === "deposit" && userAssetBal <= 0) {
      setErrorMsg("Wallet balance is empty.");
      return;
    }
    if (opts?.isMax && tab === "withdraw" && userShares <= 0) {
      setErrorMsg("No vault shares available to withdraw.");
      return;
    }

    const fmtActionAmt = (n: number) => (n < 0.01 ? n.toFixed(4) : n.toFixed(2));
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const actionLabel =
      tab === "deposit"
        ? `Depositing ${fmtActionAmt(val)} ${activeVault.assetSymbol}`
        : withdrawUnit === "assets"
          ? `Withdrawing ${fmtActionAmt(val)} ${activeVault.assetSymbol}`
          : `Withdrawing ${fmtActionAmt(val)} ${activeVault.shareSymbol}`;
    const toastId = pushToast({
      status: "syncing",
      title: actionLabel,
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      if (tab === "withdraw") {
        await ensureVaultAssetTrustline(walletAddr, activeVault.id, (stepMsg) => {
          updateToast(toastId, {
            status: "syncing",
            title: actionLabel,
            detail: stepMsg,
          });
        });
      }
      const spRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
      const slipFactor = 1 - slippageBps / 10_000;
      let hash: string;
      if (tab === "deposit") {
        const depositStroops = opts?.isMax
          ? activeVault.id === "xlm"
            ? Math.max(0, userAssetBal - 20_000_000)
            : userAssetBal
          : userAssetBal > 0
            ? Math.min(userAssetBal, Math.round(val * 10_000_000))
            : Math.round(val * 10_000_000);
        const expectedShares =
          (await fetchLiveQuote("testnet", "deposit", depositStroops, activeVault.id).catch(() => null)) ??
          depositStroops / spRatio;
        const minSharesOut = Math.max(1, Math.floor(expectedShares * slipFactor));
        hash = await executeDepositWithPartner(walletAddr, depositStroops, minSharesOut, partnerId, activeVault.id);
      } else {
        const isFullWithdraw =
          userShares > 0 &&
          (opts?.isMax || (withdrawUnit === "assets" && val * 10_000_000 >= userShares * spRatio * 0.999));
        if (isFullWithdraw) {
          const expectedAssets =
            (await fetchLiveQuote("testnet", "redeem_shares", userShares, activeVault.id).catch(() => null)) ??
            userShares * spRatio;
          const minAssetsOut = Math.max(1, Math.floor(expectedAssets * slipFactor));
          hash = await executeWithdrawMin(walletAddr, userShares, minAssetsOut, partnerId, activeVault.id);
        } else if (withdrawUnit === "assets") {
          const assetsStroops = Math.round(val * 10_000_000);
          const expectedShares =
            (await fetchLiveQuote("testnet", "withdraw_assets", assetsStroops, activeVault.id).catch(() => null)) ??
            assetsStroops / spRatio;
          const maxSharesIn = Math.max(1, Math.ceil(expectedShares * (1 + slippageBps / 10_000)));
          hash = await executeWithdrawAssets(walletAddr, assetsStroops, maxSharesIn, activeVault.id);
        } else {
          const sharesStroops =
            userShares > 0
              ? Math.min(userShares, Math.round(val * 10_000_000))
              : Math.round(val * 10_000_000);
          const expectedAssets =
            (await fetchLiveQuote("testnet", "redeem_shares", sharesStroops, activeVault.id).catch(() => null)) ??
            sharesStroops * spRatio;
          const minAssetsOut = Math.max(1, Math.floor(expectedAssets * slipFactor));
          hash = await executeWithdrawMin(walletAddr, sharesStroops, minAssetsOut, partnerId, activeVault.id);
        }
      }
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: tab === "deposit" ? "Deposit confirmed" : "Withdrawal confirmed",
        detail: `${fmtActionAmt(val)} ${tab === "deposit" || withdrawUnit === "assets" ? activeVault.assetSymbol : activeVault.shareSymbol} settled on Stellar`,
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Transaction failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Transaction failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleRequestRedeem(ask?: { shares: string; vaultId: VaultId }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const targetVault = ask?.vaultId ?? vaultId;
    const val = parseFloat(ask?.shares ?? amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive share amount.");
      return;
    }
    const spRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
    const inAssets = !ask && withdrawUnit === "assets";
    const rawQueueStroops = Math.round((inAssets ? val / spRatio : val) * 10_000_000);
    const held = userVaultMap[targetVault]?.vaultShares ?? 0;
    const sharesStroops = held > 0 ? Math.min(held, rawQueueStroops) : rawQueueStroops;
    if (!Number.isSafeInteger(sharesStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (sharesStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Queueing async redemption",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeRequestRedeem(walletAddr, sharesStroops, targetVault);
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, {
        status: "success",
        title: "Redemption queued",
        txHash: hash,
      });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Async redeem request failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Redeem request failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleFulfillRedeem() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Fulfilling redemption",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      await ensureVaultAssetTrustline(walletAddr, activeVault.id, (stepMsg) => {
        updateToast(toastId, {
          status: "syncing",
          title: "Fulfilling redemption",
          detail: stepMsg,
        });
      });
      const hash = await executeFulfillRedeem(walletAddr, activeVault.id);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Redemption fulfilled", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Fulfill redeem failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Fulfill failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleCancelRedeem(targetVault: VaultId = vaultId) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Canceling redemption queue",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeCancelRedeem(walletAddr, targetVault);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Queue canceled", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Cancel redeem failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Cancel failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleTransferShares(opts?: { isMax?: boolean }) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg(`Enter a valid positive ${activeVault.shareSymbol} share amount.`);
      return;
    }
    const dest = transferTo.trim();
    if (!StrKey.isValidEd25519PublicKey(dest)) {
      setErrorMsg("Enter a valid 56-character Stellar address (G...).");
      return;
    }
    if (dest === walletAddr) {
      setErrorMsg("Recipient address must be different from your connected wallet.");
      return;
    }
    const sharesStroops =
      opts?.isMax && userShares > 0
        ? userShares
        : userShares > 0
          ? Math.min(userShares, Math.round(val * 10_000_000))
          : Math.round(val * 10_000_000);
    if (!Number.isSafeInteger(sharesStroops)) {
      setErrorMsg("Amount is too large.");
      return;
    }
    if (sharesStroops <= 0) {
      setErrorMsg("Amount is below the minimum 0.0000001 Stellar unit.");
      return;
    }
    const fmtAmt = val < 0.01 ? val.toFixed(4) : val.toFixed(2);
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: `Transferring ${fmtAmt} ${activeVault.shareSymbol}`,
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeTransferShares(walletAddr, dest, sharesStroops, activeVault.id);
      setTxHash(hash);
      setAmountInput("");
      updateToast(toastId, { status: "success", title: "Transfer confirmed", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, `Transfer ${activeVault.shareSymbol} failed`);
      setErrorMsg(msg);
      reportFailure(toastId, "Transfer failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleHarvest(targetVault: VaultId = vaultId) {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    if (!beginSubmit()) return;
    setErrorMsg("");
    setTxHash("");
    const toastId = pushToast({
      status: "syncing",
      title: "Harvesting live yield",
      detail: "Approve transaction in your Stellar wallet...",
    });
    try {
      const hash = await executeHarvest(walletAddr, targetVault);
      setTxHash(hash);
      updateToast(toastId, { status: "success", title: "Yield harvested", txHash: hash });
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      const msg = extractErrorMessage(e, "Harvest failed");
      setErrorMsg(msg);
      reportFailure(toastId, "Harvest failed", msg);
    } finally {
      endSubmit();
    }
  }

  async function handleFundTestnet(): Promise<boolean> {
    if (!walletAddr || network !== "testnet") return false;
    if (!beginSubmit()) return false;
    setErrorMsg("");
    try {
      const res = await fundTestnetAccount(walletAddr);
      if (!res.ok) {
        setErrorMsg(res.message);
        pushToast({ status: "error", title: "Account funding failed", detail: res.message });
        return false;
      }
      setErrorMsg("");
      await loadSnapshot();
      pushToast({
        status: "success",
        title: "10,000 XLM ready",
        detail: res.message.includes("already initialized")
          ? "Account already funded. Use XLM directly or Zap-In to any vault."
          : "Funded via Friendbot. Deposit on vXLM or Zap-In to vUSDC / vEUR.",
      });
      return true;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Account funding failed";
      setErrorMsg(msg);
      pushToast({ status: "error", title: "Account funding failed", detail: msg });
      return false;
    } finally {
      endSubmit();
    }
  }

  function handleCopy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(text);
    pushToast({ status: "success", title: "Copied to clipboard" }, 2200);
    setTimeout(() => setCopiedId(""), 1500);
  }

  const navigateTo = useCallback(
    (next: Partial<ParsedRoute> & { view: AppView }, replace = false) => {
      const nextVaultId = next.vaultId ?? vaultId;
      const resolved: ParsedRoute = {
        view: next.view,
        vaultId: nextVaultId,
        vaultTab: next.vaultTab ?? (next.view === "vaults" ? vaultTab : "overview"),
        docChapter: next.docChapter ?? (next.view === "docs" ? docChapter : "overview"),
        legalDoc: next.legalDoc ?? (next.view === "legal" ? legalDoc : "terms"),
      };
      const changingTopView = resolved.view !== view;
      setView(resolved.view);
      if (resolved.vaultId !== vaultId) {
        setActiveVaultId(resolved.vaultId);
        setVaultId(resolved.vaultId);
      }
      if (resolved.view === "vaults") setVaultTab(resolved.vaultTab);
      if (resolved.view === "docs") setDocChapter(resolved.docChapter);
      if (resolved.view === "legal") setLegalDoc(resolved.legalDoc);

      if (typeof window !== "undefined") {
        const targetPath = buildPath(resolved) + window.location.search;
        const currentPath = window.location.pathname + window.location.search;
        if (targetPath !== currentPath) {
          if (replace) {
            window.history.replaceState(resolved, "", targetPath);
          } else {
            window.history.pushState(resolved, "", targetPath);
          }
        }
        document.title = routeTitle(resolved);
      }
      if (changingTopView) {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
      setMobileNavOpen(false);
    },
    [view, vaultId, vaultTab, docChapter, legalDoc]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.title = routeTitle({ view, vaultId, vaultTab, docChapter, legalDoc });
  }, [view, vaultId, vaultTab, docChapter, legalDoc]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parsePathname(window.location.pathname);
      setView(parsed.view);
      setActiveVaultId(parsed.vaultId);
      setVaultId(parsed.vaultId);
      setVaultTab(parsed.vaultTab);
      setDocChapter(parsed.docChapter);
      setLegalDoc(parsed.legalDoc);
      document.title = routeTitle(parsed);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  const commandItems: CommandItem[] = [
      {
        id: "act-deposit",
        group: "Actions",
        label: `Deposit ${activeVault.assetSymbol}`,
        hint: "Vault",
        keywords: "earn yield supply",
        onSelect: () => {
          setTab("deposit");
          navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
        },
      },
      {
        id: "act-withdraw",
        group: "Actions",
        label: `Withdraw ${activeVault.shareSymbol}`,
        hint: "Vault",
        keywords: "redeem exit",
        onSelect: () => {
          setTab("withdraw");
          navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
        },
      },
      {
        id: "act-transfer",
        group: "Actions",
        label: `Transfer ${activeVault.shareSymbol}`,
        hint: "SEP-41",
        keywords: "send",
        onSelect: () => {
          setTab("transfer");
          navigateTo({ view: "vaults", vaultId, vaultTab: "overview" });
        },
      },
      ...VAULT_LIST.map((v) => ({
        id: `vault-${v.id}`,
        group: "Vault Tabs" as const,
        label: `${v.vaultName} (${v.shareSymbol})`,
        hint: `/vaults/${v.id}`,
        keywords: `${v.assetSymbol} ${v.shareSymbol}`,
        onSelect: () => navigateTo({ view: "vaults", vaultId: v.id, vaultTab: "overview" }),
      })),
      {
        id: "act-partner",
        group: "Actions",
        label: "Embed Partner Widget",
        hint: "SDK",
        keywords: "iframe partner sdk cap84",
        onSelect: () => openDocs("sdk-widget"),
      },
      {
        id: "act-theme",
        group: "Actions",
        label: "Toggle Color Theme",
        hint: theme === "dark" ? "Light" : "Dark",
        keywords: "dark light mode",
        onSelect: () => toggleThemeWithTransition(),
      },
      ...(["USD", "IDR", "EUR", "GBP", "JPY", "SGD"] as const).map((code) => ({
        id: `cur-${code}`,
        group: "Actions" as const,
        label: `Display Currency: ${code}`,
        hint: currency === code ? "Active" : "FX",
        keywords: `currency fiat ${code}`,
        onSelect: () => setCurrency(code),
      })),
      {
        id: "tab-overview",
        group: "Vault Tabs",
        label: "Vault Overview",
        hint: "/vaults/usdc",
        onSelect: () => navigateTo({ view: "vaults", vaultTab: "overview" }),
      },
      {
        id: "tab-breakdown",
        group: "Vault Tabs",
        label: "Venue Breakdown",
        hint: "/vaults/breakdown",
        onSelect: () => navigateTo({ view: "vaults", vaultTab: "breakdown" }),
      },
      {
        id: "tab-position",
        group: "Vault Tabs",
        label: "Performance & P&L",
        hint: "/vaults/position",
        keywords: "benchmark chart share price",
        onSelect: () => navigateTo({ view: "vaults", vaultTab: "position" }),
      },
      {
        id: "tab-rebalancing",
        group: "Vault Tabs",
        label: "Rebalancing Guardrails",
        hint: "/vaults/rebalancing",
        onSelect: () => navigateTo({ view: "vaults", vaultTab: "rebalancing" }),
      },
      {
        id: "tab-activity",
        group: "Vault Tabs",
        label: "On-Chain Activity",
        hint: "/vaults/activity",
        onSelect: () => navigateTo({ view: "vaults", vaultTab: "activity" }),
      },
      {
        id: "page-home",
        group: "Pages",
        label: "Home",
        hint: "/",
        onSelect: () => navigateTo({ view: "overview" }),
      },
      {
        id: "page-risk",
        group: "Pages",
        label: "Risk & Protocol 30",
        hint: "/risk",
        keywords: "x402 cap84 cap87",
        onSelect: () => navigateTo({ view: "risk" }),
      },
      {
        id: "page-docs",
        group: "Pages",
        label: "Documentation",
        hint: "/docs",
        onSelect: () => openDocs("overview"),
      },
      {
        id: "page-ops",
        group: "Pages",
        label: "Operator Console",
        hint: "/ops",
        keywords: "guardian curator allocator",
        onSelect: () => navigateTo({ view: "ops" }),
      },
      {
        id: "page-verify",
        group: "Pages",
        label: "Verify Official Channels",
        hint: "/verify",
        onSelect: () => openLegal("verify"),
      },
    ];

  function jumpToSection(id: string) {
    if (view !== "overview") {
      navigateTo({ view: "overview" });
      setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
      }, 120);
    } else {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
    }
  }

  function openDocs(chapter: DocChapterId = "overview") {
    navigateTo({ view: "docs", docChapter: chapter });
  }

  function openLegal(doc: LegalDocId = "terms") {
    navigateTo({ view: "legal", legalDoc: doc });
  }

  function enterVaults(targetTab: VaultTabId = vaultTab) {
    navigateTo({ view: "vaults", vaultTab: targetTab });
  }

  function requestConnect() {
    void handleConnect();
  }

  function handleAcceptTerms() {
    localStorage.setItem(TERMS_STORAGE_KEY, LEGAL_VERSION);
    setTermsAccepted(true);
    setTermsModalOpen(false);
    const next = pendingAfterTerms;
    setPendingAfterTerms(null);
    if (next === "vaults") {
      navigateTo({ view: "vaults", vaultTab });
    } else if (next === "connect") {
      void handleConnect();
    }
  }

  function handleCookieChoice(choice: "all" | "essential") {
    localStorage.setItem(COOKIE_STORAGE_KEY, choice);
    setCookieConsent(choice);
  }

  function handleResetConsent() {
    localStorage.removeItem(TERMS_STORAGE_KEY);
    localStorage.removeItem(COOKIE_STORAGE_KEY);
    setTermsAccepted(false);
    setCookieConsent(null);
  }

  const explorerContractBase = NETWORK_CONFIG[network].explorerContractBase;
  const explorerTxBase = NETWORK_CONFIG[network].explorerTxBase;
  const { scrollYProgress } = useScroll();
  const smoothProgress = useSpring(scrollYProgress, {
    stiffness: 260,
    damping: 34,
    restDelta: 0.001,
  });

  function toggleThemeWithTransition() {
    const next = theme === "light" ? "dark" : "light";
    const doc = document as Document & {
      startViewTransition?: (cb: () => void) => { ready: Promise<void> };
    };
    if (typeof doc.startViewTransition === "function") {
      // A resize skips the animation and rejects this promise. The theme still changes.
      doc.startViewTransition(() => setTheme(next)).ready.catch(() => {});
    } else {
      setTheme(next);
    }
  }

  if (isEmbedMode) {
    return (
      <SkulletProvider mode={theme} theme={VANE_SKULLET_THEME} reveal="smart">
      <MotionConfig reducedMotion="user">
        <TooltipProvider>
          <div className="min-h-screen bg-[var(--bg)] p-3 text-[var(--fg)] sm:p-4">
            <div className="mx-auto max-w-[440px] space-y-3">
              <div className="flex items-center justify-between px-1">
                <div className="flex items-center gap-2">
                  <VaneLogo className="h-4 w-4" />
                  <span className="font-display text-sm font-semibold tracking-tight">
                    {activeVault.vaultName}
                  </span>
                  {partnerId > 0 && (
                    <span className="rounded bg-[var(--surface-subtle)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                      Partner #{partnerId}
                    </span>
                  )}
                </div>
                <a
                  href={`https://vane.aethereal.top/vaults/${activeVault.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-mono text-[11px] text-[var(--muted)] hover:text-[var(--fg)]"
                >
                  {weightedApyBps > 0 ? `${(weightedApyBps / 100).toFixed(2)}% APY` : "Open Vane"}
                </a>
              </div>

              <VaultActionPanel
                network={network}
                activeVault={activeVault}
                vault={vault}
                blendedApyBps={weightedApyBps}
                walletAddr={walletAddr}
                userShares={userShares}
                userAssetBal={userAssetBal}
                pendingRedeem={userPendingRedeem}
                tab={tab}
                setTab={setTab}
                amountInput={amountInput}
                setAmountInput={(v) => setAmountInput(v.replace(/-/g, ""))}
                transferTo={transferTo}
                setTransferTo={setTransferTo}
                submitting={submitting}
                loading={loading}
                userLoading={userVaultLoading}
                errorMsg={errorMsg}
                onSync={() => {
                  void loadSnapshot();
                  void loadActivity();
                }}
                onSubmit={(opts) => void handleSubmitAction(opts)}
                onZapSubmit={handleZapDeposit}
                onRequestRedeem={() => void handleRequestRedeem()}
                onFulfillRedeem={
                  walletAddr && allocatorAddr === walletAddr
                    ? () => void handleFulfillRedeem()
                    : undefined
                }
                onCancelRedeem={() => void handleCancelRedeem()}
                onTransferShares={(opts) => void handleTransferShares(opts)}
                onHarvest={() => void handleHarvest()}
                slippageBps={slippageBps}
                setSlippageBps={setSlippageBps}
                withdrawUnit={withdrawUnit}
                setWithdrawUnit={setWithdrawUnit}
                partnerId={partnerId}
                onConnect={requestConnect}
                walletNetworkMismatch={walletNetworkMismatch}
                walletNetworkName={walletNetworkName}
                prefillSignal={agentPrefill}
                onFundTestnet={handleFundTestnet}
                hideBalances={hideBalances}
                instantFreeLiquidityUsd={(vault?.totalAssets ?? 0) / 10_000_000}
                venues={venues}
              />
            </div>

            <ToastStack
              toasts={toasts}
              explorerTxBase={explorerTxBase}
              onDismiss={dismissToast}
            />

            <TermsAcceptanceModal
              open={termsModalOpen}
              onOpenChange={setTermsModalOpen}
              onAccept={handleAcceptTerms}
              onOpenLegalDoc={(doc) => openLegal(doc)}
            />
          </div>
        </TooltipProvider>
      </MotionConfig>
      </SkulletProvider>
    );
  }

  return (
    <SkulletProvider mode={theme} theme={VANE_SKULLET_THEME} reveal="smart">
    <MotionConfig reducedMotion="user">
    <TooltipProvider>
      <div className="min-h-screen bg-[var(--bg)] text-[var(--fg)]">
          {/* Sticky Top Navbar */}
          <header className="sticky top-0 z-50 border-b border-[var(--border)] bg-[var(--bg)]/92 backdrop-blur-md">
            <motion.div
              style={{ scaleX: smoothProgress, transformOrigin: "0% 50%" }}
              className="pointer-events-none absolute top-0 left-0 right-0 h-[2px] bg-[var(--accent)]"
              aria-hidden="true"
            />
            <div className="mx-auto flex h-16 max-w-[1200px] items-center justify-between gap-4 px-4 sm:px-6">
              <div className="flex items-center gap-8">
                <button
                  type="button"
                  onClick={() => navigateTo({ view: "overview" })}
                  className="flex items-center gap-2.5 text-left"
                >
                  <VaneLogo className="h-6 w-6" />
                  <span className="font-display text-xl font-semibold tracking-tight text-[var(--fg)]">
                    Vane
                  </span>
                </button>

                <nav className="hidden items-center gap-6 text-[15px] md:flex">
                  <button
                    type="button"
                    onClick={() => enterVaults()}
                    className={`relative py-1 transition-colors ${
                      view === "vaults"
                        ? "font-semibold text-[var(--accent)]"
                        : "text-[var(--fg-body)] hover:text-[var(--fg)]"
                    }`}
                  >
                    Vaults
                    {view === "vaults" && (
                      <motion.span
                        layoutId="vane-nav-indicator"
                        transition={SPRING_SWAP}
                        className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => navigateTo({ view: "risk" })}
                    className={`relative py-1 transition-colors ${
                      view === "risk"
                        ? "font-semibold text-[var(--accent)]"
                        : "text-[var(--fg-body)] hover:text-[var(--fg)]"
                    }`}
                  >
                    Risk
                    {view === "risk" && (
                      <motion.span
                        layoutId="vane-nav-indicator"
                        transition={SPRING_SWAP}
                        className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                      />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => openDocs("overview")}
                    className={`relative py-1 transition-colors ${
                      view === "docs"
                        ? "font-semibold text-[var(--accent)]"
                        : "text-[var(--fg-body)] hover:text-[var(--fg)]"
                    }`}
                  >
                    Docs
                    {view === "docs" && (
                      <motion.span
                        layoutId="vane-nav-indicator"
                        transition={SPRING_SWAP}
                        className="absolute inset-x-0 -bottom-0.5 h-0.5 bg-[var(--accent)]"
                      />
                    )}
                  </button>
                </nav>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setCmdOpen(true)}
                  aria-label="Open command palette"
                  className="hidden h-9 items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs text-[var(--muted)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--fg)] md:inline-flex"
                >
                  <Search className="h-3.5 w-3.5" />
                  <span>Search</span>
                  <kbd className="rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 font-mono text-[10px]">
                    ⌘K
                  </kbd>
                </button>

                <button
                  type="button"
                  onClick={() => setAgentOpen(true)}
                  aria-label="Ask V"
                  className="hidden h-9 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-medium text-[var(--fg)] transition-colors hover:border-[var(--accent)] sm:inline-flex"
                >
                  <AgentLogo />
                  <span>Ask V</span>
                </button>

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Toggle color theme"
                  onClick={toggleThemeWithTransition}
                  className="hidden rounded-lg sm:inline-flex"
                >
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.span
                      key={theme}
                      initial={{ opacity: 0, rotate: -20, scale: 0.8 }}
                      animate={{ opacity: 1, rotate: 0, scale: 1 }}
                      exit={{ opacity: 0, rotate: 20, scale: 0.8 }}
                      transition={{ duration: 0.16 }}
                      className="inline-flex"
                    >
                      {theme === "light" ? (
                        <Moon className="h-4 w-4" />
                      ) : (
                        <Sun className="h-4 w-4" />
                      )}
                    </motion.span>
                  </AnimatePresence>
                </Button>

                <SettingsPopover
                  hideBalances={hideBalances}
                  onToggleHideBalances={() => setHideBalances((v) => !v)}
                  compactNumbers={compactNumbers}
                  onToggleCompactNumbers={() => setCompactNumbers((v) => !v)}
                  currency={currency}
                  onChangeCurrency={setCurrency}
                  allCurrencies={allCurrencies}
                  fxRates={fxRates}
                />

                <WalletMenu
                  walletAddr={walletAddr}
                  network={network}
                  activeVault={activeVault}
                  userAssetBal={userAssetBal}
                  userShares={userShares}
                  userLoading={userVaultLoading}
                  sharePrice={vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                  onConnect={requestConnect}
                  onDisconnect={handleDisconnectWallet}
                  hideBalances={hideBalances}
                />

                {view !== "vaults" && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => enterVaults()}
                    className="hidden sm:inline-flex"
                  >
                    Launch App
                  </Button>
                )}

                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Toggle navigation menu"
                  aria-expanded={mobileNavOpen}
                  onClick={() => setMobileNavOpen((v) => !v)}
                  className="rounded-lg md:hidden"
                >
                  {mobileNavOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
                </Button>
              </div>
            </div>

            <AnimatePresence initial={false}>
              {mobileNavOpen && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden border-t border-[var(--border)] bg-[var(--bg)] md:hidden"
                >
                  <div className="mx-auto max-w-[1200px] space-y-3 px-4 py-4">
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          { label: "Overview", action: () => navigateTo({ view: "overview" }), active: view === "overview" },
                          { label: "Vaults", action: () => enterVaults(), active: view === "vaults" },
                          { label: "Risk", action: () => navigateTo({ view: "risk" }), active: view === "risk" },
                          { label: "Docs", action: () => openDocs("overview"), active: view === "docs" },
                          { label: "Ops", action: () => navigateTo({ view: "ops" }), active: view === "ops" },
                          { label: "Legal", action: () => openLegal("terms"), active: view === "legal" },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={item.action}
                          className={`rounded-xl border px-3.5 py-2.5 text-left text-sm font-medium transition-colors ${
                            item.active
                              ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--fg)]"
                              : "border-[var(--border)] bg-[var(--surface)]/50 text-[var(--fg-body)]"
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center justify-between pt-1">
                      <Button type="button" variant="outline" size="sm" onClick={toggleThemeWithTransition}>
                        {theme === "light" ? "Dark theme" : "Light theme"}
                      </Button>
                      {view !== "vaults" && (
                        <Button type="button" size="sm" onClick={() => enterVaults()}>
                          Launch App
                        </Button>
                      )}
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </header>

          <AnimatePresence>
            {vault?.paused && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                className="overflow-hidden border-b border-[var(--danger)]/30 bg-[var(--danger-soft)]"
              >
                <div className="mx-auto flex max-w-[1200px] items-center gap-2 px-4 py-2.5 text-xs font-medium text-[var(--danger)] sm:px-6">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    Guardian Circuit Breaker Active: New deposits are temporarily paused while withdrawals remain governed on-chain.
                  </span>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={view}
              initial={{ opacity: 0, y: 10, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
            {view === "not-found" ? (
              <main className="mx-auto max-w-[640px] px-4 py-24 text-center sm:px-6">
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 space-y-4">
                  <div className="font-mono text-xs font-semibold text-[var(--accent)]">404</div>
                  <h1 className="text-2xl font-semibold text-[var(--fg)]">Page not found</h1>
                  <p className="text-sm text-[var(--fg-body)]">
                    This page does not exist. Go back to the overview or open the vaults.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                    <Button type="button" variant="outline" onClick={() => navigateTo({ view: "overview" })}>
                      Back to Overview
                    </Button>
                    <Button type="button" onClick={() => enterVaults()}>
                      Open Vaults
                    </Button>
                  </div>
                </div>
              </main>
            ) : view === "overview" ? (
              <main>
                {/* 1. HERO */}
                <section className="mx-auto max-w-[1200px] px-4 pt-8 pb-10 sm:px-6">
                  <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                    <div className="space-y-6 lg:col-span-5">
                      <div>
                        <h1 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-[var(--fg)] sm:text-[46px]">
                          Good yield, without the homework.
                        </h1>
                        <p className="mt-3 text-sm leading-relaxed text-[var(--fg-body)] sm:text-base">
                          Deposit once. Vane compares the pools, moves your money when another is clearly better, and tests the exit before funding any of them.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {VAULT_LIST.map((v) => {
                          const isSelected = v.id === vaultId;
                          return (
                            <button
                              key={v.id}
                              type="button"
                              onClick={() => {
                                activeVaultIdRef.current = v.id;
                                setActiveVaultId(v.id);
                                setVaultId(v.id);
                                const cached = readCachedSnapshot(v.id);
                                if (cached) {
                                  setVault(cached.vault);
                                  setVenues(cached.venues);
                                  setLoading(false);
                                }
                              }}
                              className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                                isSelected
                                  ? "border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--fg)]"
                                  : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--fg)]"
                              }`}
                            >
                              <span>{v.shareSymbol}</span>
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap items-center gap-2.5">
                        <Button
                          type="button"
                          size="lg"
                          onClick={() => enterVaults()}
                          className="transition-transform active:scale-[0.98]"
                        >
                          Launch App
                          <ArrowRight className="h-4 w-4" />
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="lg"
                          onClick={() => openDocs("overview")}
                          className="transition-transform active:scale-[0.98]"
                        >
                          Read Docs
                        </Button>
                      </div>

                      {/* 3 Clean Inline Metrics */}
                      <div className="grid grid-cols-3 divide-x divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] font-mono tabular-nums">
                        <div className="min-w-0 px-2.5 py-3 sm:p-4">
                          <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">Est. Net APY</div>
                          <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--accent)]">
                            <Skeleton loading={loading && !vault}>
                              {loading && !vault ? (
                                <span>...</span>
                              ) : (
                                <NumberTicker
                                  value={weightedApyBps / 100}
                                  decimals={2}
                                  suffix="%"
                                  startOnView={false}
                                />
                              )}
                            </Skeleton>
                          </div>
                        </div>
                        <div className="min-w-0 px-2.5 py-3 sm:p-4">
                          <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">TVL</div>
                          <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--fg)]">
                            <Skeleton loading={loading && !vault}>
                              {loading && !vault ? (
                                <span>...</span>
                              ) : vault && currency === "USD" ? (
                                <NumberTicker
                                  value={vault.totalAssets / 10_000_000}
                                  decimals={2}
                                  prefix={activeVault.unitPrefix}
                                  suffix={activeVault.unitPrefix ? "" : ` ${activeVault.assetSymbol}`}
                                  locale="en-US"
                                  startOnView={false}
                                />
                              ) : vault ? (
                                formatVaultAmount(vault.totalAssets, {
                                  unitPrefix: activeVault.unitPrefix,
                                  assetSymbol: activeVault.assetSymbol,
                                  compact: compactNumbers,
                                })
                              ) : (
                                formatVaultAmount(0, {
                                  unitPrefix: activeVault.unitPrefix,
                                  assetSymbol: activeVault.assetSymbol,
                                })
                              )}
                            </Skeleton>
                          </div>
                        </div>
                        <div className="min-w-0 px-2.5 py-3 sm:p-4">
                          <div className="truncate text-[10px] sm:text-[11px] text-[var(--muted)]">Active Venues</div>
                          <div className="mt-1 whitespace-nowrap text-sm sm:text-lg font-semibold text-[var(--fg)]">
                            <Skeleton loading={loading && venues.length === 0}>
                              {loading && venues.length === 0 ? (
                                <span>4</span>
                              ) : (
                                (() => {
                                  const activeCount = venues.filter((v) => v.status === "Active").length;
                                  return activeCount < venues.length
                                    ? `${activeCount}/${venues.length}`
                                    : String(venues.length);
                                })()
                              )}
                            </Skeleton>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <HeroCircuitSvg
                        venues={venues}
                        activeVault={activeVault}
                        totalAssets={vault?.totalAssets ?? 1}
                        idlePct={
                          vault && vault.totalAssets > 0
                            ? (vault.idleAssets / vault.totalAssets) * 100
                            : (vault?.idleBufferBps ?? 0) / 100
                        }
                      />
                    </div>
                  </div>
                </section>

                {/* 2. YIELD SIMULATOR & LIVE ALLOCATION */}
                <ScrollReveal y={10} blur={3} duration={0.32} amount={0.04}>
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
                </ScrollReveal>

                {/* 3. SECURITY BAND */}
                <ScrollReveal y={10} blur={3} duration={0.32} amount={0.04}>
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
                          onValueChange={(v) =>
                            setSecurityView(v as "exit" | "firewall" | "hwm")
                          }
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
                        const positiveCaps = venues
                          .map((v) => v.maxAllocationBps / 100)
                          .filter((c) => c > 0);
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
                        <div
                          key={pt.title}
                          className="border-t border-[var(--band-line)] pt-4"
                        >
                          <div className="text-sm font-medium text-[#EFEBE5]">
                            {pt.title}
                          </div>
                          <div className="mt-1 font-mono text-xs text-[#ABA398]">
                            {pt.sub}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                </section>
                </ScrollReveal>

                {/* 4. MINIMAL FAQ */}
                <ScrollReveal y={10} blur={3} duration={0.32} amount={0.04}>
                <FaqSection
                  vault={vault}
                  venues={venues}
                  onOpenDocs={(ch) => openDocs(ch ?? "overview")}
                />
                </ScrollReveal>
              </main>
            ) : view === "risk" ? (
              <main className="animate-panel-enter mx-auto max-w-[1200px] px-4 py-10 sm:px-6 space-y-10">
                <div>
                  <h1 className="text-3xl font-semibold tracking-tight text-[var(--fg)]">
                    Risk and exposure
                  </h1>
                  <p className="mt-1 text-sm text-[var(--fg-body)]">
                    See how each pool is graded, where safety limits sit, and what protects your balance.
                  </p>
                </div>

                <RiskGraphPanel
                  venues={venues}
                  vault={vault}
                  latestTxHash={txHash}
                  walletAddr={walletAddr}
                  onConnect={() => void handleConnect()}
                />

                <div className="on-dark rounded-[20px] border border-[var(--band-line)] bg-[#141311] p-5 text-[var(--fg)] sm:p-6">
                  <ExitReportPanel vaultId={activeVault.id} venues={venues} />
                </div>

                <VenueRiskTable
                  activeVault={activeVault}
                  vault={vault}
                  venues={venues}
                  explorerContractBase={explorerContractBase}
                />
              </main>
            ) : view === "docs" ? (
              <DocsPortal
                activeChapter={docChapter}
                onSelectChapter={(ch) => navigateTo({ view: "docs", docChapter: ch })}
                network={network}
                vault={vault}
                venues={venues}
                blendedApyBps={weightedApyBps}
                copiedId={copiedId}
                onCopy={handleCopy}
                onOpenVaults={() => enterVaults()}
                onBackOverview={() => navigateTo({ view: "overview" })}
                onOpenLegal={(doc) => openLegal(doc)}
              />
            ) : view === "legal" ? (
              <LegalPortal
                activeDoc={legalDoc}
                onSelectDoc={(doc) => navigateTo({ view: "legal", legalDoc: doc })}
                onBack={() => navigateTo({ view: "overview" })}
                termsAccepted={termsAccepted}
                cookieConsent={cookieConsent}
                onResetConsent={handleResetConsent}
                initialVerifyInput={verifyContractPrefill}
              />
            ) : view === "ops" ? (
              <OpsConsole
                key={vaultId}
                vaultId={vaultId}
                network={network}
                vault={vault}
                venues={venues}
                walletAddr={walletAddr}
                onConnect={requestConnect}
                onRefresh={async () => {
                  await loadSnapshot();
                  await loadActivity();
                }}
              />
            ) : (
              <VaultsDashboard
                network={network}
                activeVault={activeVault}
                allVaultSummaries={allVaultSummaries}
                onSelectVault={(id) => navigateTo({ view: "vaults", vaultId: id, vaultTab })}
                vault={vault}
                venues={venues}
                blendedApyBps={weightedApyBps}
                walletAddr={walletAddr}
                userShares={userShares}
                userAssetBal={userAssetBal}
                pendingRedeem={userPendingRedeem}
                copiedId={copiedId}
                onCopy={handleCopy}
                tab={tab}
                setTab={setTab}
                amountInput={amountInput}
                setAmountInput={(v) => setAmountInput(v.replace(/-/g, ""))}
                transferTo={transferTo}
                setTransferTo={setTransferTo}
                submitting={submitting}
                loading={loading}
                userLoading={userVaultLoading}
                summariesLoading={summariesLoading}
                historyLoading={historyLoading}
                errorMsg={errorMsg}
                explorerContractBase={explorerContractBase}
                explorerTxBase={explorerTxBase}
                onSync={() => {
                  void loadSnapshot();
                  void loadActivity();
                }}
                onSubmit={(opts) => void handleSubmitAction(opts)}
                onZapSubmit={handleZapDeposit}
                onRequestRedeem={() => void handleRequestRedeem()}
                onFulfillRedeem={
                  walletAddr && allocatorAddr === walletAddr
                    ? () => void handleFulfillRedeem()
                    : undefined
                }
                onCancelRedeem={() => void handleCancelRedeem()}
                onTransferShares={(opts) => void handleTransferShares(opts)}
                onHarvest={() => void handleHarvest()}
                activityEvents={activityEvents}
                activityLoading={activityLoading}
                onRefreshActivity={() => void loadActivity()}
                userCostBasisUsd={userCostBasisUsd}
                historyPoints={historyPoints}
                historyDays={historyDays}
                onSelectHistoryDays={setHistoryDays}
                slippageBps={slippageBps}
                setSlippageBps={setSlippageBps}
                withdrawUnit={withdrawUnit}
                setWithdrawUnit={setWithdrawUnit}
                partnerId={partnerId}
                onConnect={requestConnect}
                walletNetworkMismatch={walletNetworkMismatch}
                walletNetworkName={walletNetworkName}
                prefillSignal={agentPrefill}
                onFundTestnet={handleFundTestnet}
                hideBalances={hideBalances}
                compactNumbers={compactNumbers}
                onOpenDocs={(ch) => openDocs(ch)}
                activeTab={vaultTab}
                onSelectTab={(t) => navigateTo({ view: "vaults", vaultTab: t })}
              />
            )}
            </motion.div>
          </AnimatePresence>

          <ToastStack
            toasts={toasts}
            explorerTxBase={explorerTxBase}
            onDismiss={dismissToast}
          />

          <SiteFooter
            network={network}
            onNavigateView={(v) => navigateTo({ view: v })}
            onOpenDocs={(ch) => openDocs(ch)}
            onOpenLegal={(doc) => openLegal(doc)}
            onJumpSection={jumpToSection}
          />

          <CookieConsentBar
            visible={false}
            onAcceptAll={() => handleCookieChoice("all")}
            onEssentialOnly={() => handleCookieChoice("essential")}
            onOpenPrivacy={() => openLegal("privacy")}
          />

          <TermsAcceptanceModal
            open={termsModalOpen}
            onOpenChange={setTermsModalOpen}
            onAccept={handleAcceptTerms}
            onOpenLegalDoc={(doc) => openLegal(doc)}
          />

          <CommandPalette
            open={cmdOpen}
            onOpenChange={setCmdOpen}
            items={commandItems}
          />

          {!isEmbedMode && !agentOpen && (
            <button
              type="button"
              onClick={() => setAgentOpen(true)}
              aria-label="Ask V floating button"
              className="fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface)] p-3 text-xs font-semibold text-[var(--fg)] shadow-lg sm:px-3.5 sm:py-2.5 transition-colors hover:border-[var(--accent)]"
            >
              <AgentLogo className="h-5 w-5" />
              <span className="hidden sm:inline">Ask V</span>
            </button>
          )}

          <VaneAgentDrawer
            open={agentOpen}
            onClose={() => setAgentOpen(false)}
            activeVaultId={vaultId}
            walletAddr={walletAddr}
            clientSnapshot={(() => {
              const vaults: AgentClientSnapshot["vaults"] = {};
              for (const id of ["xlm", "usdc", "eur"] as VaultId[]) {
                const u = userVaultMap[id];
                if (!u) continue; // Not read yet, which is not the same as empty.
                const sum = allVaultSummaries.find((s) => s.id === id);
                const fallbackPrice =
                  id === vaultId && vault && vault.sharePrice > 0
                    ? vault.sharePrice / 10_000_000
                    : 1;
                const sharePrice =
                  sum && sum.sharePrice > 0 ? sum.sharePrice / 10_000_000 : fallbackPrice;
                const apyPct = sum ? sum.blendedApyBps / 100 : 0;
                const shares = u?.vaultShares ?? 0;
                const currentValue = (shares / 10_000_000) * sharePrice;
                const costBasis = u?.costBasisUsd ?? null;
                vaults[id] = {
                  shares,
                  assetBalance: u?.assetBalance ?? 0,
                  currentValue,
                  costBasis,
                  netProfit: costBasis !== null ? currentValue - costBasis : null,
                  pendingRedeem: u?.pendingRedeem ?? 0,
                  sharePrice,
                  apyPct,
                };
              }
              return {
                activeVaultId: vaultId,
                activeTab: tab,
                walletAddr,
                currency,
                theme,
                hideBalances,
                vaults,
              };
            })()}
            onExecuteAction={(action) => {
              if (action.kind === "connect_wallet") {
                requestConnect();
                return;
              }
              if (action.kind === "disconnect_wallet") {
                handleDisconnectWallet();
                setAgentOpen(false);
                return;
              }
              if (action.kind === "set_currency" && action.currency) {
                setCurrency(action.currency);
                pushToast({
                  status: "success",
                  title: `Currency switched to ${action.currency}`,
                }, 2500);
                return;
              }
              if (action.kind === "set_theme" && action.theme) {
                setTheme(action.theme);
                pushToast({
                  status: "success",
                  title: `Switched to ${action.theme} mode`,
                }, 2500);
                return;
              }
              if (action.kind === "set_slippage" && typeof action.slippageBps === "number") {
                setSlippageBps(action.slippageBps);
                pushToast({
                  status: "success",
                  title: `Slippage set to ${(action.slippageBps / 100).toFixed(2)}%`,
                }, 2500);
                return;
              }
              if (action.kind === "toggle_hide_balances") {
                setHideBalances((prev) => !prev);
                return;
              }
              if (action.kind === "toggle_compact_numbers") {
                setCompactNumbers((prev) => !prev);
                pushToast({ status: "success", title: "Toggled compact number format" }, 2200);
                return;
              }
              if (action.kind === "execute_harvest") {
                if (action.vaultId && action.vaultId !== vaultId) {
                  navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                }
                setAgentOpen(false);
                void handleHarvest(action.vaultId);
                return;
              }
              if (action.kind === "claim_faucet") {
                setAgentOpen(false);
                void handleFundTestnet();
                return;
              }
              if (action.kind === "request_redeem") {
                if (!action.amount) return;
                if (action.vaultId && action.vaultId !== vaultId) {
                  navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                }
                setAgentOpen(false);
                void handleRequestRedeem({ shares: action.amount, vaultId: action.vaultId ?? vaultId });
                return;
              }
              if (action.kind === "cancel_redeem") {
                if (action.vaultId && action.vaultId !== vaultId) {
                  navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                }
                setAgentOpen(false);
                void handleCancelRedeem(action.vaultId);
                return;
              }
              if (action.kind === "open_risk") {
                navigateTo({ view: "risk" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_docs") {
                openDocs(action.docChapter ?? "api");
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_ops") {
                navigateTo({ view: "ops" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_legal") {
                if (action.contractId) setVerifyContractPrefill(action.contractId);
                openLegal(action.legalDoc ?? "terms");
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_verify") {
                if (action.contractId) setVerifyContractPrefill(action.contractId);
                openLegal("verify");
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_home_section" && action.sectionId) {
                jumpToSection(action.sectionId);
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_home") {
                navigateTo({ view: "overview" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_vault_tab") {
                navigateTo({
                  view: "vaults",
                  vaultId: action.vaultId ?? vaultId,
                  vaultTab: action.vaultTab ?? "overview",
                });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "open_vault" && action.vaultId) {
                navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "prefill_deposit" && action.vaultId) {
                setTab("deposit");
                if (action.amount) setAmountInput(action.amount);
                setAgentPrefill({
                  targetVault: action.vaultId,
                  tab: "deposit",
                  payAsset: action.payAsset ?? action.vaultId,
                  amount: action.amount,
                  percent: action.percent,
                  nonce: Date.now(),
                });
                navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "prefill_withdraw" && action.vaultId) {
                setTab("withdraw");
                if (action.amount) setAmountInput(action.amount);
                setAgentPrefill({
                  targetVault: action.vaultId,
                  tab: "withdraw",
                  amount: action.amount,
                  unit: action.unit,
                  percent: action.percent,
                  nonce: Date.now(),
                });
                navigateTo({ view: "vaults", vaultId: action.vaultId, vaultTab: "overview" });
                setAgentOpen(false);
                return;
              }
              if (action.kind === "prefill_transfer") {
                const targetV = action.vaultId ?? vaultId;
                setTab("transfer");
                if (action.amount) setAmountInput(action.amount);
                if (action.recipient) setTransferTo(action.recipient);
                setAgentPrefill({
                  targetVault: targetV,
                  tab: "transfer",
                  amount: action.amount,
                  percent: action.percent,
                  nonce: Date.now(),
                });
                navigateTo({ view: "vaults", vaultId: targetV, vaultTab: "overview" });
                setAgentOpen(false);
              }
            }}
          />
        </div>
      </TooltipProvider>
    </MotionConfig>
    </SkulletProvider>
  );
}
