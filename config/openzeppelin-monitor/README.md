# Vane Real-Time Stellar Monitor (OpenZeppelin Monitor)

Official OpenZeppelin Monitor (`OpenZeppelin/openzeppelin-monitor`) configuration for tracking VaneRouter events and privileged function invocations on Stellar Soroban in real time (~5s ledger cadence).

## Run

```bash
export TELEGRAM_BOT_TOKEN="..."
export TELEGRAM_CHAT_ID="..."
export DISCORD_WEBHOOK_URL="..."
export GUARDIAN_WEBHOOK_URL="..."

docker compose up -d
```

For Stellar Mainnet, update `networks` in `config/monitors/vane_router_guardian.json` to `["stellar_mainnet"]` and replace the router address with the Mainnet deployment ID.
