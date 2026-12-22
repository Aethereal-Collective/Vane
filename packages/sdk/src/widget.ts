import type { WidgetOptions } from "./types";

export function buildVaneWidgetUrl(options: WidgetOptions): string {
  const base = (options.baseUrl ?? "https://vane.aethereal.top").replace(/\/+$/, "");
  const params = new URLSearchParams();
  params.set("partner", String(Math.max(1, Math.floor(options.partnerId))));
  if (options.theme) params.set("theme", options.theme);
  if (options.defaultAmount != null && options.defaultAmount > 0) {
    params.set("amount", String(options.defaultAmount));
  }
  if (options.compact) params.set("compact", "1");
  return `${base}/vaults?${params.toString()}`;
}

export function createVaneWidgetIframeHtml(options: WidgetOptions): string {
  const src = buildVaneWidgetUrl(options);
  return `<iframe src="${src}" title="Vane USDC Vault" style="width:100%;min-height:540px;border:0;border-radius:12px;" allow="clipboard-write"></iframe>`;
}
