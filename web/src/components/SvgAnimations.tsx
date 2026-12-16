import { useId, useMemo, useState } from "react";
import type { VenueRiskInput } from "../lib/risk";
import { PROTOCOL_LOGOS, ProtocolLogo, getVenueLogoPath } from "./ProtocolLogo";

export type SecurityScenario = "normal" | "overcap" | "impaired" | "shock";

const TIER_RAILS = [
  { tier: 1 as const, y: 52,  title: "Tier A · Core",      sub: "15-25% cap", color: "#E4F222", dur: "2.1s", delay: "-0.2s" },
  { tier: 2 as const, y: 130, title: "Tier B · RWA & LP",  sub: "12% cap",    color: "#2DD4BF", dur: "2.4s", delay: "-0.9s" },
  { tier: 3 as const, y: 208, title: "Tier C · Satellite", sub: "5-6% cap",   color: "#F59E0B", dur: "2.6s", delay: "-1.5s" },
] as const;

function buildHeroCurvePath(targetY: number): string {
  return `M 294 130 C 354 130, 364 ${targetY}, 420 ${targetY}`;
}

export function HeroCircuitSvg({
  venues = [],
  totalAssets = 1,
  idlePct = 10,
}: {
  venues?: VenueRiskInput[];
  totalAssets?: number;
  idlePct?: number;
}) {
  const uid = useId().replace(/:/g, "");
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3 | null>(null);
  const [hoveredTier, setHoveredTier] = useState<1 | 2 | 3 | null>(null);

  const dropId = `${uid}-drop`;
  const bevelId = `${uid}-bevel`;
  const discId = `${uid}-disc`;
  const fiberGradId = `${uid}-fiber`;
  const usdcBloomId = `${uid}-usdc-bloom`;
  const coreBloomId = `${uid}-core-bloom`;
  const voltCometId = `${uid}-comet-volt`;
  const blueCometId = `${uid}-comet-blue`;
  const usdcClipId = `${uid}-usdc-clip`;
  const ingressPath = "M 110 130 L 200 130";

  const activeTier = hoveredTier ?? selectedTier;

  const tierStats = useMemo(() => {
    const denom = totalAssets > 0 ? totalAssets : 1;
    return TIER_RAILS.map((rail) => {
      const group = venues.filter((v) => v.riskTier === rail.tier);
      const sumAssets = group.reduce((acc, v) => acc + v.realAssets, 0);
      const pct = (sumAssets / denom) * 100;
      const weightedApy =
        sumAssets > 0
          ? group.reduce((acc, v) => acc + v.apyBps * v.realAssets, 0) / sumAssets
          : group.length > 0
            ? group.reduce((acc, v) => acc + v.apyBps, 0) / group.length
            : 0;
      return {
        ...rail,
        count: group.length,
        pct,
        apyPct: weightedApy / 100,
      };
    });
  }, [venues, totalAssets]);

  const visibleVenues = useMemo(() => {
    if (selectedTier === null) return venues;
    return venues.filter((v) => v.riskTier === selectedTier);
  }, [venues, selectedTier]);

  return (
    <div
      style={{ contain: "layout paint" }}
      className="w-full overflow-hidden rounded-2xl border border-[#2B2925] bg-[#11100E]"
    >
      <svg
        viewBox="0 0 680 260"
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

          {TIER_RAILS.map((rail) => (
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
        <circle cx="74" cy="130" r="72" fill={`url(#${usdcBloomId})`} />
        <circle cx="248" cy="130" r="118" fill={`url(#${coreBloomId})`} />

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

        {/* 3 Scalable Risk-Tier Conduits */}
        {tierStats.map((rail) => {
          const d = buildHeroCurvePath(rail.y);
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
        <g transform="translate(74, 130)">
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
            href={PROTOCOL_LOGOS.usdc}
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
            USDC
          </text>
        </g>

        {/* Center Vane Reactor Core */}
        <g transform="translate(248, 130)">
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

        {/* 3 Scalable Risk-Tier Nodes (Constant Geometry for 10 or 100+ Protocols) */}
        {tierStats.map((rail) => {
          const isFocused = activeTier === null || activeTier === rail.tier;
          const isHighlighted = activeTier === rail.tier;
          return (
            <g
              key={`tier-node-${rail.tier}`}
              transform={`translate(420, ${rail.y - 29})`}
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
                width="244"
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
                {rail.count} venues · {rail.sub}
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

      {/* Scalable Protocol Roster Strip */}
      <div className="border-t border-[#26231F] bg-[#141210] px-4 py-3">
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
            {tierStats.map((t) => (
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
                {v.name.split(" ")[0]}
              </span>
              <span className="font-mono text-[11px] text-[#E4F222]">
                {(v.apyBps / 100).toFixed(2)}%
              </span>
            </div>
          ))}
        </div>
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
