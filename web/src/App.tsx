import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, Moon, Sun } from "lucide-react";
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
import { DocsPortal, type DocChapterId } from "./components/DocsPortal";
import { FaqSection } from "./components/FaqSection";
import { LegalPortal, type LegalDocId } from "./components/LegalPortal";
import { OpsConsole } from "./components/OpsConsole";
import { RiskGraphPanel } from "./components/RiskGraphPanel";
import { SettingsPopover } from "./components/SettingsPopover";
import { SiteFooter } from "./components/SiteFooter";
import { HeroCircuitSvg } from "./components/SvgAnimations";
import { InteractiveSecurityPipeline } from "./components/VisualStages";
import { VaneLogo } from "./components/VaneLogo";
import type { ActionTab } from "./components/VaultActionPanel";
import { VaultsDashboard } from "./components/VaultsDashboard";
import { VenueRiskTable } from "./components/VenueRiskTable";
import { WalletMenu } from "./components/WalletMenu";
import { Button } from "./components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "./components/ui/tabs";
import { TooltipProvider } from "./components/ui/tooltip";
import {
  NETWORK_CONFIG,
  VANE_CONTRACTS,
  type NetworkMode,
} from "./lib/config";
import {
  formatApy,
  formatUsd,
  setLivePoolTvlMap,
  type VenueRiskInput,
} from "./lib/risk";
import {
  executeCancelRedeem,
  executeDepositWithPartner,
  executeFulfillRedeem,
  executeHarvest,
  executeRequestRedeem,
  executeTransferShares,
  executeWithdrawMin,
  fetchIndexerHistory,
  fetchLivePoolTvl,
  fetchUserBalances,
  fetchUserPosition,
  fetchVaultActivity,
  fetchVaultSnapshot,
  fundTestnetAccount,
  type IndexedHistoryPoint,
  type LiveVaultState,
  type VaultActivityEvent,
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
  getActiveWalletAddress,
} from "./lib/wallet";

