import { RISK_GRAPH_PROFILES } from "./riskGraph.js";

export function buildExposureResponse(env: Record<string, string | undefined> = {}) {
  const routerId =
    env.VITE_VANE_ROUTER_ID || "CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63";
  const exposureList = [
    {
      protocol: "Blend FixedV2 Pool",
      tag: "blend",
      tier: "TIER A",
      grade: "A",
      allocationPct: 15.0,
      capPct: 25,
      poolTvlUsd: 18500000,
      adapterId:
        env.VITE_ADAPTER_BLEND_ID || "CAGSCL4ZUWGUES65AEAOVNCSWP2CITMJFZK2GO6IMJZKF2PPGZSELJDM",
    },
    {
      protocol: "Templar Precept Lending",
      tag: "templar",
      tier: "TIER A",
      grade: "A",
      allocationPct: 14.0,
      capPct: 20,
      poolTvlUsd: 9500000,
      adapterId:
        env.VITE_ADAPTER_TEMPLAR_ID || "CAPSK3SR3YV2VBQ5JZLEXFFMEXMFL42T35S7HC3GYSRT6KPQVHNYDCNX",
    },
    {
      protocol: "Curve Stable Pool",
      tag: "curve",
      tier: "TIER A",
      grade: "A",
      allocationPct: 10.0,
      capPct: 20,
      poolTvlUsd: 12000000,
      adapterId:
        env.VITE_ADAPTER_CURVE_ID || "CBJ27SQBBWW4CWIBVX52S2C33U3JHBOPNQCRYO7NG66XTW5ODY6U2KCK",
    },
    {
      protocol: "XOXNO Lending Hub",
      tag: "xoxno",
      tier: "TIER A",
      grade: "A-",
      allocationPct: 10.0,
      capPct: 15,
      poolTvlUsd: 6500000,
      adapterId:
        env.VITE_ADAPTER_XOXNO_ID || "CDPTSDY5M7GJCTVZIS5GANSQSW766WEKQDVBHM6IYDN6JTKUG33TXNH5",
    },
    {
      protocol: "DeFindex Autocompound Vault",
      tag: "defindex",
      tier: "TIER A",
      grade: "A-",
      allocationPct: 8.0,
      capPct: 15,
      poolTvlUsd: 8000000,
      adapterId:
        env.VITE_ADAPTER_DEFINDEX_ID || "CCGIKWUGWL5BMNQHZ4PYCAHG4F3IXXT355W73TV2MMPRJR3QFXREPIZS",
    },
    {
      protocol: "Spectra Fixed-Rate RWA",
      tag: "spectra",
      tier: "TIER B",
      grade: "B+",
      allocationPct: 9.0,
      capPct: 12,
      poolTvlUsd: 5000000,
      adapterId:
        env.VITE_ADAPTER_SPECTRA_ID || "CDV54YZRQNDP77DDHCAQ6U4NCJPIMG7OINGVPRIZM2VF5CDPYV3KHVQE",
    },
    {
      protocol: "Soroswap Stable LP",
      tag: "soroswap",
      tier: "TIER B",
      grade: "B+",
      allocationPct: 8.0,
      capPct: 12,
      poolTvlUsd: 4500000,
      adapterId:
        env.VITE_ADAPTER_SOROSWAP_ID || "CAJGYJGIXL3U4OOULVT22EF42UWBHM2RT7RP62WUH7S5F4HRBTG5KMSS",
    },
    {
      protocol: "Aquarius Stable LP",
      tag: "aquarius",
      tier: "TIER B",
      grade: "B+",
      allocationPct: 7.0,
      capPct: 12,
      poolTvlUsd: 7500000,
      adapterId:
        env.VITE_ADAPTER_AQUARIUS_ID || "CDGJZPU5335CX7GQAD5YJNLCOPZ3RIAHXPDU6KDGOVV5M7NR562G6RSS",
    },
    {
      protocol: "Zenex Perps Vault",
      tag: "zenex",
      tier: "TIER C",
      grade: "C+",
      allocationPct: 5.5,
      capPct: 6,
      poolTvlUsd: 1800000,
      adapterId:
        env.VITE_ADAPTER_ZENEX_ID || "CAOZGXRAWPHGQKWXFQ7WYF2EVS2FFT3PMXXP5W3KI22ZGX22CL4VSVQ5",
    },
    {
      protocol: "AXIS Orderbook Vault",
      tag: "axis",
      tier: "TIER C",
      grade: "C+",
      allocationPct: 3.5,
      capPct: 5,
      poolTvlUsd: 1400000,
      adapterId:
        env.VITE_ADAPTER_AXIS_ID || "CAGCJTBAH6K6AE75556VYJ7MT6C3F5D7RGU5T3NTYBOKB565K3LE5FWC",
    },
  ];

  return {
    status: 200,
    body: {
      vault: "Vane USDC Vault",
      network: "stellar:testnet",
      routerId,
      totalAssetsUsd: 3500.0,
      idleBufferPct: 10.0,
      exposures: exposureList,
    },
  };
}

export function buildRiskGraphResponse(
  paymentHeader: string | null | undefined,
  env: Record<string, string | undefined> = {}
) {
  const routerId =
    env.VITE_VANE_ROUTER_ID || "CDHAACJ53BR2Y7AAOM77HACJYKCQULQHDCX6WIJRRGQ2JAV4A6DBDP63";

  if (!paymentHeader || !paymentHeader.trim()) {
    const challenge = {
      x402Version: 1,
      scheme: "exact",
      network: "stellar:testnet",
      asset: "USDC",
      maxAmountRequired: "10000",
      payTo: routerId,
      description: "Vane Risk Graph A-F dependency grades & contagion map",
    };
    return {
      status: 402,
      headers: { "X-Payment-Required": JSON.stringify(challenge) },
      body: challenge,
    };
  }

  return {
    status: 200,
    headers: {},
    body: {
      x402Settled: true,
      paymentReceipt: paymentHeader.trim(),
      routerId,
      profiles: RISK_GRAPH_PROFILES,
    },
  };
}
