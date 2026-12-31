import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, FileText, RotateCcw, SearchCheck, ShieldAlert, ShieldCheck } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { StatusIcon } from "@/components/motion/status-icon";
import { SPRING_SWAP } from "@/lib/ease";
import { VANE_CONTRACTS, VANE_ZAPPER_ID, VAULT_LIST } from "../lib/config";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "./ui/card";
import { Input } from "./ui/input";

export type LegalDocId = "terms" | "risk" | "privacy" | "verify";

interface LegalPortalProps {
  activeDoc: LegalDocId;
  onSelectDoc: (doc: LegalDocId) => void;
  onBack: () => void;
  termsAccepted: boolean;
  cookieConsent: "all" | "essential" | null;
  onResetConsent: () => void;
  initialVerifyInput?: string;
}

const LEGAL_TABS: { id: LegalDocId; title: string; subtitle: string }[] = [
  {
    id: "terms",
    title: "Terms of Use",
    subtitle: "Non-custodial software agreement, eligibility, and protocol rules.",
  },
  {
    id: "risk",
    title: "Risk Disclosure",
    subtitle: "Smart contract, stablecoin peg, oracle, liquidity, and regulatory risks.",
  },
  {
    id: "privacy",
    title: "Privacy & Cookies",
    subtitle: "Local browser storage, telemetry preferences, and on-chain public data.",
  },
  {
    id: "verify",
    title: "Verify Channels",
    subtitle: "Anti-phishing check for official Vane contracts, domains, and channels.",
  },
];

