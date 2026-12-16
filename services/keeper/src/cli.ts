import { runKeeperCycle } from "./keeper";

async function main() {
  const args = process.argv.slice(2);
  const live = args.includes("--live");
  const routerId = process.env.VANE_ROUTER_ID ?? "";
  if (!routerId) {
    console.error("Missing VANE_ROUTER_ID env var.");
    process.exit(1);
  }

  const res = await runKeeperCycle({
    STELLAR_RPC_URL: process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
    STELLAR_NETWORK_PASSPHRASE:
      process.env.STELLAR_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
    VANE_ROUTER_ID: routerId,
    ALLOCATOR_SECRET: process.env.ALLOCATOR_SECRET,
    DRY_RUN: live ? "false" : "true",
    MIN_REBALANCE_USD: process.env.MIN_REBALANCE_USD ?? "25",
    TELEGRAM_BOT_TOKEN: process.env.TELEGRAM_BOT_TOKEN,
    TELEGRAM_CHAT_ID: process.env.TELEGRAM_CHAT_ID,
    DISCORD_WEBHOOK_URL: process.env.DISCORD_WEBHOOK_URL,
  } as unknown as Parameters<typeof runKeeperCycle>[0]);

  console.log(
    JSON.stringify(
      res,
      (_k, v) => (typeof v === "bigint" ? v.toString() : v),
      2
    )
  );
}

void main();
