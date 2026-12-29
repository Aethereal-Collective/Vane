export type AlertSeverity = "INFO" | "WARN" | "CRITICAL";

export interface AlertPayload {
  severity: AlertSeverity;
  title: string;
  details: string;
}

export interface AlertConfig {
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
  DISCORD_WEBHOOK_URL?: string;
}

export async function dispatchAlert(
  payload: AlertPayload,
  cfg: AlertConfig
): Promise<{ sentTelegram: boolean; sentDiscord: boolean }> {
  const formatted = `[Vane Keeper][${payload.severity}] ${payload.title}\n${payload.details}`;
  let sentTelegram = false;
  let sentDiscord = false;

  if (cfg.TELEGRAM_BOT_TOKEN && cfg.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${cfg.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cfg.TELEGRAM_CHAT_ID,
            text: formatted,
          }),
        }
      );
      sentTelegram = res.ok;
    } catch {
      sentTelegram = false;
    }
  }

  if (cfg.DISCORD_WEBHOOK_URL) {
    try {
      const res = await fetch(cfg.DISCORD_WEBHOOK_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: formatted }),
      });
      sentDiscord = res.ok;
    } catch {
      sentDiscord = false;
    }
  }

  return { sentTelegram, sentDiscord };
}
