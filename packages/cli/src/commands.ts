import {
  Account,
  Address,
  Contract,
  Keypair,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import { withRpcRetry } from "./rpcRetry";

export interface CliConfig {
  rpcUrl: string;
  passphrase: string;
  routerId: string;
  operatorSecret?: string;
}

export interface ParsedCommand {
  command: string;
  args: string[];
  send: boolean;
}

export interface PreparedCall {
  readOnly: boolean;
  method: string;
  args: xdr.ScVal[];
  argSummary: unknown[];
}

export function parseCliArgs(argv: string[]): ParsedCommand {
  const send = argv.includes("--send");
  const clean = argv.filter((a) => a !== "--send" && a !== "--dry-run");
  const [command = "help", ...args] = clean;
  return { command, args, send };
}

export function buildCommandCall(parsed: ParsedCommand): PreparedCall {
  const { command, args } = parsed;

  switch (command) {
    case "status":
      return { readOnly: true, method: "get_vault_state", args: [], argSummary: [] };
    case "adapters":
      return { readOnly: true, method: "get_adapters", args: [], argSummary: [] };
    case "roles":
      return { readOnly: true, method: "get_roles", args: [], argSummary: [] };
    case "position": {
      const [user] = args;
      if (!user) throw new Error("Usage: position <USER_ADDRESS>");
      return {
        readOnly: true,
        method: "get_user_position",
        args: [new Address(user).toScVal()],
        argSummary: [user],
      };
    }
    case "harvest":
      return { readOnly: false, method: "harvest_and_accrue", args: [], argSummary: [] };
    case "check-anchor":
      return { readOnly: false, method: "check_price_anchor", args: [], argSummary: [] };
    case "reset-anchor":
      return { readOnly: false, method: "reset_price_anchor", args: [], argSummary: [] };
    case "route-to": {
      const [adapter, maxStr] = args;
      if (!adapter || !maxStr || !/^[1-9]\d*$/.test(maxStr)) {
        throw new Error("Usage: route-to <ADAPTER_ID> <MAX_AMOUNT_STROOPS>");
      }
      return {
        readOnly: false,
        method: "route_to",
        args: [new Address(adapter).toScVal(), nativeToScVal(BigInt(maxStr), { type: "i128" })],
        argSummary: [adapter, maxStr],
      };
    }
    case "deposit": {
      const [user, amountStr, partner = "0"] = args;
      if (!user || !/^[1-9]\d*$/.test(amountStr ?? "") || !/^\d+$/.test(partner)) {
        throw new Error("Usage: deposit <USER_ADDRESS> <AMOUNT_STROOPS> [PARTNER_ID]");
      }
      return {
        readOnly: false,
        method: "deposit_with_partner",
        args: [
          new Address(user).toScVal(),
          nativeToScVal(BigInt(amountStr), { type: "i128" }),
          nativeToScVal(1n, { type: "i128" }),
          nativeToScVal(Number(partner), { type: "u32" }),
        ],
        argSummary: [user, amountStr, partner],
      };
    }
    case "exit-leg": {
      const [adapter] = args;
      if (!adapter) throw new Error("Usage: exit-leg <ADAPTER_ID>");
      return {
        readOnly: true,
        method: "exit_leg",
        args: [new Address(adapter).toScVal()],
        argSummary: [adapter],
      };
    }
    case "rebalance": {
      const [from, to, amountStr] = args;
      if (!from || !to || !amountStr) {
        throw new Error("Usage: rebalance <FROM_ADAPTER> <TO_ADAPTER> <AMOUNT_STROOPS>");
      }
      const amt = BigInt(amountStr);
      return {
        readOnly: false,
        method: "rebalance",
        args: [
          new Address(from).toScVal(),
          new Address(to).toScVal(),
          nativeToScVal(amt, { type: "i128" }),
        ],
        argSummary: [from, to, amt.toString()],
      };
    }
    case "pause": {
      const flag = args[0];
      if (flag !== "true" && flag !== "false") {
        throw new Error("Usage: pause <true|false>");
      }
      const paused = flag === "true";
      return {
        readOnly: false,
        method: "emergency_pause",
        args: [nativeToScVal(paused, { type: "bool" })],
        argSummary: [paused],
      };
    }
    case "force-impair": {
      const [adapter] = args;
      if (!adapter) throw new Error("Usage: force-impair <ADAPTER_ID>");
      return {
        readOnly: false,
        method: "force_mark_impaired",
        args: [new Address(adapter).toScVal()],
        argSummary: [adapter],
      };
    }
    case "impair-unwind": {
      const [adapter] = args;
      if (!adapter) throw new Error("Usage: impair-unwind <ADAPTER_ID>");
      return {
        readOnly: false,
        method: "mark_impaired_and_unwind",
        args: [new Address(adapter).toScVal()],
        argSummary: [adapter],
      };
    }
    case "accept-cap": {
      const [adapter] = args;
      if (!adapter) throw new Error("Usage: accept-cap <ADAPTER_ID>");
      return {
        readOnly: false,
        method: "accept_cap_increase",
        args: [new Address(adapter).toScVal()],
        argSummary: [adapter],
      };
    }
    case "revoke-cap": {
      const [adapter] = args;
      if (!adapter) throw new Error("Usage: revoke-cap <ADAPTER_ID>");
      return {
        readOnly: false,
        method: "revoke_pending_cap",
        args: [new Address(adapter).toScVal()],
        argSummary: [adapter],
      };
    }
    case "sweep-excess": {
      const [to] = args;
      if (!to) throw new Error("Usage: sweep-excess <TO_ADDRESS>");
      return {
        readOnly: false,
        method: "sweep_excess_tokens",
        args: [new Address(to).toScVal()],
        argSummary: [to],
      };
    }
    case "sweep-other": {
      const [tokenAddr, to] = args;
      if (!tokenAddr || !to) throw new Error("Usage: sweep-other <TOKEN_ID> <TO_ADDRESS>");
      return {
        readOnly: false,
        method: "sweep_other_token",
        args: [new Address(tokenAddr).toScVal(), new Address(to).toScVal()],
        argSummary: [tokenAddr, to],
      };
    }
    default:
      throw new Error(`Unknown command: ${command}`);
  }
}

export const minSharesOut = (previewed: bigint) => {
  const min = (previewed * 9_950n) / 10_000n;
  return min > 0n ? min : 1n;
};

const WRITE_BYTES_HEADROOM = 2_048;
const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

const simulateRawRpc = (rpcUrl: string, txXdr: string) => withRpcRetry(() => simulateOnce(rpcUrl, txXdr));

async function simulateOnce(rpcUrl: string, txXdr: string): Promise<unknown> {
  const res = await fetch(rpcUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: txXdr },
    }),
  });
  if (!res.ok) throw new Error(`Soroban RPC HTTP ${res.status}`);
  const json = (await res.json()) as {
    error?: { message?: string };
    result?: { error?: string; results?: Array<{ xdr?: string }> };
  };
  if (json.error) throw new Error(json.error.message || "RPC error");
  if (json.result?.error) throw new Error(json.result.error);
  const retXdr = json.result?.results?.[0]?.xdr;
  return retXdr ? scValToNative(xdr.ScVal.fromXDR(retXdr, "base64")) : null;
}

