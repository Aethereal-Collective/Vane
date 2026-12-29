/** The public RPC turns requests away when it is full. These answers mean "ask again", not "no". */
export function isRpcBusy(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String((err as { message?: unknown } | null)?.message ?? err);
  return /queue full|retry later|(HTTP|status code) (429|5\d\d)|failed to fetch|fetch failed|NetworkError|Load failed|aborted|timeout|timed out|ECONNRESET|ETIMEDOUT/i.test(
    msg
  );
}

/** Only for reads: a repeated read changes nothing. */
export async function withRpcRetry<T>(read: () => Promise<T>, tries = 5, baseMs = 350): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (err) {
      if (attempt >= tries || !isRpcBusy(err)) throw err;
      // The random part keeps many open pages from asking again at the same moment.
      await new Promise((r) => setTimeout(r, baseMs * 2 ** (attempt - 1) * (0.5 + Math.random())));
    }
  }
}
