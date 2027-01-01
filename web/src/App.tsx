import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { forgetShapes } from "skullet";
import { SkulletProvider } from "skullet/react";
import { AlertTriangle } from "lucide-react";
import { AnimatePresence, MotionConfig, motion, useScroll, useSpring } from "motion/react";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import {
  COOKIE_STORAGE_KEY,
  CookieConsentBar,
  LEGAL_VERSION,
  TERMS_STORAGE_KEY,
  TermsAcceptanceModal,
} from "./components/ComplianceModals";
import { CommandPalette } from "./components/CommandPalette";
import { DocsPortal, type DocChapterId } from "./components/DocsPortal";
import { ExitReportPanel } from "./components/ExitReportPanel";
import { FaqSection } from "./components/FaqSection";
import { LegalPortal, type LegalDocId } from "./components/LegalPortal";
import { OpsConsole } from "./components/OpsConsole";
import { RiskGraphPanel } from "./components/RiskGraphPanel";
import { SiteFooter } from "./components/SiteFooter";
import { ToastStack, type ToastItem } from "./components/ToastStack";
import { VaultsDashboard } from "./components/VaultsDashboard";
import { VenueRiskTable } from "./components/VenueRiskTable";
import { AgentLogo } from "./components/AgentLogo";
import { VaneLogo } from "./components/VaneLogo";
import { VaneAgentDrawer } from "./components/VaneAgentDrawer";
import type { AgentClientSnapshot } from "./lib/agentAssist";
import { VaultActionPanel, type ActionTab } from "./components/VaultActionPanel";
import { Button } from "./components/ui/button";
import { TooltipProvider } from "./components/ui/tooltip";
import { NETWORK_CONFIG, VAULT_LIST, VAULTS, type NetworkMode, type VaultId } from "./lib/config";
import {
  fetchLiveFxRates,
  useDisplayCurrency,
} from "./lib/currency";
import { computeVaultNetApyBps, setLivePoolTvlMap, type VenueRiskInput } from "./lib/risk";
import {
  fetchVaultRoles,
  fetchAllVaultSummaries,
  fetchFastExposureSnapshot,
  fetchIndexerHistory,
  fetchLivePoolTvl,
  fetchUserBalances,
  fetchUserPosition,
  fetchVaultActivity,
  fetchVaultSnapshot,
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
import { createAgentActionHandler } from "./app/agentActions";
import { buildCommandItems } from "./app/commandItems";
import { createVaultTransactions } from "./app/vaultTransactions";
import { extractErrorMessage } from "./lib/utils";
import { SiteHeader } from "./app/SiteHeader";
import { HeroSection } from "./app/HeroSection";
import { SimulatorSection } from "./app/SimulatorSection";
import { SecuritySection } from "./app/SecuritySection";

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

  const {
    handleZapDeposit,
    handleSubmitAction,
    handleRequestRedeem,
    handleFulfillRedeem,
    handleCancelRedeem,
    handleTransferShares,
    handleHarvest,
    handleFundTestnet,
  } = createVaultTransactions({
    submittingRef,
    setSubmitting,
    updateToast,
    loadSnapshot,
    walletAddr,
    handleConnect,
    activeVault,
    setErrorMsg,
    setTxHash,
    pushToast,
    setAmountInput,
    loadActivity,
    amountInput,
    tab,
    userAssetBal,
    userShares,
    withdrawUnit,
    vault,
    slippageBps,
    partnerId,
    vaultId,
    userVaultMap,
    transferTo,
    network,
  });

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

  const commandItems = buildCommandItems({
    activeVault,
    setTab,
    navigateTo,
    vaultId,
    openDocs,
    theme,
    toggleThemeWithTransition,
    currency,
    setCurrency,
    openLegal,
  });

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

  const handleAgentAction = createAgentActionHandler({
    requestConnect,
    handleDisconnectWallet,
    setAgentOpen,
    setCurrency,
    pushToast,
    setTheme,
    setSlippageBps,
    setHideBalances,
    setCompactNumbers,
    vaultId,
    navigateTo,
    handleHarvest,
    handleFundTestnet,
    handleRequestRedeem,
    handleCancelRedeem,
    openDocs,
    setVerifyContractPrefill,
    openLegal,
    jumpToSection,
    setTab,
    setAmountInput,
    setAgentPrefill,
    setTransferTo,
  });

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
          <SiteHeader
            smoothProgress={smoothProgress}
            navigateTo={navigateTo}
            enterVaults={enterVaults}
            view={view}
            openDocs={openDocs}
            setCmdOpen={setCmdOpen}
            setAgentOpen={setAgentOpen}
            toggleThemeWithTransition={toggleThemeWithTransition}
            theme={theme}
            hideBalances={hideBalances}
            setHideBalances={setHideBalances}
            compactNumbers={compactNumbers}
            setCompactNumbers={setCompactNumbers}
            currency={currency}
            setCurrency={setCurrency}
            allCurrencies={allCurrencies}
            fxRates={fxRates}
            walletAddr={walletAddr}
            network={network}
            activeVault={activeVault}
            userAssetBal={userAssetBal}
            userShares={userShares}
            userVaultLoading={userVaultLoading}
            vault={vault}
            handleCopy={handleCopy}
            requestConnect={requestConnect}
            handleDisconnectWallet={handleDisconnectWallet}
            mobileNavOpen={mobileNavOpen}
            setMobileNavOpen={setMobileNavOpen}
            openLegal={openLegal}
          />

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
                <HeroSection
                  vaultId={vaultId}
                  activeVaultIdRef={activeVaultIdRef}
                  setVaultId={setVaultId}
                  setVault={setVault}
                  setVenues={setVenues}
                  setLoading={setLoading}
                  enterVaults={enterVaults}
                  openDocs={openDocs}
                  loading={loading}
                  vault={vault}
                  weightedApyBps={weightedApyBps}
                  currency={currency}
                  activeVault={activeVault}
                  compactNumbers={compactNumbers}
                  venues={venues}
                />

                {/* 2. YIELD SIMULATOR & LIVE ALLOCATION */}
                <ScrollReveal y={10} blur={3} duration={0.32} amount={0.04}>
                <SimulatorSection
                  activeVault={activeVault}
                  vault={vault}
                  venues={venues}
                  parsedSimAmount={parsedSimAmount}
                  simAmount={simAmount}
                  setSimAmount={setSimAmount}
                  weightedApyBps={weightedApyBps}
                  setAmountInput={setAmountInput}
                  setTab={setTab}
                  navigateTo={navigateTo}
                />
                </ScrollReveal>

                {/* 3. SECURITY BAND */}
                <ScrollReveal y={10} blur={3} duration={0.32} amount={0.04}>
                <SecuritySection
                  securityView={securityView}
                  setSecurityView={setSecurityView}
                  activeVault={activeVault}
                  venues={venues}
                  vault={vault}
                />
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
            onExecuteAction={handleAgentAction}
          />
        </div>
      </TooltipProvider>
    </MotionConfig>
    </SkulletProvider>
  );
}