export function LegalPortal({
  activeDoc,
  onSelectDoc,
  onBack,
  termsAccepted,
  cookieConsent,
  onResetConsent,
  initialVerifyInput = "",
}: LegalPortalProps) {
  const [resetConfirmed, setResetConfirmed] = useState(false);
  const [verifyChannel, setVerifyChannel] = useState<"contract" | "website" | "x" | "email">(
    "contract"
  );
  const [verifyInput, setVerifyInput] = useState(initialVerifyInput);
  const [verifyResult, setVerifyResult] = useState<"verified" | "unverified" | null>(null);

  const checkVerification = useCallback(
    (channel: "contract" | "website" | "x" | "email", value: string): "verified" | "unverified" | null => {
      const raw = value.trim().toLowerCase();
      if (!raw) return null;
      const officialContracts = [
        VANE_CONTRACTS.routerId,
        VANE_CONTRACTS.assetId,
        ...Object.values(VANE_CONTRACTS.adapters),
        ...VAULT_LIST.flatMap((v) => [v.routerId, v.assetId]),
        "CCBX3NZTCQLQFSPG7HBOKL4P2RVPOPVFHDNRTOSCCJWBTPL2GHEH7RQS",
        "CDA3ZNR4KV2PDF7L7H2XBEOSFGUXUAAAJ2IKLNUSSOGOF33Z4YWMJPXI",
        "CBN4KOPLJLU5BV76APSVSY62ASNDJDYYXJU64URZDD2UZROLLON32FLY",
        "CBG66OS3ASGLI3LBBMJ4IGYQ3RF26JLCAV3LUTK5XVNU6YUM6JPRO262",
        "CCZBJ6WJKKRNOE6XGCJRWLM2UNRJTGYWAIZCDD3POHZ7ZEV53JMZRBTS",
        "CB2GTM4PVUAY6UKWRQ77J7S3F2GTFAN3LBJJEX5OZ6H2G3ZPCWRIQ2GT",
        "CANYAE3FXKXLCFTHZMVIOXLJ4BTX6Z6OSCAPQUABETKMVH5T7EKTW325",
        "CANEIFPYCS3PMUSG7L7PURY7SCNWLELIK4QM32OXEMFNP7LGOAJ7J2R2",
        "CB3447A446DY3USGWPIDXTNQHF5EX24XDQA2EN6TAZP62JTPBTNOA52Q",
        "CBGSFY6NR5TSCQJH5EGVMCFTHLZBCAO7YPIW426WSD46V3TESPA3U6DI",
        VANE_ZAPPER_ID,
      ]
        .filter(Boolean)
        .map((s) => s.toLowerCase());

      if (channel === "contract") {
        return officialContracts.includes(raw) ? "verified" : "unverified";
      }
      if (channel === "website") {
        const normalized = raw.replace(/^https?:\/\//, "").replace(/\/+$/, "");
        return normalized === "aethereal.top" || normalized === "vane.aethereal.top"
          ? "verified"
          : "unverified";
      }
      if (channel === "x") {
        const normalized = raw
          .replace(/^https?:\/\/(x\.com|twitter\.com)\//, "")
          .replace(/^@/, "")
          .replace(/\/+$/, "");
        return normalized === "vaneyield" || normalized === "aethereal_co" || normalized === "usevane" || normalized === "vanefinance"
          ? "verified"
          : "unverified";
      }
      return raw === "vanefinance.hq@gmail.com" || raw === "hello.vanefinance@gmail.com"
        ? "verified"
        : "unverified";
    },
    []
  );

  useEffect(() => {
    if (activeDoc === "verify" && initialVerifyInput.trim()) {
      setVerifyChannel("contract");
      setVerifyInput(initialVerifyInput);
      setVerifyResult(checkVerification("contract", initialVerifyInput));
    }
  }, [activeDoc, initialVerifyInput, checkVerification]);

  const handleReset = () => {
    onResetConsent();
    setResetConfirmed(true);
    setTimeout(() => setResetConfirmed(false), 3000);
  };

  const handleVerify = () => {
    setVerifyResult(checkVerification(verifyChannel, verifyInput));
  };

  return (
    <main className="mx-auto max-w-[1200px] px-4 py-8 sm:px-6">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border)] pb-5">
        <div>
          <Button variant="ghost" size="sm" onClick={onBack} className="mb-2 -ml-2">
            <ArrowLeft className="h-4 w-4" />
            Back to Vane
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--fg)] sm:text-3xl">
            Legal & Compliance
          </h1>
          <p className="mt-1 text-sm text-[var(--fg-body)]">
            Effective December 2026 · Version 1.0 · Non-Custodial Soroban Protocol Interface
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="outline" className="font-mono text-xs">
            v2026-12-v1
          </Badge>
          {termsAccepted ? (
            <Badge variant="positive" className="font-mono text-xs">
              <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
              Terms Accepted
            </Badge>
          ) : (
            <Badge variant="outline" className="font-mono text-xs text-[var(--muted)]">
              Terms Pending
            </Badge>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12">
        {/* Sidebar */}
        <aside className="space-y-4 lg:col-span-3">
          <nav className="space-y-1.5">
            {LEGAL_TABS.map((tab) => {
              const active = activeDoc === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectDoc(tab.id)}
                  className={`relative w-full rounded-xl border px-3.5 py-3 text-left transition-colors ${
                    active
                      ? "border-[var(--accent)] text-[var(--fg)]"
                      : "border-[var(--border)] bg-transparent text-[var(--fg-body)] hover:bg-[var(--surface)]"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="legal-sidebar-active"
                      transition={SPRING_SWAP}
                      className="absolute inset-0 rounded-xl bg-[var(--surface)]"
                      aria-hidden="true"
                    />
                  )}
                  <div className="relative z-10 text-sm font-medium">{tab.title}</div>
                  <div className="relative z-10 mt-0.5 text-xs text-[var(--muted)]">{tab.subtitle}</div>
                </button>
              );
            })}
          </nav>

          {/* Consent Preferences Status */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium">Consent Preferences</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <span className="text-[var(--fg-body)]">Terms & Risk</span>
                <span className="font-mono font-medium text-[var(--fg)]">
                  {termsAccepted ? "Accepted" : "Not Accepted"}
                </span>
              </div>
              <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
                <span className="text-[var(--fg-body)]">Cookie Mode</span>
                <span className="font-mono font-medium text-[var(--fg)]">
                  {cookieConsent === "all"
                    ? "All Cookies"
                    : cookieConsent === "essential"
                      ? "Essential Only"
                      : "Unset"}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                onClick={handleReset}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {resetConfirmed ? "Consent Cleared" : "Reset Consent"}
              </Button>
            </CardContent>
          </Card>
        </aside>

        {/* Main Document Body */}
        <div className="lg:col-span-9">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={activeDoc}
              initial={{ opacity: 0, y: 8, filter: "blur(2px)" }}
              animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
              exit={{ opacity: 0, y: -6, filter: "blur(2px)" }}
              transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
          {activeDoc === "terms" && (
            <Card>
              <CardHeader className="border-b border-[var(--border)]">
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--muted)]">
                  <FileText className="h-4 w-4 text-[var(--accent)]" />
                  TERMS OF USE · EFFECTIVE DECEMBER 2026
                </div>
                <CardTitle className="mt-1 text-xl">
                  Vane Non-Custodial Software Terms of Use
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-6 text-sm leading-relaxed text-[var(--fg-body)]">
                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    1. Nature of the Interface & Non-Custodial Architecture
                  </h3>
                  <p>
                    Vane provides a web-based graphical interface that enables users to inspect public Stellar
                    blockchain state and construct unsigned Soroban transactions for interaction with
                    autonomous smart contracts. Vane is not a bank, broker, investment adviser, custodian, or
                    fiduciary. At no point do the interface maintainers take custody, possession, or unilateral
                    control over your USDC, XLM, EURC, or vault shares (`vUSDC`, `vXLM`, `vEUR`).
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    2. Eligibility & Restricted Jurisdictions
                  </h3>
                  <p>
                    By accessing or using the Vane interface, you represent and warrant that you are at least
                    18 years old (or the age of majority in your jurisdiction), have full legal capacity to enter
                    into these Terms, and are not located in, organized in, or a resident of any jurisdiction
                    subject to comprehensive international sanctions (including OFAC, EU, or UN sanctions lists),
                    nor are you acting on behalf of any sanctioned person or entity.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    3. Vault Shares (vUSDC, vXLM, vEUR) &amp; Performance Fees
                  </h3>
                  <p>
                    Depositing USDC, XLM, or EURC into the isolated Vane Routers mints proportional SEP-41
                    vault shares (vUSDC, vXLM, or vEUR) representing a pro-rata claim on that vault's
                    underlying net asset value. When share price exceeds its historical High-Water Mark (HWM),
                    a 10% performance fee is minted on new net gains only (70% Curator, 30% Protocol Treasury).
                    There are no deposit fees, management fees, or withdrawal fees charged by the router.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    4. No Financial, Legal, or Tax Advice
                  </h3>
                  <p>
                    All APY projections, Risk Graph letter grades (A+ to C), utilization metrics, and simulated
                    returns displayed on Vane are informational outputs derived from on-chain parameters and
                    historical telemetry. Nothing on this site constitutes financial, investment, legal, or tax
                    advice, nor an offer or solicitation to buy or sell any financial instrument.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    5. Limitation of Liability & As-Is Software
                  </h3>
                  <p>
                    The Vane interface and underlying Soroban smart contracts are provided on an "AS IS" and "AS
                    AVAILABLE" basis without warranties of any kind. To the maximum extent permitted by
                    applicable law, the contributors and maintainers shall not be liable for any direct,
                    indirect, incidental, or consequential losses arising from smart contract vulnerabilities,
                    underlying protocol insolvencies, stablecoin depegs, wallet compromise, or network outages.
                  </p>
                </section>
              </CardContent>
            </Card>
          )}

          {activeDoc === "risk" && (
            <Card>
              <CardHeader className="border-b border-[var(--border)]">
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--muted)]">
                  <ShieldAlert className="h-4 w-4 text-[var(--accent)]" />
                  RISK DISCLOSURE · READ BEFORE DEPOSITING
                </div>
                <CardTitle className="mt-1 text-xl">
                  Protocol, Smart Contract & Market Risk Disclosure
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-6 text-sm leading-relaxed text-[var(--fg-body)]">
                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    1. Smart Contract & Adapter Execution Risk
                  </h3>
                  <p>
                    Vane has not had an external security audit. It routes deposits across several third-party protocols on Stellar. Although the Vane
                    Router enforces closed-loop adapter accounting, reentrancy locks, rebalance slippage bounds
                    (1.00% max NAV loss), and asymmetric cap timelocks, bugs in either the router or any
                    integrated third-party protocol could result in partial or total loss of allocated capital.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    2. Third-Party Protocol Insolvency & Contagion Risk
                  </h3>
                  <p>
                    Each integrated venue carries independent collateral, borrower, and governance risks. If an
                    underlying lending pool suffers bad debt or a liquidity pool experiences severe imbalance,
                    the Guardian can mark that adapter as Impaired and unwind liquid assets, but illiquid or
                    lost principal in that venue may reduce overall vault share price.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    3. Stablecoin Peg & Issuer Risk
                  </h3>
                  <p>
                    Each Vane vault isolates a single base asset (USDC in vUSDC, XLM in vXLM, or EURC in vEUR)
                    across vetted Soroban pools. Depegging, reserve impairment, or issuer freeze/clawback
                    actions on an underlying stablecoin or pool pair asset could impair vault redemptions or
                    reduce fiat value.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    4. Liquidity & Asynchronous Redemption Latency
                  </h3>
                  <p>
                    The router aims to hold 35% of each vault in cash for withdrawals. The amount held at any moment can be lower. If aggregate withdrawal
                    demand exceeds idle liquidity and immediately available adapter liquidity, users may need to
                    use the asynchronous redemption queue (`request_redeem`) while the Allocator unwinds
                    positions from underlying venues.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    5. Oracle & Circuit Breaker Behavior
                  </h3>
                  <p>
                    Vane enforces an automatic +/-5% Rolling Price Anchor guard on deposits and rebalances.
                    During extreme market volatility or rapid NAV changes, the circuit breaker may pause new
                    deposits and rebalances to protect existing depositors; standard withdrawals remain open.
                  </p>
                </section>
              </CardContent>
            </Card>
          )}

          {activeDoc === "privacy" && (
            <Card>
              <CardHeader className="border-b border-[var(--border)]">
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--muted)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
                  PRIVACY & COOKIE POLICY
                </div>
                <CardTitle className="mt-1 text-xl">
                  Privacy Notice, Local Storage & Cookie Policy
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-6 text-sm leading-relaxed text-[var(--fg-body)]">
                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    1. Minimal Data Collection & No Accounts
                  </h3>
                  <p>
                    Vane does not require email registration, passwords, or off-chain personal profiles. When
                    you connect a Stellar wallet, only your public Stellar address is read in-browser to query
                    public ledger balances and build transactions for your explicit signature.
                  </p>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    2. Essential Browser Storage vs Optional Preferences
                  </h3>
                  <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border)] bg-[var(--surface)] font-mono text-[var(--muted)]">
                        <tr>
                          <th className="px-4 py-2.5">Key</th>
                          <th className="px-4 py-2.5">Category</th>
                          <th className="px-4 py-2.5">Purpose</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-theme</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Remembers light or dark color mode preference.</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-terms-accepted-v1</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Records explicit acceptance of Terms of Use and Risk Disclosure.</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-cookie-consent-v1</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Stores your cookie preference (All vs Essential Only).</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-display-currency</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Remembers the currency used to show balances.</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-agent-threads-v1</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Keeps your conversations with V, our agent, in this browser.</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 font-mono text-[var(--fg)]">vane-* caches</td>
                          <td className="px-4 py-2.5">Essential</td>
                          <td className="px-4 py-2.5">Keeps recent vault data, exchange rates and your vault activity so pages load faster.</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </section>

                <section className="space-y-2">
                  <h3 className="text-base font-semibold text-[var(--fg)]">
                    3. Public Blockchain Data
                  </h3>
                  <p>
                    All transactions broadcast to the Stellar network (deposits, withdrawals, share transfers,
                    and redemption requests) are permanently recorded on a public, immutable ledger. Vane
                    cannot edit, delete, or conceal on-chain transaction history.
                  </p>
                </section>
              </CardContent>
            </Card>
          )}

          {activeDoc === "verify" && (
            <Card>
              <CardHeader className="border-b border-[var(--border)]">
                <div className="flex items-center gap-2 text-xs font-mono text-[var(--muted)]">
                  <SearchCheck className="h-4 w-4 text-[var(--accent)]" />
                  ANTI-PHISHING CHANNEL VERIFIER
                </div>
                <CardTitle className="mt-1 text-xl">
                  Verify Official Vane Contracts &amp; Channels
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-5 pt-6 text-sm leading-relaxed text-[var(--fg-body)]">
                <p>
                  Paste a Stellar Soroban contract ID, website domain, X handle, or email address below to
                  check whether it matches Vane&apos;s official registry.
                </p>

                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: "contract", label: "Contract Address" },
                      { id: "website", label: "Website" },
                      { id: "x", label: "X (Twitter)" },
                      { id: "email", label: "Email" },
                    ] as const
                  ).map((ch) => (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setVerifyChannel(ch.id);
                        setVerifyResult(null);
                      }}
                      className={`relative rounded-lg border px-3 py-1.5 font-mono text-xs transition-colors ${
                        verifyChannel === ch.id
                          ? "border-[var(--accent)] font-semibold text-[var(--fg)]"
                          : "border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:text-[var(--fg)]"
                      }`}
                    >
                      {verifyChannel === ch.id && (
                        <motion.span
                          layoutId="verify-channel-pill"
                          transition={SPRING_SWAP}
                          className="absolute inset-0 rounded-[7px] bg-[var(--accent-soft)]"
                          aria-hidden="true"
                        />
                      )}
                      <span className="relative z-10">{ch.label}</span>
                    </button>
                  ))}
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    type="text"
                    value={verifyInput}
                    onChange={(e) => {
                      setVerifyInput(e.target.value);
                      setVerifyResult(null);
                    }}
                    placeholder={
                      verifyChannel === "contract"
                        ? "C... (Soroban router or adapter address)"
                        : verifyChannel === "website"
                          ? "https://aethereal.top"
                          : verifyChannel === "x"
                            ? "@handle or x.com/handle"
                            : "name@domain.com"
                    }
                    className="h-10 flex-1 rounded-xl border-[var(--border)] bg-[var(--bg)] px-3.5 font-mono text-xs font-normal focus-visible:ring-1"
                  />
                  <Button type="button" variant="accent" size="sm" onClick={handleVerify} className="h-10 px-5">
                    Verify
                  </Button>
                </div>

                <AnimatePresence mode="wait">
                  {verifyResult === "verified" && (
                    <motion.div
                      key="verified"
                      initial={{ opacity: 0, y: 4, scale: 0.98 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
                      className="rounded-xl border border-[var(--positive)]/40 bg-[var(--positive-soft)] p-4 text-xs text-[var(--positive)]"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <StatusIcon status="success" size={16} decorative />
                        Verified Official Vane Resource
                      </div>
                      <div className="mt-1 font-mono text-[var(--fg)]">{verifyInput.trim()}</div>
                    </motion.div>
                  )}

                  {verifyResult === "unverified" && (
                    <motion.div
                      key="unverified"
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.2 }}
                      className="t-input is-error is-shaking rounded-xl border border-[var(--danger)]/40 bg-[var(--danger-soft)] p-4 text-xs text-[var(--danger)]"
                    >
                      <div className="flex items-center gap-1.5 font-semibold">
                        <StatusIcon status="error" size={16} decorative />
                        Unverified Resource: Proceed With Caution
                      </div>
                      <div className="mt-1 text-[var(--fg-body)]">
                        This input does not match any official Vane contract or registered communication channel.
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4 text-xs leading-relaxed text-[var(--fg-body)]">
                  <div className="font-semibold text-[var(--fg)]">Security Notice</div>
                  <p className="mt-1">
                    Vane contributors will never message you first, and will never ask for your secret key,
                    recovery phrase, or direct token transfers.
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </main>
  );
}
