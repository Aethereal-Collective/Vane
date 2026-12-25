import { useEffect, useId, useMemo, useState } from "react";
import { VAULTS, type VaultRegistryEntry } from "../lib/config";
import { shortVenueName, type VenueRiskInput } from "../lib/risk";
import { PROTOCOL_LOGOS, ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

export type SecurityScenario = "normal" | "overcap" | "impaired" | "shock";

const TIER_META: Record<1 | 2 | 3, { title: string; color: string; dur: string; delay: string }> = {
  1: { title: "Tier A · Core", color: "#E4F222", dur: "2.1s", delay: "-0.2s" },
  2: { title: "Tier B · RWA & LP", color: "#2DD4BF", dur: "2.4s", delay: "-0.9s" },
  3: { title: "Tier C · Satellite", color: "#F59E0B", dur: "2.6s", delay: "-1.5s" },
};

function buildBranchCurvePath(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): string {
  const c1x = Math.round(startX + (endX - startX) * 0.45);
  const c2x = Math.round(startX + (endX - startX) * 0.55);
  return `M ${startX} ${startY} C ${c1x} ${startY}, ${c2x} ${endY}, ${endX} ${endY}`;
}

function getVenueAccentColor(v: VenueRiskInput): string {
  if (v.status === "Impaired") return "#EF4444";
  if (v.status !== "Active") return "#F59E0B";
  if (v.riskTier === 1) return "#E4F222";
  if (v.riskTier === 2) return "#2DD4BF";
  return "#F59E0B";
}

function truncateLabel(text: string, maxLen = 22): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

export function HeroCircuitSvg({
  venues = [],
  totalAssets = 1,
  idlePct = 0,
  activeVault = VAULTS.xlm,
}: {
  venues?: VenueRiskInput[];
  totalAssets?: number;
  idlePct?: number;
  activeVault?: VaultRegistryEntry;
}) {
  const uid = useId().replace(/:/g, "");
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3 | null>(null);
  const [hoveredTier, setHoveredTier] = useState<1 | 2 | 3 | null>(null);
  const [selectedVenueId, setSelectedVenueId] = useState<string | null>(null);
  const [hoveredVenueId, setHoveredVenueId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedTier(null);
    setHoveredTier(null);
    setSelectedVenueId(null);
    setHoveredVenueId(null);
  }, [activeVault.id]);

  const dropId = `${uid}-drop`;
  const bevelId = `${uid}-bevel`;
  const discId = `${uid}-disc`;
  const fiberGradId = `${uid}-fiber`;
  const usdcBloomId = `${uid}-usdc-bloom`;
  const coreBloomId = `${uid}-core-bloom`;
  const voltCometId = `${uid}-comet-volt`;
  const blueCometId = `${uid}-comet-blue`;
  const usdcClipId = `${uid}-usdc-clip`;

  const denom = totalAssets > 0 ? totalAssets : 1;

  const sortedVenues = useMemo(() => {
    return [...venues].sort((a, b) => {
      const aAct = a.status === "Active" ? 0 : 1;
      const bAct = b.status === "Active" ? 0 : 1;
      if (aAct !== bAct) return aAct - bAct;
      return b.realAssets - a.realAssets;
    });
  }, [venues]);

  const isDirectMode = venues.length > 0 && venues.length <= 6;
  const activeTier = hoveredTier ?? selectedTier;
  const activeVenueId = hoveredVenueId ?? selectedVenueId;

  const nonEmptyTiers = useMemo(() => {
    const present = ([1, 2, 3] as const)
      .map((tier) => {
        const group = venues.filter((v) => v.riskTier === tier);
        if (group.length === 0) return null;
        const sumAssets = group.reduce((acc, v) => acc + v.realAssets, 0);
        const pct = (sumAssets / denom) * 100;
        const weightedApy =
          sumAssets > 0
            ? group.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / sumAssets
            : group.reduce((acc, v) => acc + v.apyBps, 0) / group.length;
        const caps = group.map((v) => Math.round(v.maxAllocationBps / 100)).filter((c) => c > 0);
        const capLabel =
          caps.length === 0
            ? "WindDown"
            : Math.min(...caps) === Math.max(...caps)
              ? `${Math.min(...caps)}% cap`
              : `${Math.min(...caps)}-${Math.max(...caps)}% cap`;
        return {
          tier,
          ...TIER_META[tier],
          count: group.length,
          pct,
          apyPct: weightedApy / 100,
          capLabel,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
    return present;
  }, [venues, denom]);

  const visibleVenues = useMemo(() => {
    if (selectedTier === null) return sortedVenues;
    return sortedVenues.filter((v) => v.riskTier === selectedTier);
  }, [sortedVenues, selectedTier]);

  const activeCount = useMemo(
    () => venues.filter((v) => v.status === "Active").length,
    [venues]
  );
  const isolatedCount = venues.length - activeCount;

  // Locked SVG height across all vaults & skeleton so switching vaults causes 0px layout shift
  const FIXED_SVG_HEIGHT = 310;
  const rowCount = isDirectMode
    ? sortedVenues.length
    : nonEmptyTiers.length > 0
      ? nonEmptyTiers.length
      : 3;
  const rowStep = isDirectMode ? 52 : 76;
  const startY = Math.max(14, Math.round((FIXED_SVG_HEIGHT - rowCount * rowStep) / 2));
  const svgHeight = FIXED_SVG_HEIGHT;
  const centerY = Math.round(FIXED_SVG_HEIGHT / 2);

  const ingressStartX = 106;
  const routerCenterX = 242;
  const branchStartX = 288;
  const nodeX = isDirectMode ? 408 : 420;
  const nodeWidth = isDirectMode ? 256 : 244;
  const ingressPath = `M ${ingressStartX} ${centerY} L ${routerCenterX - 46} ${centerY}`;

  // Sleek pulsing shimmer state while initial snapshot hydrates
  if (venues.length === 0) {
    const skelYs = [80, 155, 230];
    return (
      <div
        style={{ contain: "layout paint" }}
        className="w-full overflow-hidden rounded-2xl border border-[#2B2925] bg-[#11100E]"
      >
        <svg viewBox="0 0 680 310" className="h-auto w-full select-none" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id={discId} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#22201D" />
              <stop offset="100%" stopColor="#12110F" />
            </linearGradient>
            <clipPath id={usdcClipId}>
              <circle cx="0" cy="0" r="22" />
            </clipPath>
          </defs>
          <path d="M 106 155 L 196 155" stroke="#2B2925" strokeWidth="2.5" strokeDasharray="4 4" />
          {skelYs.map((y) => (
            <g key={y}>
              <path
                d={buildBranchCurvePath(288, 155, 412, y)}
                stroke="#2B2925"
                strokeWidth="2"
                strokeDasharray="4 4"
              />
              <rect
                x="412"
                y={y - 22}
                width="250"
                height="44"
                rx="10"
                fill="#171512"
                stroke="#26231F"
              />
              <circle cx="436" cy={y} r="10" fill="#22201D" className="animate-pulse" />
              <rect x="458" y={y - 6} width="108" height="12" rx="4" fill="#22201D" className="animate-pulse" />
              <rect x="598" y={y - 6} width="46" height="12" rx="4" fill="#262908" className="animate-pulse" />
            </g>
          ))}
          <g transform="translate(70, 155)">
            <circle r="32" fill={`url(#${discId})`} stroke="#2B2925" strokeWidth="1.5" />
            <image
              href={PROTOCOL_LOGOS[activeVault.logoKey]}
              x="-20"
              y="-20"
              width="40"
              height="40"
              clipPath={`url(#${usdcClipId})`}
              preserveAspectRatio="xMidYMid slice"
            />
            <text
              x="0"
              y="50"
              textAnchor="middle"
              fill="#C7C2B8"
              fontSize="11"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              {activeVault.assetSymbol}
            </text>
          </g>
          <g transform="translate(242, 155)">
            <circle r="34" fill={`url(#${discId})`} stroke="#2B2925" strokeWidth="1.5" />
            <g transform="translate(-16, -16) scale(0.125)">
              <path d="M36 42L90 42L132 199L102 222Z" fill="#F4F2F0" />
              <path d="M142 134L194 44L224 44L158 174Z" fill="#E4F222" />
            </g>
          </g>
        </svg>
        <div className="flex min-h-[112px] items-center justify-between border-t border-[#26231F] bg-[#141210] px-4 py-3 font-mono text-[11px] text-[#8F8A83]">
          <span>{activeVault.shareSymbol} · 0 Active Venues (Idle Buffer)</span>
          <span>Stellar</span>
        </div>
      </div>
    );
  }

  return (
    <div
      style={{ contain: "layout paint" }}
      className="w-full overflow-hidden rounded-2xl border border-[#2B2925] bg-[#11100E]"
    >
      <svg
        viewBox={`0 0 680 ${svgHeight}`}
        className="h-auto w-full select-none"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={dropId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.68" />
            <stop offset="65%" stopColor="#000000" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>

          <linearGradient id={bevelId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.3)" />
            <stop offset="50%" stopColor="rgba(255,255,255,0.08)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.02)" />
          </linearGradient>

          <linearGradient id={discId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#22201D" />
            <stop offset="100%" stopColor="#12110F" />
          </linearGradient>

          <linearGradient id={fiberGradId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#8E9909" />
            <stop offset="52%" stopColor="#F4FC88" />
            <stop offset="100%" stopColor="#E4F222" />
          </linearGradient>

          <radialGradient id={voltCometId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#F4FC88" stopOpacity="0.92" />
            <stop offset="45%" stopColor="#E4F222" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#E4F222" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={blueCometId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.9" />
            <stop offset="45%" stopColor="#3E73C4" stopOpacity="0.38" />
            <stop offset="100%" stopColor="#3E73C4" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={usdcBloomId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#3E73C4" stopOpacity="0.34" />
            <stop offset="65%" stopColor="#3E73C4" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#3E73C4" stopOpacity="0" />
          </radialGradient>

          <radialGradient id={coreBloomId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#E4F222" stopOpacity="0.26" />
            <stop offset="55%" stopColor="#E4F222" stopOpacity="0.07" />
            <stop offset="100%" stopColor="#E4F222" stopOpacity="0" />
          </radialGradient>

          <clipPath id={usdcClipId}>
            <circle cx="0" cy="0" r="22" />
          </clipPath>

          {isDirectMode
            ? sortedVenues.map((v, idx) => {
                const col = getVenueAccentColor(v);
                return (
                  <radialGradient
                    key={`v-comet-grad-${v.id}`}
                    id={`${uid}-v-comet-${idx}`}
                    cx="50%"
                    cy="50%"
                    r="50%"
                  >
                    <stop offset="0%" stopColor={col} stopOpacity="0.92" />
                    <stop offset="45%" stopColor={col} stopOpacity="0.35" />
                    <stop offset="100%" stopColor={col} stopOpacity="0" />
                  </radialGradient>
                );
              })
            : nonEmptyTiers.map((rail) => (
                <radialGradient
                  key={`comet-grad-${rail.tier}`}
                  id={`${uid}-tier-comet-${rail.tier}`}
                  cx="50%"
                  cy="50%"
                  r="50%"
                >
                  <stop offset="0%" stopColor={rail.color} stopOpacity="0.92" />
                  <stop offset="45%" stopColor={rail.color} stopOpacity="0.35" />
                  <stop offset="100%" stopColor={rail.color} stopOpacity="0" />
                </radialGradient>
              ))}
        </defs>

        {/* Ambient radial blooms */}
        <circle cx="70" cy={centerY} r="72" fill={`url(#${usdcBloomId})`} />
        <circle cx={routerCenterX} cy={centerY} r="118" fill={`url(#${coreBloomId})`} />

        {/* Left Ingress Beam */}
        <path d={ingressPath} stroke="#070706" strokeWidth="8" strokeLinecap="round" />
        <path d={ingressPath} stroke="#E4F222" strokeWidth="10" strokeLinecap="round" opacity="0.11" />
        <path d={ingressPath} stroke="#E4F222" strokeWidth="4.5" strokeLinecap="round" opacity="0.26" />
        <path d={ingressPath} stroke={`url(#${fiberGradId})`} strokeWidth="2" strokeLinecap="round" />

        <g
          className="svg-comet"
          style={{
            offsetPath: `path("${ingressPath}")`,
            animationDuration: "2.1s",
            animationDelay: "0s",
          }}
        >
          <ellipse cx="0" cy="0" rx="14" ry="6" fill={`url(#${voltCometId})`} />
          <rect x="-5.5" y="-1.5" width="11" height="3" rx="1.5" fill="#FFFFFF" />
        </g>
        <g
          className="svg-comet"
          style={{
            offsetPath: `path("${ingressPath}")`,
            animationDuration: "2.1s",
            animationDelay: "-1.05s",
          }}
        >
          <ellipse cx="0" cy="0" rx="12" ry="5.2" fill={`url(#${blueCometId})`} />
          <rect x="-4.5" y="-1.3" width="9" height="2.6" rx="1.3" fill="#E0F2FE" />
        </g>

        {/* Dynamic Branch Conduits */}
        {isDirectMode
          ? sortedVenues.map((v, idx) => {
              const targetY = Math.round(startY + rowStep / 2 + idx * rowStep);
              const d = buildBranchCurvePath(branchStartX, centerY, nodeX, targetY);
              const col = getVenueAccentColor(v);
              const isActiveVenue = v.status === "Active";
              const isFocused = activeVenueId === null || activeVenueId === v.id;
              const isHighlighted = activeVenueId === v.id;

              return (
                <g
                  key={`v-rail-${v.id}`}
                  style={{
                    opacity: isFocused ? (isActiveVenue ? 1 : 0.65) : 0.22,
                    transition: "opacity 160ms ease",
                  }}
                >
                  <path d={d} stroke="#070706" strokeWidth={isHighlighted ? 7 : 5.5} strokeLinecap="round" />
                  <path
                    d={d}
                    stroke={col}
                    strokeWidth="8"
                    strokeLinecap="round"
                    opacity={isHighlighted ? 0.24 : isActiveVenue ? 0.1 : 0.04}
                  />
                  <path
                    d={d}
                    stroke={col}
                    strokeWidth={isActiveVenue ? 2.2 : 1.4}
                    strokeDasharray={isActiveVenue ? undefined : "4 4"}
                    strokeLinecap="round"
                    opacity={isHighlighted ? 0.85 : isActiveVenue ? 0.48 : 0.35}
                  />
                  {isActiveVenue && (
                    <g
                      className="svg-comet"
                      style={{
                        offsetPath: `path("${d}")`,
                        animationDuration: isHighlighted ? "1.35s" : `${(2.0 + idx * 0.2).toFixed(1)}s`,
                        animationDelay: `${(-idx * 0.45).toFixed(2)}s`,
                      }}
                    >
                      <ellipse
                        cx="0"
                        cy="0"
                        rx={isHighlighted ? 14 : 11}
                        ry={isHighlighted ? 6 : 4.6}
                        fill={`url(#${uid}-v-comet-${idx})`}
                      />
                      <rect
                        x={isHighlighted ? -5.5 : -4.5}
                        y={isHighlighted ? -1.5 : -1.2}
                        width={isHighlighted ? 11 : 9}
                        height={isHighlighted ? 3 : 2.4}
                        rx="1.5"
                        fill="#FFFFFF"
                      />
                    </g>
                  )}
                </g>
              );
            })
          : nonEmptyTiers.map((rail, idx) => {
              const targetY = Math.round(startY + rowStep / 2 + idx * rowStep);
              const d = buildBranchCurvePath(branchStartX, centerY, nodeX, targetY);
              const isFocused = activeTier === null || activeTier === rail.tier;
              const isHighlighted = activeTier === rail.tier;

              return (
                <g
                  key={`rail-${rail.tier}`}
                  style={{
                    opacity: isFocused ? 1 : 0.25,
                    transition: "opacity 160ms ease",
                  }}
                >
                  <path d={d} stroke="#070706" strokeWidth={isHighlighted ? 7 : 5.5} strokeLinecap="round" />
                  <path
                    d={d}
                    stroke={rail.color}
                    strokeWidth="8"
                    strokeLinecap="round"
                    opacity={isHighlighted ? 0.25 : 0.11}
                  />
                  <path
                    d={d}
                    stroke={rail.color}
                    strokeWidth="3.2"
                    strokeLinecap="round"
                    opacity={isHighlighted ? 0.55 : 0.26}
                  />
                  <path
                    d={d}
                    stroke={isHighlighted ? rail.color : `url(#${fiberGradId})`}
                    strokeWidth={isHighlighted ? 2.2 : 1.6}
                    strokeLinecap="round"
                  />
                  <g
                    className="svg-comet"
                    style={{
                      offsetPath: `path("${d}")`,
                      animationDuration: isHighlighted ? "1.35s" : rail.dur,
                      animationDelay: rail.delay,
                    }}
                  >
                    <ellipse
                      cx="0"
                      cy="0"
                      rx={isHighlighted ? 14 : 11}
                      ry={isHighlighted ? 6 : 4.6}
                      fill={`url(#${uid}-tier-comet-${rail.tier})`}
                    />
                    <rect
                      x={isHighlighted ? -5.5 : -4.5}
                      y={isHighlighted ? -1.5 : -1.2}
                      width={isHighlighted ? 11 : 9}
                      height={isHighlighted ? 3 : 2.4}
                      rx="1.5"
                      fill="#FFFFFF"
                    />
                  </g>
                </g>
              );
            })}

        {/* Left Ingress Medallion: Official USDC */}
        <g transform={`translate(70, ${centerY})`}>
          <circle r="36" stroke="#3E73C4" strokeWidth="1.4" className="svg-sonar-ring" />
          <circle cy="6" r="44" fill={`url(#${dropId})`} />
          <circle r="34" fill={`url(#${discId})`} stroke={`url(#${bevelId})`} strokeWidth="1.5" />
          <circle
            r="28"
            stroke="#3E73C4"
            strokeWidth="1.2"
            strokeDasharray="5 5"
            opacity="0.7"
            className="svg-spin-origin animate-spin-slow"
          />
          <image
            href={PROTOCOL_LOGOS[activeVault.logoKey]}
            x="-21"
            y="-21"
            width="42"
            height="42"
            clipPath={`url(#${usdcClipId})`}
            preserveAspectRatio="xMidYMid slice"
          />
          <text
            x="0"
            y="53"
            textAnchor="middle"
            fill="#C7C2B8"
            fontSize="11"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {activeVault.assetSymbol}
          </text>
        </g>

        {/* Center Vane Reactor Core */}
        <g transform={`translate(${routerCenterX}, ${centerY})`}>
          <circle
            r="48"
            stroke="#E4F222"
            strokeWidth="1.3"
            strokeDasharray="8 6 2 6"
            opacity="0.65"
            className="svg-spin-origin animate-spin-slow"
          />
          <circle
            r="41"
            stroke={`url(#${fiberGradId})`}
            strokeWidth="1.8"
            strokeDasharray="24 14 8 14"
            opacity="0.9"
            className="svg-spin-origin animate-spin-slow-reverse"
          />
          <circle cy="6" r="45" fill={`url(#${dropId})`} />
          <circle r="35" fill={`url(#${discId})`} stroke={`url(#${bevelId})`} strokeWidth="1.6" />
          <circle r="29" stroke="#E4F222" strokeWidth="1" opacity="0.3" />
          <g transform="translate(-17, -17) scale(0.132)">
            <path d="M36 42L90 42L132 199L102 222Z" fill="#F4F2F0" />
            <path d="M142 134L194 44L224 44L158 174Z" fill="#E4F222" />
          </g>
          <text
            x="0"
            y="64"
            textAnchor="middle"
            fill="#E4F222"
            fontSize="11"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            Vane Router
          </text>
        </g>

        {/* Right-Side Dynamic Nodes */}
        {isDirectMode
          ? sortedVenues.map((v, idx) => {
              const targetY = Math.round(startY + rowStep / 2 + idx * rowStep);
              const col = getVenueAccentColor(v);
              const pct = (v.realAssets / denom) * 100;
              const isActiveVenue = v.status === "Active";
              const isFocused = activeVenueId === null || activeVenueId === v.id;
              const isHighlighted = activeVenueId === v.id;
              const capPct = Math.round(v.maxAllocationBps / 100);
              const utilPct = Math.round(v.utilizationBps / 100);
              const subText = isActiveVenue
                ? `Cap ${capPct}% · ${utilPct}% util`
                : `${v.status} · ${utilPct}% util`;

              return (
                <g
                  key={`v-node-${v.id}`}
                  transform={`translate(${nodeX}, ${targetY - 22})`}
                  onMouseEnter={() => setHoveredVenueId(v.id)}
                  onMouseLeave={() => setHoveredVenueId(null)}
                  onClick={() =>
                    setSelectedVenueId((prev) => (prev === v.id ? null : v.id))
                  }
                  style={{
                    opacity: isFocused ? (isActiveVenue ? 1 : 0.72) : 0.35,
                    transition: "opacity 160ms ease",
                    cursor: "pointer",
                  }}
                >
                  <rect
                    x="0"
                    y="0"
                    width={nodeWidth}
                    height="44"
                    rx="10"
                    fill="#171512"
                    stroke={isHighlighted ? col : "#2E2B26"}
                    strokeWidth={isHighlighted ? "1.6" : "1.1"}
                  />
                  <circle cx="15" cy="16" r="3.5" fill={col} />
                  <text
                    x="25"
                    y="19"
                    fill="#F4F2F0"
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="Hanken Grotesk, sans-serif"
                  >
                    {truncateLabel(v.name, 22)}
                  </text>
                  <text
                    x={nodeWidth - 12}
                    y="19"
                    textAnchor="end"
                    fill={col}
                    fontSize="11.5"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {pct.toFixed(1)}%
                  </text>
                  <text
                    x="15"
                    y="35"
                    fill="#8F8A83"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {subText}
                  </text>
                  <text
                    x={nodeWidth - 12}
                    y="35"
                    textAnchor="end"
                    fill="#C7C2B8"
                    fontSize="9.5"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {(v.apyBps / 100).toFixed(2)}% APY
                  </text>
                </g>
              );
            })
          : nonEmptyTiers.map((rail, idx) => {
              const targetY = Math.round(startY + rowStep / 2 + idx * rowStep);
              const isFocused = activeTier === null || activeTier === rail.tier;
              const isHighlighted = activeTier === rail.tier;
              return (
                <g
                  key={`tier-node-${rail.tier}`}
                  transform={`translate(${nodeX}, ${targetY - 29})`}
                  onMouseEnter={() => setHoveredTier(rail.tier)}
                  onMouseLeave={() => setHoveredTier(null)}
                  onClick={() =>
                    setSelectedTier((prev) => (prev === rail.tier ? null : rail.tier))
                  }
                  style={{
                    opacity: isFocused ? 1 : 0.35,
                    transition: "opacity 160ms ease",
                    cursor: "pointer",
                  }}
                >
                  <rect
                    x="0"
                    y="0"
                    width={nodeWidth}
                    height="58"
                    rx="12"
                    fill="#171512"
                    stroke={isHighlighted ? rail.color : "#2E2B26"}
                    strokeWidth={isHighlighted ? "1.6" : "1.1"}
                  />
                  <circle cx="18" cy="21" r="4" fill={rail.color} />
                  <text
                    x="30"
                    y="24"
                    fill="#F4F2F0"
                    fontSize="12.5"
                    fontWeight="600"
                    fontFamily="Hanken Grotesk, sans-serif"
                  >
                    {rail.title}
                  </text>
                  <text
                    x="230"
                    y="24"
                    textAnchor="end"
                    fill={rail.color}
                    fontSize="12"
                    fontWeight="600"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rail.pct.toFixed(1)}%
                  </text>
                  <text
                    x="16"
                    y="43"
                    fill="#8F8A83"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rail.count} {rail.count === 1 ? "venue" : "venues"} · {rail.capLabel}
                  </text>
                  <text
                    x="230"
                    y="43"
                    textAnchor="end"
                    fill="#C7C2B8"
                    fontSize="10"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {rail.apyPct.toFixed(2)}% avg
                  </text>
                </g>
              );
            })}
      </svg>

      {/* Dynamic Protocol Roster Strip */}
      <div className="min-h-[112px] flex flex-col justify-between border-t border-[#26231F] bg-[#141210] px-4 py-3">
        {isDirectMode ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {sortedVenues.map((v) => {
                const isSelected = selectedVenueId === v.id;
                const isActiveVenue = v.status === "Active";
                return (
                  <button
                    key={v.id}
                    type="button"
                    onMouseEnter={() => setHoveredVenueId(v.id)}
                    onMouseLeave={() => setHoveredVenueId(null)}
                    onClick={() =>
                      setSelectedVenueId((prev) => (prev === v.id ? null : v.id))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 transition-colors ${
                      isSelected
                        ? "border-[#E4F222] bg-[#22201A]"
                        : "border-[#2B2925] bg-[#191714] hover:border-[#3E3A33]"
                    }`}
                  >
                    <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={14} />
                    <span className="text-[11px] font-medium text-[#F4F2F0]">
                      {shortVenueName(v.name)}
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        isActiveVenue ? "text-[#E4F222]" : "text-[#F59E0B]"
                      }`}
                    >
                      {isActiveVenue ? `${(v.apyBps / 100).toFixed(2)}%` : v.status}
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[11px] text-[#8F8A83]">
              {activeCount} Active{isolatedCount > 0 ? ` · ${isolatedCount} Isolated` : ""} · Buffer {idlePct.toFixed(1)}%
            </span>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedTier(null)}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                    selectedTier === null
                      ? "border-[#E4F222] bg-[#22201A] text-[#F4F2F0]"
                      : "border-[#2B2925] bg-transparent text-[#8F8A83] hover:text-[#F4F2F0]"
                  }`}
                >
                  All ({venues.length})
                </button>
                {nonEmptyTiers.map((t) => (
                  <button
                    key={`filter-${t.tier}`}
                    type="button"
                    onClick={() =>
                      setSelectedTier((prev) => (prev === t.tier ? null : t.tier))
                    }
                    className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                      selectedTier === t.tier
                        ? "border-[#E4F222] bg-[#22201A] text-[#F4F2F0]"
                        : "border-[#2B2925] bg-transparent text-[#8F8A83] hover:text-[#F4F2F0]"
                    }`}
                  >
                    Tier {t.tier === 1 ? "A" : t.tier === 2 ? "B" : "C"} ({t.count})
                  </button>
                ))}
              </div>
              <span className="font-mono text-[11px] text-[#8F8A83]">
                Buffer {idlePct.toFixed(1)}%
              </span>
            </div>

            <div className="flex max-h-[116px] flex-wrap gap-2 overflow-y-auto pt-0.5">
              {visibleVenues.map((v) => (
                <div
                  key={v.id}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#2B2925] bg-[#191714] px-2.5 py-1.5"
                >
                  <ProtocolLogo src={getVenueLogoPath(v.name)} alt={v.name} size={16} />
                  <span className="text-xs font-medium text-[#F4F2F0]">
                    {shortVenueName(v.name)}
                  </span>
                  <span className="font-mono text-[11px] text-[#E4F222]">
                    {(v.apyBps / 100).toFixed(2)}%
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function SingleRailSvg() {
  const uid = useId().replace(/:/g, "");
  const fiberGradId = `${uid}-rail-fiber`;
  const cometGradId = `${uid}-rail-comet`;
  const railPath = "M 4 32 L 88 32";

  return (
    <svg
      viewBox="0 0 96 64"
      className="h-12 w-full select-none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={fiberGradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#F4FC88" />
          <stop offset="100%" stopColor="var(--accent)" />
        </linearGradient>
        <radialGradient id={cometGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F4FC88" stopOpacity="0.9" />
          <stop offset="45%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <path
        d={railPath}
        stroke="var(--border-strong)"
        strokeWidth="6"
        strokeLinecap="round"
        opacity="0.45"
      />
      <path
        d={railPath}
        stroke="var(--accent)"
        strokeWidth="9"
        strokeLinecap="round"
        opacity="0.14"
      />
      <path
        d={railPath}
        stroke="var(--accent)"
        strokeWidth="4"
        strokeLinecap="round"
        opacity="0.28"
      />
      <path
        d={railPath}
        stroke={`url(#${fiberGradId})`}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M 80 25 L 89 32 L 80 39"
        stroke="var(--accent)"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <g
        className="svg-comet"
        style={{
          offsetPath: `path("${railPath}")`,
          animationDuration: "1.6s",
          animationDelay: "-0.4s",
        }}
      >
        <ellipse cx="0" cy="0" rx="13" ry="5.5" fill={`url(#${cometGradId})`} />
        <rect x="-5" y="-1.5" width="10" height="3" rx="1.5" fill="#FFFFFF" />
      </g>
    </svg>
  );
}

function buildFlowCurvePath(targetY: number, centerY: number): string {
  return `M 4 ${centerY} C 48 ${centerY}, 54 ${targetY}, 106 ${targetY}`;
}

export function FlowConnectorSvg({
  hoveredIndex = null,
  count = 4,
}: {
  hoveredIndex?: number | null;
  count?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const fiberGradId = `${uid}-flow-fiber`;
  const cometGradId = `${uid}-flow-comet`;

  const height = Math.max(240, count * 36);
  const centerY = height / 2;
  const padY = 22;
  const step = count > 1 ? (height - padY * 2) / (count - 1) : 0;
  const targets = Array.from({ length: count }, (_, i) =>
    Math.round(padY + i * step)
  );

  return (
    <svg
      viewBox={`0 0 112 ${height}`}
      className="h-full min-h-[240px] w-full select-none"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={fiberGradId} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.45" />
          <stop offset="50%" stopColor="#F4FC88" />
          <stop offset="100%" stopColor="var(--accent)" />
        </linearGradient>
        <radialGradient id={cometGradId} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#F4FC88" stopOpacity="0.9" />
          <stop offset="45%" stopColor="var(--accent)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle cx="6" cy={centerY} r="7" fill="var(--accent)" opacity="0.22" />
      <circle cx="6" cy={centerY} r="4.5" fill="var(--accent)" />

      {targets.map((y, idx) => {
        const d = buildFlowCurvePath(y, centerY);
        const isFocused = hoveredIndex === null || hoveredIndex === idx;
        const isActive = hoveredIndex === idx;
        return (
          <g
            key={y}
            style={{
              opacity: isFocused ? 1 : 0.2,
              transition: "opacity 160ms ease",
            }}
          >
            <path
              d={d}
              stroke="var(--border-strong)"
              strokeWidth={isActive ? 5 : 3.5}
              strokeLinecap="round"
              opacity="0.4"
            />
            <path
              d={d}
              stroke="var(--accent)"
              strokeWidth="7"
              strokeLinecap="round"
              opacity={isActive ? 0.24 : 0.1}
            />
            <path
              d={d}
              stroke={isActive ? "var(--accent)" : `url(#${fiberGradId})`}
              strokeWidth={isActive ? 2.2 : 1.5}
              strokeLinecap="round"
            />
            <g
              className="svg-comet"
              style={{
                offsetPath: `path("${d}")`,
                animationDuration: isActive ? "1.35s" : `${1.9 + (idx % 4) * 0.25}s`,
                animationDelay: `${-0.35 * idx}s`,
              }}
            >
              <ellipse
                cx="0"
                cy="0"
                rx={isActive ? 12 : 9}
                ry={isActive ? 4.8 : 3.8}
                fill={`url(#${cometGradId})`}
              />
              <rect
                x={isActive ? -5 : -4}
                y={isActive ? -1.5 : -1.2}
                width={isActive ? 10 : 8}
                height={isActive ? 3 : 2.4}
                rx="1.5"
                fill="#FFFFFF"
              />
            </g>
            <circle
              cx="106"
              cy={y}
              r={isActive ? 6 : 4.5}
              fill="var(--accent)"
              opacity="0.2"
            />
            <circle
              cx="106"
              cy={y}
              r={isActive ? 4 : 3}
              fill="var(--accent)"
            />
          </g>
        );
      })}
    </svg>
  );
}

const GATE_XS = [115, 335, 555, 775] as const;

export function SecurityGateSvg({ scenario }: { scenario: SecurityScenario }) {
  const uid = useId().replace(/:/g, "");
  const dropId = `${uid}-sec-drop`;
  const bevelId = `${uid}-sec-bevel`;
  const discId = `${uid}-sec-disc`;
  const bloomId = `${uid}-sec-bloom`;
  const cometGradId = `${uid}-sec-comet`;

  const getNodeState = (idx: number): "pass" | "halt" | "warn" | "dim" => {
    if (scenario === "normal") return "pass";
    if (scenario === "overcap") {
      if (idx < 2) return "pass";
      if (idx === 2) return "halt";
      return "dim";
    }
    if (scenario === "shock") {
      if (idx === 0) return "pass";
      if (idx === 1) return "halt";
      return "dim";
    }
    if (idx === 0) return "pass";
    if (idx === 1) return "warn";
    if (idx === 2) return "halt";
    return "pass";
  };

  const getColor = (state: "pass" | "halt" | "warn" | "dim") => {
    if (state === "pass") return "#E4F222";
    if (state === "halt") return "#FF5A52";
    if (state === "warn") return "#F59E0B";
    return "#4A463F";
  };

  const trackEnd = scenario === "normal" ? 775 : scenario === "shock" ? 335 : 555;
  const trackColor =
    scenario === "normal"
      ? "#E4F222"
      : scenario === "overcap" || scenario === "shock"
        ? "#FF5A52"
        : "#F59E0B";
  const trackPath = `M 48 64 L ${trackEnd} 64`;

  return (
    <div
      style={{ contain: "layout paint" }}
      className="w-full overflow-hidden rounded-xl border border-[#2B2925] bg-[#11100E] px-4 py-3"
    >
      <svg
        viewBox="0 0 880 128"
        className="h-24 w-full select-none sm:h-28"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <radialGradient id={dropId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#000000" stopOpacity="0.65" />
            <stop offset="65%" stopColor="#000000" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={bevelId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="rgba(255,255,255,0.28)" />
            <stop offset="100%" stopColor="rgba(255,255,255,0.03)" />
          </linearGradient>
          <linearGradient id={discId} x1="0%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#22201D" />
            <stop offset="100%" stopColor="#12110F" />
          </linearGradient>
          <radialGradient id={bloomId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={trackColor} stopOpacity="0.22" />
            <stop offset="100%" stopColor={trackColor} stopOpacity="0" />
          </radialGradient>
          <radialGradient id={cometGradId} cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={trackColor} stopOpacity="0.9" />
            <stop offset="45%" stopColor={trackColor} stopOpacity="0.35" />
            <stop offset="100%" stopColor={trackColor} stopOpacity="0" />
          </radialGradient>
        </defs>

        <ellipse cx="440" cy="64" rx="340" ry="52" fill={`url(#${bloomId})`} />

        <line
          x1="48"
          y1="64"
          x2="832"
          y2="64"
          stroke="#070706"
          strokeWidth="8"
          strokeLinecap="round"
        />
        <line
          x1="48"
          y1="64"
          x2="832"
          y2="64"
          stroke="#2A2723"
          strokeWidth="2"
          strokeLinecap="round"
        />

        <path
          d={trackPath}
          stroke={trackColor}
          strokeWidth="10"
          strokeLinecap="round"
          opacity="0.12"
        />
        <path
          d={trackPath}
          stroke={trackColor}
          strokeWidth="4.5"
          strokeLinecap="round"
          opacity="0.28"
        />
        <path
          d={trackPath}
          stroke={trackColor}
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <g
          key={`comet-${scenario}`}
          className="svg-comet"
          style={{
            offsetPath: `path("${trackPath}")`,
            animationDuration: scenario === "normal" ? "2.2s" : "1.7s",
            animationDelay: "0s",
          }}
        >
          <ellipse cx="0" cy="0" rx="16" ry="6.5" fill={`url(#${cometGradId})`} />
          <rect x="-6" y="-1.6" width="12" height="3.2" rx="1.6" fill="#FFFFFF" />
        </g>

        {GATE_XS.map((cx, idx) => {
          const state = getNodeState(idx);
          const color = getColor(state);
          return (
            <g
              key={cx}
              transform={`translate(${cx}, 64)`}
              style={{
                opacity: state === "dim" ? 0.35 : 1,
                transition: "opacity 160ms ease",
              }}
            >
              {(state === "halt" || state === "warn") && (
                <circle
                  r="30"
                  stroke={color}
                  strokeWidth="1.5"
                  className="svg-sonar-ring"
                />
              )}
              <circle cy="6" r="38" fill={`url(#${dropId})`} />
              <circle
                r="29"
                fill={`url(#${discId})`}
                stroke={state === "dim" ? `url(#${bevelId})` : color}
                strokeWidth={state === "dim" ? "1.3" : "1.8"}
              />
              <circle
                r="22"
                stroke={color}
                strokeWidth="1.2"
                strokeDasharray="6 5"
                opacity="0.75"
                className={
                  state === "pass"
                    ? "svg-spin-origin animate-spin-slow"
                    : undefined
                }
              />
              {state === "pass" && (
                <path
                  d="M -7 0 L -2 5 L 8 -6"
                  stroke={color}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              {state === "halt" && (
                <path
                  d="M -6 -6 L 6 6 M 6 -6 L -6 6"
                  stroke={color}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                />
              )}
              {state === "warn" && (
                <g stroke={color} strokeWidth="2.4" strokeLinecap="round">
                  <line x1="0" y1="-7" x2="0" y2="1" />
                  <circle cx="0" cy="6" r="1.2" fill={color} />
                </g>
              )}
              {state === "dim" && <circle r="4" fill="#5A564E" />}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
