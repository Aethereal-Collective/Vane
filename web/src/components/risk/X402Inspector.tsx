import { StatusIcon } from "@/components/motion/status-icon";
import { Terminal } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import type { Dispatch, SetStateAction } from "react";
import { Skeleton } from "skullet/react";
import { executeX402Payment, type LiveVaultState } from "../../lib/stellar";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

interface X402InspectorProps {
  vault: LiveVaultState | null;
  apiLoading: boolean;
  apiStatus: number | null;
  activeEndpoint: "exposure" | "challenge" | "paid";
  callApi: (
    endpoint: "exposure" | "challenge" | "paid",
    path: string,
    txProof?: string,
  ) => Promise<void>;
  txProofInput: string;
  setTxProofInput: Dispatch<SetStateAction<string>>;
  walletAddr: string;
  onConnect: (() => void) | undefined;
  setApiLoading: Dispatch<SetStateAction<boolean>>;
  setApiStatus: Dispatch<SetStateAction<number | null>>;
  setApiBody: Dispatch<SetStateAction<string>>;
  apiBody: string;
}

export function X402Inspector({
  vault,
  apiLoading,
  apiStatus,
  activeEndpoint,
  callApi,
  txProofInput,
  setTxProofInput,
  walletAddr,
  onConnect,
  setApiLoading,
  setApiStatus,
  setApiBody,
  apiBody,
}: X402InspectorProps) {
  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
      <Card className="lg:col-span-5">
        <CardContent className="divide-y divide-[var(--border)] p-0">
          <div className="p-4">
            <div className="font-mono text-xs text-[var(--accent)]">Soroban Router</div>
            <div className="mt-1 text-sm font-semibold text-[var(--fg)]">On-Chain Accounting</div>
            <p className="mt-1 text-xs text-[var(--fg-body)]">
              {vault ? `${vault.adapterCount} live CPI adapters` : "Live CPI adapters"} with hard
              caps, rolling price anchor, and a redemption queue.
            </p>
          </div>

          <div className="p-4">
            <div className="font-mono text-xs text-[var(--accent)]">Vault Exposure API</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
              GET /api/v1/vault/exposure
            </div>
            <p className="mt-1 text-xs text-[var(--fg-body)]">
              Free public JSON endpoint returning live collateral weights, caps, and pool depths.
            </p>
          </div>

          <div className="p-4">
            <div className="font-mono text-xs text-[var(--accent)]">Agent Risk Graph (x402)</div>
            <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
              GET /api/v1/agent/risk-graph
            </div>
            <p className="mt-1 text-xs text-[var(--fg-body)]">
              HTTP 402 USDC challenge endpoint returning full A-F dependency stacks for AI agents.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Live API Tester */}
      <Card className="lg:col-span-7">
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent)]" />
            <CardTitle className="text-sm">Live Risk Graph API Inspector</CardTitle>
          </div>
          {(apiLoading || apiStatus !== null) && (
            <div className="flex items-center gap-2">
              <StatusIcon
                size={16}
                decorative
                status={
                  apiLoading
                    ? "syncing"
                    : apiStatus === 200
                      ? "success"
                      : apiStatus === 402
                        ? "warning"
                        : "error"
                }
              />
              {apiStatus !== null && (
                <Badge
                  variant={
                    apiStatus === 200 ? "positive" : apiStatus === 402 ? "warning" : "danger"
                  }
                >
                  HTTP {apiStatus}
                </Badge>
              )}
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={activeEndpoint === "exposure" ? "accent" : "outline"}
              disabled={apiLoading}
              onClick={() => void callApi("exposure", "/api/v1/vault/exposure")}
              className="font-mono text-xs"
            >
              Free Exposure (Live RPC)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={activeEndpoint === "challenge" ? "accent" : "outline"}
              disabled={apiLoading}
              onClick={() => void callApi("challenge", "/api/v1/agent/risk-graph")}
              className="font-mono text-xs"
            >
              x402 Challenge (402)
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              value={txProofInput}
              onChange={(e) => setTxProofInput(e.target.value)}
              placeholder="Paste 64-hex TX hash for X-PAYMENT"
              className="h-9 min-w-[260px] flex-1 rounded-lg border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs font-normal focus-visible:ring-1"
            />
            <Button
              type="button"
              size="sm"
              variant={activeEndpoint === "paid" ? "default" : "outline"}
              disabled={apiLoading || !txProofInput.trim()}
              onClick={() => void callApi("paid", "/api/v1/agent/risk-graph", txProofInput)}
              className="font-mono text-xs"
            >
              Verify TX (x402)
            </Button>
            <Button
              type="button"
              size="sm"
              variant="accent"
              disabled={apiLoading}
              onClick={async () => {
                if (!walletAddr) {
                  onConnect?.();
                  return;
                }
                setApiLoading(true);
                try {
                  const hash = await executeX402Payment(
                    walletAddr,
                    "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL",
                  );
                  setTxProofInput(hash);
                  await callApi("paid", "/api/v1/agent/risk-graph", hash);
                } catch (err) {
                  setApiStatus(402);
                  setApiBody(
                    JSON.stringify(
                      {
                        error: "Wallet x402 payment failed",
                        detail: err instanceof Error ? err.message : String(err),
                      },
                      null,
                      2,
                    ),
                  );
                  setApiLoading(false);
                }
              }}
              className="font-mono text-xs"
            >
              {walletAddr ? "Pay 0.01 XLM & Unlock" : "Connect Wallet (x402)"}
            </Button>
          </div>

          <Skeleton loading={apiLoading && !apiBody}>
            <AnimatePresence mode="wait" initial={false}>
              <motion.pre
                tabIndex={0}
                key={`${activeEndpoint}-${apiStatus}-${apiBody.length}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                className="max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]"
              >
                {apiBody ||
                  '{\n  "vault": "Vane USDC Vault",\n  "blendedApyBps": 633,\n  "totalAssets": 25747100000\n}'}
              </motion.pre>
            </AnimatePresence>
          </Skeleton>
        </CardContent>
      </Card>
    </div>
  );
}
