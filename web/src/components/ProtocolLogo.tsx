import { cn } from "../lib/utils";

export const PROTOCOL_LOGOS = {
  usdc: "/logos/usdc.svg",
  eur: "/logos/eurc.svg",
  blend: "/logos/blend.svg",
  defindex: "/logos/defindex.svg",
  spectra: "/logos/spectra.svg",
  curve: "/logos/curve.png",
  templar: "/logos/templar.jpg",
  xoxno: "/logos/xoxno.jpg",
  aquarius: "/logos/aquarius.png",
  soroswap: "/logos/soroswap.png",
  zenex: "/logos/zenex.svg",
  axis: "/logos/axis.svg",
  stellar: "/logos/stellar.svg",
} as const;

export function getVenueLogoPath(idOrName: string): string {
  const key = idOrName.toLowerCase();
  if (key.includes("blend")) return PROTOCOL_LOGOS.blend;
  if (key.includes("defindex")) return PROTOCOL_LOGOS.defindex;
  if (key.includes("spectra")) return PROTOCOL_LOGOS.spectra;
  if (key.includes("curve")) return PROTOCOL_LOGOS.curve;
  if (key.includes("templar")) return PROTOCOL_LOGOS.templar;
  if (key.includes("xoxno")) return PROTOCOL_LOGOS.xoxno;
  if (key.includes("aquarius") || key.includes("aqua")) return PROTOCOL_LOGOS.aquarius;
  if (key.includes("soroswap")) return PROTOCOL_LOGOS.soroswap;
  if (key.includes("zenex")) return PROTOCOL_LOGOS.zenex;
  if (key.includes("axis")) return PROTOCOL_LOGOS.axis;
  return PROTOCOL_LOGOS.stellar;
}

interface ProtocolLogoProps {
  src: string;
  alt: string;
  size?: number;
  className?: string;
}

export function ProtocolLogo({
  src,
  alt,
  size = 24,
  className,
}: ProtocolLogoProps) {
  const needsLightBacking = src.toLowerCase().includes("axis");
  return (
    <span
      style={{ width: size, height: size }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--border-strong)] shadow-xs",
        needsLightBacking ? "bg-[#F4F2F0] p-[2px]" : "bg-[#141311]",
        className
      )}
    >
      <img
        src={src}
        alt={alt}
        width={size}
        height={size}
        className={cn(
          "h-full w-full",
          needsLightBacking ? "object-contain" : "object-cover"
        )}
        loading="lazy"
      />
    </span>
  );
}
