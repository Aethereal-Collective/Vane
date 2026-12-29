#!/usr/bin/env node
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { executeCli, parseCliArgs } from "./commands";

function loadFallbackRouterId(): string {
  if (process.env.VANE_ROUTER_ID) return process.env.VANE_ROUTER_ID;
  const envPath = resolve(process.cwd(), "../../web/.env");
  if (existsSync(envPath)) {
    const text = readFileSync(envPath, "utf8").replace(/^\uFEFF/, "");
    const match = text.match(/^VITE_VANE_ROUTER_ID=(.+)$/m);
    if (match?.[1]) return match[1].trim();
  }
  return "";
}

async function main() {
  const parsed = parseCliArgs(process.argv.slice(2));
  if (parsed.command === "help") {
    console.log(
      "Vane Operator CLI\nCommands: status, adapters, roles, position <ADDR>, harvest, check-anchor, reset-anchor, deposit <USER> <AMT> [PARTNER_ID], route-to <ADAPTER> <MAX>, exit-leg <ADAPTER>, rebalance <FROM> <TO> <AMT>, pause <true|false>, force-impair <ADAPTER>, impair-unwind <ADAPTER>, accept-cap <ADAPTER>, revoke-cap <ADAPTER>, sweep-excess <TO>, sweep-other <TOKEN> <TO>\nFlags: --dry-run (default), --send"
    );
    return;
  }

  const routerId = loadFallbackRouterId();
  if (!routerId) {
    console.error("Missing VANE_ROUTER_ID (and not found in web/.env).");
    process.exit(1);
  }

  const out = await executeCli(parsed, {
    rpcUrl: process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
    passphrase: process.env.STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
    routerId,
    operatorSecret: process.env.VANE_OPERATOR_SECRET,
  });

  console.log(
    JSON.stringify(
      out,
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    )
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
