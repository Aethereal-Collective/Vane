import type { VaultId } from "../config.js";

export interface AgentToolTrace {
  tool: string;
  args: Record<string, unknown>;
  status: "ok" | "error";
  latencyMs: number;
  summary: string;
}

export type AgentVaultTabId =
  "overview" | "markets" | "breakdown" | "position" | "rebalancing" | "activity";

export type AgentActionKind =
  | "open_vault"
  | "open_vault_tab"
  | "prefill_deposit"
  | "prefill_withdraw"
  | "prefill_transfer"
  | "request_redeem"
  | "execute_harvest"
  | "claim_faucet"
  | "cancel_redeem"
  | "set_currency"
  | "set_slippage"
  | "set_theme"
  | "toggle_hide_balances"
  | "toggle_compact_numbers"
  | "open_risk"
  | "open_docs"
  | "open_legal"
  | "open_home_section"
  | "open_ops"
  | "open_verify"
  | "open_home"
  | "connect_wallet"
  | "disconnect_wallet";

export interface AgentAction {
  label: string;
  kind: AgentActionKind;
  vaultId?: VaultId;
  vaultTab?: AgentVaultTabId;
  amount?: string;
  /** What `amount` counts in a withdrawal. */
  unit?: "assets" | "shares";
  percent?: 10 | 25 | 50 | 75 | 100;
  payAsset?: VaultId;
  recipient?: string;
  currency?: string;
  slippageBps?: number;
  theme?: "dark" | "light";
  contractId?: string;
  legalDoc?: "terms" | "risk" | "privacy" | "verify";
  docChapter?: "overview" | "security" | "api";
  sectionId?: "simulator" | "attack-lab" | "faq";
}

export interface AgentVaultUserSnapshot {
  shares: number;
  assetBalance: number;
  currentValue: number;
  costBasis: number | null;
  netProfit: number | null;
  pendingRedeem: number;
  sharePrice: number;
  apyPct: number;
}

export interface AgentClientSnapshot {
  activeVaultId: VaultId;
  activeTab?: string;
  walletAddr: string;
  currency: string;
  theme: "dark" | "light";
  hideBalances: boolean;
  vaults: Partial<Record<VaultId, AgentVaultUserSnapshot>>;
}

export interface AgentReply {
  text: string;
  toolTraces: AgentToolTrace[];
  actions: AgentAction[];
  suggestions: string[];
  mode?: "llm+mcp" | "mcp-fallback";
  model?: string;
  guardrailBlocked?: boolean;
}

export interface AgentToolEvent {
  id: string;
  tool: string;
  status: "pending" | "complete" | "error";
  summary?: string;
  latencyMs?: number;
}

export interface AgentContext {
  activeVaultId: VaultId;
  walletAddr: string;
  mcpCall?: McpTransport;
  onToolEvent?: (ev: AgentToolEvent) => void;
  clientSnapshot?: AgentClientSnapshot;
}

export interface AgentAssistQueryContext extends AgentContext {
  sessionId?: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  fetchImpl?: typeof fetch;
}

export type McpTransport = (
  toolName: string,
  args: Record<string, unknown>,
) => Promise<Record<string, unknown>>;

export interface AgentTurn {
  query: string;
  lower: string;
  isId: boolean;
  context: AgentContext;
  traces: AgentToolTrace[];
  mcpCall: McpTransport;
  onToolEvent?: (ev: AgentToolEvent) => void;
}
