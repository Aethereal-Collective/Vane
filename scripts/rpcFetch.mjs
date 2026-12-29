/** Posts to the public RPC and asks again when it is full. Any other answer, refusals included, comes back as is. */
export async function rpcFetch(url, init) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, init).catch((err) => {
      if (attempt === 6) throw err;
      return null;
    });
    const busy =
      !res || res.status === 429 || res.status >= 500 || /queue full|retry later/.test(await res.clone().text());
    if (!busy || attempt === 6) return res;
    await new Promise((r) => setTimeout(r, 500 * 2 ** (attempt - 1)));
  }
}