export async function executeCli(parsed: ParsedCommand, cfg: CliConfig): Promise<unknown> {
  const call = buildCommandCall(parsed);
  const server = new SorobanRpc.Server(cfg.rpcUrl);
  const contract = new Contract(cfg.routerId);

  if (call.readOnly || !parsed.send) {
    const dummy = new Account(DUMMY_SOURCE, "0");
    const tx = new TransactionBuilder(dummy, { fee: "100", networkPassphrase: cfg.passphrase })
      .addOperation(contract.call(call.method, ...call.args))
      .setTimeout(30)
      .build();
    const decoded = await simulateRawRpc(cfg.rpcUrl, tx.toXDR());
    return {
      mode: call.readOnly ? "read" : "dry-run",
      method: call.method,
      args: call.argSummary,
      result: decoded,
    };
  }

  if (!cfg.operatorSecret) {
    throw new Error("Missing VANE_OPERATOR_SECRET for --send transaction");
  }
  const signer = Keypair.fromSecret(cfg.operatorSecret);
  if (call.method === "deposit_with_partner") {
    // Same limit as the app: at least the previewed shares less 0.5%.
    const probe = new TransactionBuilder(new Account(DUMMY_SOURCE, "0"), {
      fee: "100",
      networkPassphrase: cfg.passphrase,
    })
      .addOperation(contract.call("preview_deposit", call.args[1]))
      .setTimeout(30)
      .build();
    const shares = BigInt(String(await simulateRawRpc(cfg.rpcUrl, probe.toXDR())));
    call.args[2] = nativeToScVal(minSharesOut(shares), { type: "i128" });
  }
  const account = await withRpcRetry(() => server.getAccount(signer.publicKey()));
  const tx = new TransactionBuilder(account, { fee: "100000", networkPassphrase: cfg.passphrase })
    .addOperation(contract.call(call.method, ...call.args))
    .setTimeout(60)
    .build();
  const sim = await withRpcRetry(() => server.simulateTransaction(tx));
  if (SorobanRpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  // A rolled-back exit rehearsal leaves entries that simulation does not count as writes but the network does.
  const res = sim.transactionData.build().resources;
  sim.transactionData.setResources(
    Math.ceil(res.instructions * 1.05),
    res.diskReadBytes,
    res.writeBytes + WRITE_BYTES_HEADROOM
  );
  sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
  const prepared = SorobanRpc.assembleTransaction(tx, sim).build();
  prepared.sign(signer);
  const sent = await server.sendTransaction(prepared);
  if (sent.status === "ERROR") throw new Error(`Transaction rejected: ${sent.hash}`);
  if (sent.status === "TRY_AGAIN_LATER") {
    throw new Error("The network is busy and did not take the transaction. Nothing was sent; try again.");
  }
  // Valid for 60 seconds, so by the end of this loop it has landed or expired.
  for (let i = 0; i < 50; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    const got = await server.getTransaction(sent.hash).catch(() => null);
    if (!got) continue;
    if (got.status === "FAILED") throw new Error(`Transaction failed on-chain: ${sent.hash}`);
    if (got.status === "SUCCESS") {
      return {
        mode: "sent",
        method: call.method,
        hash: sent.hash,
        status: got.status,
        result: got.returnValue ? scValToNative(got.returnValue) : null,
      };
    }
  }
  throw new Error(`No result yet, check before sending again: ${sent.hash}`);
}
