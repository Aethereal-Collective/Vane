import { describe, expect, it } from "vitest";
import { withRpcRetry } from "../rpcRetry";

const failing = (message: string, times: number) => {
  const calls = { n: 0 };
  return {
    calls,
    read: async () => {
      calls.n += 1;
      if (calls.n <= times) throw new Error(message);
      return "ok";
    },
  };
};

describe("withRpcRetry", () => {
  it("asks again when the RPC is full, and gives up after the last try", async () => {
    const busy = failing("preflight queue full; retry later", 2);
    expect(await withRpcRetry(busy.read, 5, 1)).toBe("ok");
    expect(busy.calls.n).toBe(3);

    const down = failing("Soroban RPC HTTP 503 for x", 99);
    await expect(withRpcRetry(down.read, 3, 1)).rejects.toThrow("503");
    expect(down.calls.n).toBe(3);
  });

  it("does not repeat a refusal by the contract", async () => {
    const refused = failing("HostError: Error(Contract, #32)", 99);
    await expect(withRpcRetry(refused.read, 5, 1)).rejects.toThrow("#32");
    expect(refused.calls.n).toBe(1);
  });
});
