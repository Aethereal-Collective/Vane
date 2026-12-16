export type AlertSeverity = "INFO" | "WARN" | "CRITICAL";

export interface AlertPayload {
  severity: AlertSeverity;
  title: string;
  details: string;
}

export interface AlertConfig {
  telegramBotToken?: string;
  telegramChatId?: string;
  discordWebhookUrl?: string;
}

export async function dispatchAlert(
  payload: AlertPayload,
  cfg: AlertConfig
): Promise<{ sentTelegram: boolean; sentDiscord: boolean }> {
  const formatted = `[Vane Keeper][${payload.severity}] ${payload.title}\n${payload.details}`;
  let sentTelegram = false;
  let sentDiscord = false;

  if (cfg.telegramBotToken && cfg.telegramChatId) {
    try {
      const res = await fetch(
        `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: cfg.telegramChatId,
            text: formatted,
          }),
        }
      );
      sentTelegram = res.ok;
    } catch {
      sentTelegram = false;
    }
  }

  if (cfg.discordWebhookUrl) {
    try {
      const res = await fetch(cfg.discordWebhookUrl, {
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
