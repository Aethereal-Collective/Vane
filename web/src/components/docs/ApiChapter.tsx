import { Terminal } from "lucide-react";
import { useState } from "react";
import { Skeleton } from "skullet/react";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Input } from "../ui/input";

interface ApiChapterProps {
  onCopy: (text: string) => void;
  copiedId: string;
  apiStatus: number | null;
  apiEndpoint: "exposure" | "challenge" | "paid";
  apiLoading: boolean;
  runApiTest: (
    endpoint: "exposure" | "challenge" | "paid",
    path: string,
    txProof?: string,
  ) => Promise<void>;
  apiBody: string;
}

export function ApiChapter({
  onCopy,
  copiedId,
  apiStatus,
  apiEndpoint,
  apiLoading,
  runApiTest,
  apiBody,
}: ApiChapterProps) {
  const [x402TxInput, setX402TxInput] = useState<string>("");
  const [mcpAction, setMcpAction] = useState<
    "tools_list" | "list_vaults" | "quote_smart_route" | "get_fx_rates"
  >("tools_list");
  const [mcpStatus, setMcpStatus] = useState<number | null>(null);
  const [mcpLatencyMs, setMcpLatencyMs] = useState<number | null>(null);
  const [mcpBody, setMcpBody] = useState<string>("");
  const [mcpLoading, setMcpLoading] = useState<boolean>(false);
  const [mcpClientTab, setMcpClientTab] = useState<"claude" | "cursor" | "antigravity">("claude");
  async function runMcpTest(
    action: "tools_list" | "list_vaults" | "quote_smart_route" | "get_fx_rates",
  ) {
    setMcpAction(action);
    setMcpLoading(true);
    const t0 = performance.now();
    const payload =
      action === "tools_list"
        ? { jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }
        : action === "list_vaults"
          ? {
              jsonrpc: "2.0",
              id: 2,
              method: "tools/call",
              params: { name: "list_vaults", arguments: {} },
            }
          : action === "quote_smart_route"
            ? {
                jsonrpc: "2.0",
                id: 3,
                method: "tools/call",
                params: {
                  name: "quote_smart_route",
                  arguments: { fromAsset: "usdc", toVault: "xlm", amount: 100 },
                },
              }
            : {
                jsonrpc: "2.0",
                id: 4,
                method: "tools/call",
                params: { name: "get_fx_rates", arguments: { toCurrency: "IDR", amountUsd: 100 } },
              };
    try {
      const res = await fetch("/api/mcp", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      setMcpLatencyMs(Math.round(performance.now() - t0));
      setMcpStatus(res.status);
      try {
        setMcpBody(JSON.stringify(JSON.parse(text), null, 2));
      } catch {
        setMcpBody(text);
      }
    } catch (e) {
      setMcpLatencyMs(Math.round(performance.now() - t0));
      setMcpStatus(0);
      setMcpBody(e instanceof Error ? e.message : "Request failed");
    } finally {
      setMcpLoading(false);
    }
  }
  const mcpConnectorConfigs = {
    claude: `{
  "mcpServers": {
    "vane-protocol": {
      "command": "node",
      "args": ["/path/to/Vane/packages/mcp/dist/index.js"],
      "env": {
        "VANE_MCP_URL": "https://vane.aethereal.top/api/mcp"
      }
    }
  }
}`,
    cursor: `{
  "mcpServers": {
    "vane-protocol": {
      "url": "https://vane.aethereal.top/api/mcp"
    }
  }
}`,
    antigravity: `{
  "mcpServers": {
    "vane-protocol": {
      "serverUrl": "https://vane.aethereal.top/api/mcp"
    }
  }
}`,
  };
  const curlExposure = `curl -s https://vane.aethereal.top/api/v1/vault/exposure | jq .`;
  const tsX402Example = `const challenge = await fetch("https://vane.aethereal.top/api/v1/agent/risk-graph");
// HTTP 402 Payment Required -> submit a payment of 0.001 USDC or 0.01 XLM to payTo, then retry:
const paid = await fetch("https://vane.aethereal.top/api/v1/agent/risk-graph", {
  headers: { "X-PAYMENT": "<CONFIRMED_64_HEX_STELLAR_TX_HASH>" }
});
const riskGraph = await paid.json();`;

  return (
    <>
      <Card>
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">Public &amp; x402 Agent Endpoints</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="font-mono text-xs text-[var(--positive)]">HTTP 200 (Free)</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                GET /api/v1/vault/exposure
              </div>
              <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                Returns real-time vault TVL, share price, idle buffer, and per-venue allocation,
                rate and caps.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="font-mono text-xs text-[var(--accent)]">
                HTTP 402 (x402, USDC or XLM)
              </div>
              <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                GET /api/v1/agent/risk-graph
              </div>
              <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                Returns full A-F 5-layer dependency stacks and shared dependencies between venues
                when accompanied by X-PAYMENT proof.
              </p>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-2)] p-4">
              <div className="font-mono text-xs text-[var(--positive)]">MCP 2025-03-26 (Free)</div>
              <div className="mt-1 font-mono text-sm font-semibold text-[var(--fg)]">
                POST /api/mcp
              </div>
              <p className="mt-1.5 text-xs text-[var(--fg-body)]">
                Streamable HTTP JSON-RPC 2.0 server exposing 14 live tools and 3 resources for AI
                agents.
              </p>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span className="font-mono">cURL Example</span>
              <button
                type="button"
                onClick={() => onCopy(curlExposure)}
                className="font-mono text-[var(--accent)] hover:underline"
              >
                {copiedId === curlExposure ? "Copied" : "Copy"}
              </button>
            </div>
            <pre
              tabIndex={0}
              className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]"
            >
              {curlExposure}
            </pre>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs text-[var(--muted)]">
              <span className="font-mono">TypeScript x402 Client</span>
              <button
                type="button"
                onClick={() => onCopy(tsX402Example)}
                className="font-mono text-[var(--accent)] hover:underline"
              >
                {copiedId === tsX402Example ? "Copied" : "Copy"}
              </button>
            </div>
            <pre
              tabIndex={0}
              className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]"
            >
              {tsX402Example}
            </pre>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent)]" />
            <CardTitle className="text-sm">Live Endpoint Tester</CardTitle>
          </div>
          {apiStatus !== null && (
            <Badge
              variant={apiStatus === 200 ? "positive" : apiStatus === 402 ? "warning" : "danger"}
            >
              HTTP {apiStatus}
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={apiEndpoint === "exposure" ? "accent" : "outline"}
              disabled={apiLoading}
              onClick={() => void runApiTest("exposure", "/api/v1/vault/exposure")}
              className="font-mono text-xs"
            >
              Free Exposure
            </Button>
            <Button
              type="button"
              size="sm"
              variant={apiEndpoint === "challenge" ? "accent" : "outline"}
              disabled={apiLoading}
              onClick={() => void runApiTest("challenge", "/api/v1/agent/risk-graph")}
              className="font-mono text-xs"
            >
              x402 Challenge (402)
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="text"
              value={x402TxInput}
              onChange={(e) => setX402TxInput(e.target.value)}
              placeholder="Paste confirmed 64-hex Stellar payment TX hash"
              className="h-9 min-w-[260px] flex-1 rounded-lg border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs font-normal focus-visible:ring-1"
            />
            <Button
              type="button"
              size="sm"
              variant={apiEndpoint === "paid" ? "default" : "outline"}
              disabled={apiLoading || !x402TxInput.trim()}
              onClick={() => void runApiTest("paid", "/api/v1/agent/risk-graph", x402TxInput)}
              className="font-mono text-xs"
            >
              Verify TX (x402)
            </Button>
          </div>

          <Skeleton loading={apiLoading}>
            <pre
              tabIndex={0}
              className="max-h-60 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]"
            >
              {apiBody ||
                '{\n  "vault": "Vane XLM Vault",\n  "sharePrice": 1.000161,\n  "totalAssets": 5092.0167\n}'}
            </pre>
          </Skeleton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div className="flex items-center gap-2">
            <Terminal className="h-4 w-4 text-[var(--accent)]" />
            <CardTitle className="text-sm">Live MCP Playground (14 Tools)</CardTitle>
          </div>
          {mcpStatus !== null && (
            <Badge
              variant={mcpStatus === 200 ? "positive" : mcpStatus === 402 ? "warning" : "danger"}
            >
              HTTP {mcpStatus}
              {mcpLatencyMs !== null ? ` · ${mcpLatencyMs}ms` : ""}
            </Badge>
          )}
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant={mcpAction === "tools_list" && mcpStatus !== null ? "accent" : "outline"}
              disabled={mcpLoading}
              onClick={() => void runMcpTest("tools_list")}
              className="font-mono text-xs"
            >
              tools/list (14)
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mcpAction === "list_vaults" && mcpStatus !== null ? "accent" : "outline"}
              disabled={mcpLoading}
              onClick={() => void runMcpTest("list_vaults")}
              className="font-mono text-xs"
            >
              list_vaults
            </Button>
            <Button
              type="button"
              size="sm"
              variant={
                mcpAction === "quote_smart_route" && mcpStatus !== null ? "accent" : "outline"
              }
              disabled={mcpLoading}
              onClick={() => void runMcpTest("quote_smart_route")}
              className="font-mono text-xs"
            >
              quote_smart_route
            </Button>
            <Button
              type="button"
              size="sm"
              variant={mcpAction === "get_fx_rates" && mcpStatus !== null ? "accent" : "outline"}
              disabled={mcpLoading}
              onClick={() => void runMcpTest("get_fx_rates")}
              className="font-mono text-xs"
            >
              get_fx_rates (IDR)
            </Button>
          </div>

          <Skeleton loading={mcpLoading}>
            <pre
              tabIndex={0}
              className="max-h-72 overflow-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-[11px] leading-relaxed text-[#E5E2DC]"
            >
              {mcpBody ||
                "Click any MCP tool above to send a live JSON-RPC 2.0 request to /api/mcp."}
            </pre>
          </Skeleton>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
          <CardTitle className="text-sm">MCP Client Connector</CardTitle>
          <button
            type="button"
            onClick={() => onCopy(mcpConnectorConfigs[mcpClientTab])}
            className="font-mono text-xs text-[var(--accent)] hover:underline"
          >
            {copiedId === mcpConnectorConfigs[mcpClientTab] ? "Copied" : "Copy Config"}
          </button>
        </CardHeader>
        <CardContent className="space-y-3 p-4">
          <div className="flex flex-wrap gap-1.5 font-mono text-xs">
            {(
              [
                { id: "claude", label: "Claude Desktop" },
                { id: "cursor", label: "Cursor" },
                { id: "antigravity", label: "Antigravity" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setMcpClientTab(tab.id)}
                className={`rounded-lg border px-3 py-1.5 transition-colors ${
                  mcpClientTab === tab.id
                    ? "border-[var(--accent)] bg-[var(--surface-subtle)] font-semibold text-[var(--fg)]"
                    : "border-[var(--border)] text-[var(--muted)] hover:text-[var(--fg)]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]"
          >
            {mcpConnectorConfigs[mcpClientTab]}
          </pre>
        </CardContent>
      </Card>
    </>
  );
}
