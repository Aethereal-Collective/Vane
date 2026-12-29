import { describe, expect, it } from "vitest";
import { buildCommandCall, minSharesOut, parseCliArgs } from "./commands";

const SAMPLE_ADDR = "GDKGQ63QUJY5YJMCXJLQQN4HOMQ2XSL5NVYZZXL4YJSPWBEVHEGFXBCL";
const SAMPLE_CONTRACT = "CCSONVVM4CP2762BDYWJIBLOJV2DM7SGCNWW6Z3UVNFQ6OWUDF4ZOG6B";

describe("@vane/cli", () => {
  it("parses flags and builds read-only & guardian emergency payloads", () => {
    const p1 = parseCliArgs(["status"]);
    expect(p1.send).toBe(false);
    expect(buildCommandCall(p1).method).toBe("get_vault_state");

    const p2 = parseCliArgs(["force-impair", SAMPLE_CONTRACT, "--send"]);
    expect(p2.send).toBe(true);
    const call2 = buildCommandCall(p2);
    expect(call2.method).toBe("force_mark_impaired");
    expect(call2.readOnly).toBe(false);
    expect(call2.argSummary).toEqual([SAMPLE_CONTRACT]);

    const p3 = parseCliArgs(["pause", "true"]);
    const call3 = buildCommandCall(p3);
    expect(call3.method).toBe("emergency_pause");
    expect(call3.argSummary).toEqual([true]);

    const p4 = parseCliArgs(["sweep-other", SAMPLE_CONTRACT, SAMPLE_ADDR]);
    expect(buildCommandCall(p4).method).toBe("sweep_other_token");
  });

  it("routes to one named venue and refuses a missing or zero amount", () => {
    const call = buildCommandCall(parseCliArgs(["route-to", SAMPLE_CONTRACT, "500", "--send"]));
    expect(call.method).toBe("route_to");
    expect(call.readOnly).toBe(false);
    expect(call.argSummary).toEqual([SAMPLE_CONTRACT, "500"]);
    expect(() => buildCommandCall(parseCliArgs(["route-to", SAMPLE_CONTRACT]))).toThrow();
    expect(() => buildCommandCall(parseCliArgs(["route-to", SAMPLE_CONTRACT, "0"]))).toThrow();
  });

  it("builds a deposit and refuses a bad amount", () => {
    const call = buildCommandCall(parseCliArgs(["deposit", SAMPLE_ADDR, "500", "7"]));
    expect(call.method).toBe("deposit_with_partner");
    expect(call.argSummary).toEqual([SAMPLE_ADDR, "500", "7"]);
    expect(() => buildCommandCall(parseCliArgs(["deposit", SAMPLE_ADDR, "0"]))).toThrow();
    expect(() => buildCommandCall(parseCliArgs(["deposit", SAMPLE_ADDR]))).toThrow();
    expect(minSharesOut(10_000n)).toBe(9_950n);
    expect(minSharesOut(1n)).toBe(1n);
  });

  it("rejects invalid arguments cleanly", () => {
    expect(() => buildCommandCall(parseCliArgs(["pause", "maybe"]))).toThrow();
    expect(() => buildCommandCall(parseCliArgs(["rebalance", SAMPLE_CONTRACT]))).toThrow();
    expect(() => buildCommandCall(parseCliArgs(["unknown-cmd"]))).toThrow();
  });
});
