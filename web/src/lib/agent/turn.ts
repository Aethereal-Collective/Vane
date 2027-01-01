import { answerEmpty, answerGuardrail, answerYieldPromise } from "./guardrails.js";
import {
  answerCompareYields,
  answerHelp,
  answerPortfolio,
  answerSafety,
} from "./insight-intents.js";
import {
  answerDocs,
  answerHomeSection,
  answerLegal,
  answerOperatorConsole,
  answerVaultTab,
  answerVerify,
} from "./navigation-intents.js";
import {
  answerCompactNumbers,
  answerCurrency,
  answerDisconnect,
  answerHideBalances,
  answerSlippage,
  answerTheme,
} from "./settings-intents.js";
import { isIndonesianQuery } from "./text.js";
import { defaultMcpCall } from "./tools.js";
import type { AgentContext, AgentReply, AgentTurn } from "./types.js";
import {
  answerCancelRedeem,
  answerDeposit,
  answerFaucet,
  answerHarvest,
  answerRequestRedeem,
  answerTransfer,
  answerWithdraw,
  answerZap,
} from "./vault-intents.js";

/** Checked from top to bottom, and the first answer wins. Guardrails stay first. */
const INTENTS: Array<(turn: AgentTurn) => Promise<AgentReply | null>> = [
  answerEmpty,
  answerGuardrail,
  answerYieldPromise,
  answerSlippage,
  answerCompactNumbers,
  answerRequestRedeem,
  answerCancelRedeem,
  answerFaucet,
  answerHarvest,
  answerTransfer,
  answerCurrency,
  answerTheme,
  answerHideBalances,
  answerDisconnect,
  answerVerify,
  answerLegal,
  answerHomeSection,
  answerDocs,
  answerOperatorConsole,
  answerVaultTab,
  answerZap,
  answerWithdraw,
  answerDeposit,
  answerPortfolio,
  answerSafety,
  answerCompareYields,
];

export async function runVaneAgentTurn(
  rawQuery: string,
  context: AgentContext,
): Promise<AgentReply> {
  const query = rawQuery
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 800);
  const lower = query.toLowerCase();
  const turn: AgentTurn = {
    query,
    lower,
    isId: isIndonesianQuery(lower),
    context,
    traces: [],
    mcpCall: context.mcpCall ?? defaultMcpCall,
    onToolEvent: context.onToolEvent,
  };
  for (const intent of INTENTS) {
    const reply = await intent(turn);
    if (reply) return reply;
  }
  return answerHelp(turn);
}