export default function App() {
  const [initialRoute] = useState<ParsedRoute>(() =>
    typeof window !== "undefined"
      ? parsePathname(window.location.pathname)
      : { view: "overview", vaultTab: "overview", docChapter: "overview", legalDoc: "terms" }
  );
  const [view, setView] = useState<AppView>(initialRoute.view);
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
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    if (typeof window !== "undefined") {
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
  const [network, setNetwork] = useState<NetworkMode>("testnet");
  const [vault, setVault] = useState<LiveVaultState | null>(null);
  const [venues, setVenues] = useState<VenueRiskInput[]>([]);
  const [loading, setLoading] = useState(true);
  const [walletAddr, setWalletAddr] = useState<string>("");
  const [userShares, setUserShares] = useState<number>(0);
  const [userAssetBal, setUserAssetBal] = useState<number>(0);
  const [userPendingRedeem, setUserPendingRedeem] = useState<number>(0);
  const [userCostBasisUsd, setUserCostBasisUsd] = useState<number | null>(null);
  const [historyPoints, setHistoryPoints] = useState<IndexedHistoryPoint[] | null>(null);
  const [activityEvents, setActivityEvents] = useState<VaultActivityEvent[]>([]);
  const [activityLoading, setActivityLoading] = useState<boolean>(false);
  const [slippageBps, setSlippageBps] = useState<number>(50);
  const [partnerId] = useState<number>(() => {
    if (typeof window === "undefined") return 0;
    const raw = new URLSearchParams(window.location.search).get("partner");
    const n = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(n) && n > 0 ? n : 0;
  });

  const [simAmount, setSimAmount] = useState<string>("10000");
  const [securityView, setSecurityView] = useState<"firewall" | "hwm">("firewall");

  const [tab, setTab] = useState<ActionTab>("deposit");
  const [amountInput, setAmountInput] = useState<string>("100");
  const [transferTo, setTransferTo] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [txHash, setTxHash] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [copiedId, setCopiedId] = useState<string>("");
  const activeAddrRef = useRef<string>("");

  const resetUserState = useCallback(() => {
    setUserShares(0);
    setUserAssetBal(0);
    setUserPendingRedeem(0);
    setUserCostBasisUsd(null);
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
        const [bals, pos] = await Promise.all([
          fetchUserBalances(addr),
          fetchUserPosition(addr),
        ]);
        if (activeAddrRef.current !== addr) return;
        setUserShares(bals.vaultShares);
        setUserAssetBal(bals.assetBalance);
        setUserPendingRedeem(bals.pendingRedeem);
        setUserCostBasisUsd(pos ? pos.costBasisAssets / 10_000_000 : null);
      }
    },
    [network, resetUserState]
  );

  const handleDisconnectWallet = useCallback(() => {
    disconnectStellarWallet();
    activeAddrRef.current = "";
    setWalletAddr("");
    resetUserState();
  }, [resetUserState]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    localStorage.setItem("vane-theme", theme);
  }, [theme]);

  const loadActivity = useCallback(async () => {
    setActivityLoading(true);
    try {
      const evs = await fetchVaultActivity(network);
      setActivityEvents(evs);
    } finally {
      setActivityLoading(false);
    }
  }, [network]);

  const loadSnapshot = useCallback(async () => {
    setLoading(true);
    setErrorMsg("");
    try {
      const snap = await fetchVaultSnapshot(network);
      setVault(snap.vault);
      setVenues(snap.venues);
      if (walletAddr && network === "testnet") {
        const [bals, pos] = await Promise.all([
          fetchUserBalances(walletAddr),
          fetchUserPosition(walletAddr),
        ]);
        setUserShares(bals.vaultShares);
        setUserAssetBal(bals.assetBalance);
        setUserPendingRedeem(bals.pendingRedeem);
        setUserCostBasisUsd(pos ? pos.costBasisAssets / 10_000_000 : null);
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Failed to read Stellar RPC");
    } finally {
      setLoading(false);
    }
  }, [network, walletAddr]);

  useEffect(() => {
    void loadSnapshot();
    void loadActivity();
    void fetchIndexerHistory(30).then((pts) => setHistoryPoints(pts));
    void fetchLivePoolTvl().then((tvlMap) => {
      if (tvlMap) setLivePoolTvlMap(tvlMap);
    });
  }, [loadSnapshot, loadActivity]);

  const weightedApyBps = useMemo(() => {
    if (!vault || vault.totalAssets <= 0) return 0;
    let sum = 0;
    for (const v of venues) {
      if (v.status === "Active" || v.status === "WindDown") {
        sum += v.apyBps * v.realAssets;
      }
    }
    return Math.round(sum / vault.totalAssets);
  }, [vault, venues]);

  const parsedSimAmount = useMemo(() => {
    const n = parseFloat(simAmount);
    return Number.isFinite(n) && n > 0 ? n : 10000;
  }, [simAmount]);

  const projectedAnnualUsd = (parsedSimAmount * weightedApyBps) / 10_000;
  const projectedMonthlyUsd = projectedAnnualUsd / 12;

  async function handleConnect() {
    setErrorMsg("");
    try {
      const addr = await connectStellarWallet();
      await applyConnectedAddress(addr);
    } catch (e) {
      if (e instanceof Error && e.message !== "Wallet modal closed") {
        setErrorMsg(e instanceof Error ? e.message : "Wallet error");
      }
    }
  }

  async function handleSwitchWallet() {
    setErrorMsg("");
    try {
      const addr = await connectStellarWallet();
      await applyConnectedAddress(addr);
    } catch (e) {
      if (e instanceof Error && e.message !== "Wallet modal closed") {
        setErrorMsg(e instanceof Error ? e.message : "Wallet switch error");
      }
    }
  }

  const handleSyncAddress = useCallback(async () => {
    if (!walletAddr) return;
    const liveAddr = await getActiveWalletAddress();
    if (liveAddr && liveAddr !== walletAddr) {
      await applyConnectedAddress(liveAddr);
    }
  }, [walletAddr, applyConnectedAddress]);

  useEffect(() => {
    if (!walletAddr) return;
    const onFocus = () => {
      void handleSyncAddress();
    };
    window.addEventListener("focus", onFocus);
    const id = window.setInterval(() => {
      void handleSyncAddress();
    }, 8000);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.clearInterval(id);
    };
  }, [walletAddr, handleSyncAddress]);

  async function handleSubmitAction() {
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

    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const spRatio = vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1;
      const slipFactor = 1 - slippageBps / 10_000;
      const hash =
        tab === "deposit"
          ? await executeDepositWithPartner(
              walletAddr,
              val * 10_000_000,
              Math.max(1, Math.floor((val / spRatio) * slipFactor * 10_000_000)),
              partnerId
            )
          : await executeWithdrawMin(
              walletAddr,
              val * 10_000_000,
              Math.max(1, Math.floor(val * spRatio * slipFactor * 10_000_000)),
              partnerId
            );
      setTxHash(hash);
      await loadSnapshot();
      await loadActivity();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Transaction failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestRedeem() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive share amount.");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const hash = await executeRequestRedeem(walletAddr, val * 10_000_000);
      setTxHash(hash);
      await loadSnapshot();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Async redeem request failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFulfillRedeem() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const hash = await executeFulfillRedeem(walletAddr);
      setTxHash(hash);
      await loadSnapshot();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Fulfill redeem failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCancelRedeem() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const hash = await executeCancelRedeem(walletAddr);
      setTxHash(hash);
      await loadSnapshot();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Cancel redeem failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleTransferShares() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) {
      setErrorMsg("Enter a valid positive vUSDC share amount.");
      return;
    }
    if (!transferTo.trim().startsWith("G")) {
      setErrorMsg("Enter a valid Stellar recipient address (G...).");
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const hash = await executeTransferShares(
        walletAddr,
        transferTo.trim(),
        val * 10_000_000
      );
      setTxHash(hash);
      await loadSnapshot();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Transfer vUSDC failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleHarvest() {
    if (!walletAddr) {
      await handleConnect();
      return;
    }
    setSubmitting(true);
    setErrorMsg("");
    setTxHash("");
    try {
      const hash = await executeHarvest(walletAddr);
      setTxHash(hash);
      await loadSnapshot();
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Harvest failed");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFundTestnet() {
    if (!walletAddr || network !== "testnet") return;
    setSubmitting(true);
    setErrorMsg("");
    try {
      const res = await fundTestnetAccount(walletAddr);
      if (!res.ok) {
        setErrorMsg(res.message);
      } else {
        setErrorMsg("");
        await loadSnapshot();
        if (res.message.includes("already initialized")) {
          setErrorMsg(res.message);
        }
      }
    } catch (e) {
      setErrorMsg(e instanceof Error ? e.message : "Testnet funding failed");
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopy(text: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(text);
    setTimeout(() => setCopiedId(""), 1500);
  }

  const navigateTo = useCallback(
    (next: Partial<ParsedRoute> & { view: AppView }, replace = false) => {
      const resolved: ParsedRoute = {
        view: next.view,
        vaultTab: next.vaultTab ?? (next.view === "vaults" ? vaultTab : "overview"),
        docChapter: next.docChapter ?? (next.view === "docs" ? docChapter : "overview"),
        legalDoc: next.legalDoc ?? (next.view === "legal" ? legalDoc : "terms"),
      };
      const changingTopView = resolved.view !== view;
      setView(resolved.view);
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
    },
    [view, vaultTab, docChapter, legalDoc]
  );

  useEffect(() => {
    if (typeof window === "undefined") return;
    document.title = routeTitle({ view, vaultTab, docChapter, legalDoc });
  }, [view, vaultTab, docChapter, legalDoc]);

  useEffect(() => {
    const onPopState = () => {
      const parsed = parsePathname(window.location.pathname);
      setView(parsed.view);
      setVaultTab(parsed.vaultTab);
      setDocChapter(parsed.docChapter);
      setLegalDoc(parsed.legalDoc);
      document.title = routeTitle(parsed);
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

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
    if (!termsAccepted) {
      setPendingAfterTerms("vaults");
      setTermsModalOpen(true);
      return;
    }
    navigateTo({ view: "vaults", vaultTab: targetTab });
  }

  function requestConnect() {
    if (!termsAccepted) {
      setPendingAfterTerms("connect");
      setTermsModalOpen(true);
      return;
    }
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
      startViewTransition?: (cb: () => void) => void;
    };
    if (typeof doc.startViewTransition === "function") {
      doc.startViewTransition(() => setTheme(next));
    } else {
      setTheme(next);
    }
  }

  return (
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
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Toggle color theme"
                  onClick={toggleThemeWithTransition}
                  className="rounded-lg"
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

                <Tabs
                  value={network}
                  onValueChange={(v) => setNetwork(v as NetworkMode)}
                >
                  <TabsList>
                    <TabsTrigger value="testnet" className="font-mono">
                      Testnet
                    </TabsTrigger>
                    <TabsTrigger value="mainnet" className="font-mono">
                      Mainnet
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <SettingsPopover
                  hideBalances={hideBalances}
                  onToggleHideBalances={() => setHideBalances((v) => !v)}
                  compactNumbers={compactNumbers}
                  onToggleCompactNumbers={() => setCompactNumbers((v) => !v)}
                />

                <WalletMenu
                  walletAddr={walletAddr}
                  network={network}
                  userAssetBal={userAssetBal}
                  userShares={userShares}
                  sharePrice={vault && vault.sharePrice > 0 ? vault.sharePrice / 10_000_000 : 1}
                  copiedId={copiedId}
                  onCopy={handleCopy}
                  onConnect={requestConnect}
                  onSwitchWallet={() => void handleSwitchWallet()}
                  onSyncAddress={() => void handleSyncAddress()}
                  onDisconnect={handleDisconnectWallet}
                  hideBalances={hideBalances}
                />

                {view !== "vaults" && (
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => enterVaults()}
                  >
                    Launch App
                  </Button>
                )}
              </div>
            </div>
          </header>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={view}
              initial={{ opacity: 0, y: 10, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            >
            {view === "overview" ? (
              <main>
                {/* 1. HERO */}
                <section className="mx-auto max-w-[1200px] px-4 pt-8 pb-10 sm:px-6">
                  <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
                    <div className="space-y-6 lg:col-span-5">
                      <div>
                        <h1 className="text-4xl font-semibold leading-[1.04] tracking-[-0.04em] text-[var(--fg)] sm:text-[46px]">
                          Risk-adjusted USDC yield on Stellar.
                        </h1>
                        <p className="mt-3 text-sm leading-relaxed text-[var(--fg-body)] sm:text-base">
                          One deposit dynamically routes USDC across curated Stellar protocols under hard on-chain caps.
                        </p>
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
                        <div className="p-4">
                          <div className="text-[11px] text-[var(--muted)]">Net APY</div>
                          <div className="mt-1 text-lg font-semibold text-[var(--accent)]">
                            {loading && !vault ? (
                              "..."
                            ) : (
                              <NumberTicker
                                value={weightedApyBps / 100}
                                decimals={2}
                                suffix="%"
                                startOnView={false}
                              />
                            )}
                          </div>
                        </div>
                        <div className="p-4">
                          <div className="text-[11px] text-[var(--muted)]">TVL</div>
                          <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                            {loading && !vault ? (
                              "..."
                            ) : vault ? (
                              <NumberTicker
                                value={vault.totalAssets / 10_000_000}
                                decimals={2}
                                prefix="$"
                                locale="en-US"
                                startOnView={false}
                              />
                            ) : (
                              "$0.00"
                            )}
                          </div>
                        </div>
                        <div className="p-4">
                          <div className="text-[11px] text-[var(--muted)]">Active Venues</div>
                          <div className="mt-1 text-lg font-semibold text-[var(--fg)]">
                            {loading && venues.length === 0
                              ? "..."
                              : (() => {
                                  const activeCount = venues.filter((v) => v.status === "Active").length;
                                  return activeCount < venues.length
                                    ? `${activeCount}/${venues.length}`
                                    : String(venues.length);
                                })()}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-7">
                      <HeroCircuitSvg
                        venues={venues}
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
                <ScrollReveal y={12} blur={4} duration={0.45} amount={0.12}>
                <section id="routing" className="mx-auto max-w-[1200px] px-4 pt-16 sm:px-6">
                  <h2 className="text-2xl font-medium leading-tight text-[var(--fg)] sm:text-3xl">
                    Where your USDC earns.
                  </h2>

                  <div className="mt-6">
                    <AllocationMethodology
                      vault={vault}
                      venues={venues}
                      simAmount={parsedSimAmount}
                      simAmountStr={simAmount}
                      onSimAmountChange={setSimAmount}
                      projectedAnnualUsd={projectedAnnualUsd}
                      projectedMonthlyUsd={projectedMonthlyUsd}
                    />
                  </div>
                </section>
                </ScrollReveal>

                {/* 3. SECURITY BAND */}
                <ScrollReveal y={12} blur={4} duration={0.45} amount={0.12}>
                <section
                  id="security"
                  className="on-dark mt-20 border-y border-[var(--band-line)] bg-[var(--band)] py-14 text-[var(--fg)]"
                >
                  <div className="mx-auto max-w-[1200px] px-4 sm:px-6">
                    <div className="grid grid-cols-1 items-end gap-6 lg:grid-cols-12">
                      <div className="lg:col-span-8">
                        <h2 className="text-3xl font-medium leading-[1.06] text-[#EFEBE5] sm:text-[40px]">
                          Engineered to protect principal.
                        </h2>
                      </div>

                      <div className="lg:col-span-4 lg:flex lg:justify-end">
                        <Tabs
                          value={securityView}
                          onValueChange={(v) =>
                            setSecurityView(v as "firewall" | "hwm")
                          }
                        >
                          <TabsList>
                            <TabsTrigger value="firewall">Role Firewall</TabsTrigger>
                            <TabsTrigger value="hwm">HWM Fee Curve</TabsTrigger>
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
                        ) : (
                          <AnimatedHwmChart vault={vault} />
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
                            title: "Hard Venue Caps",
                            sub: capSummary,
                          },
                          {
                            title: "Price Anchor (+/-5%)",
                            sub: "Auto-pause on abnormal jumps",
                          },
                          {
                            title: "Asymmetric Timelock",
                            sub: "24h cap hikes, 0s cuts",
                          },
                          {
                            title: "Composable vUSDC",
                            sub: "SEP-41 yield-bearing token",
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
                <ScrollReveal y={12} blur={4} duration={0.45} amount={0.12}>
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
                    Risk &amp; Exposure
                  </h1>
                  <p className="mt-1 text-sm text-[var(--fg-body)]">
                    Dependency-stack grades, protocol caps, and live exposure APIs.
                  </p>
                </div>

                <RiskGraphPanel
                  venues={venues}
                  vault={vault}
                  latestTxHash={txHash}
                  walletAddr={walletAddr}
                  onConnect={() => void handleConnect()}
                />

                <VenueRiskTable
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
              />
            ) : view === "ops" ? (
              <OpsConsole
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
                setAmountInput={setAmountInput}
                transferTo={transferTo}
                setTransferTo={setTransferTo}
                submitting={submitting}
                loading={loading}
                errorMsg={errorMsg}
                txHash={txHash}
                explorerContractBase={explorerContractBase}
                explorerTxBase={explorerTxBase}
                onSync={() => {
                  void loadSnapshot();
                  void loadActivity();
                }}
                onSubmit={() => void handleSubmitAction()}
                onRequestRedeem={() => void handleRequestRedeem()}
                onFulfillRedeem={() => void handleFulfillRedeem()}
                onCancelRedeem={() => void handleCancelRedeem()}
                onTransferShares={() => void handleTransferShares()}
                onHarvest={() => void handleHarvest()}
                activityEvents={activityEvents}
                activityLoading={activityLoading}
                onRefreshActivity={() => void loadActivity()}
                userCostBasisUsd={userCostBasisUsd}
                historyPoints={historyPoints}
                slippageBps={slippageBps}
                setSlippageBps={setSlippageBps}
                partnerId={partnerId}
                onConnect={requestConnect}
                onSwitchWallet={() => void handleSwitchWallet()}
                onFundTestnet={() => void handleFundTestnet()}
                hideBalances={hideBalances}
                compactNumbers={compactNumbers}
                onOpenDocs={(ch) => openDocs(ch)}
                activeTab={vaultTab}
                onSelectTab={(t) => navigateTo({ view: "vaults", vaultTab: t })}
              />
            )}
            </motion.div>
          </AnimatePresence>

          <SiteFooter
            network={network}
            onNavigateView={(v) => navigateTo({ view: v })}
            onOpenDocs={(ch) => openDocs(ch)}
            onOpenLegal={(doc) => openLegal(doc)}
            onJumpSection={jumpToSection}
          />

          <CookieConsentBar
            visible={cookieConsent === null}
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
        </div>
      </TooltipProvider>
    </MotionConfig>
  );
}
