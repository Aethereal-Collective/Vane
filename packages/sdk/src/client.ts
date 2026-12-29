import {
  Account,
  Address,
  Contract,
  TransactionBuilder,
  nativeToScVal,
  scValToNative,
  xdr,
  rpc as SorobanRpc,
} from "@stellar/stellar-sdk";
import type { AdapterConfig, UserPosition, VaneNetwork, VaneSdkConfig, VaultState } from "./types";

const DEFAULTS: Record<VaneNetwork, { rpcUrl: string; passphrase: string }> = {
  testnet: {
    rpcUrl: "https://soroban-testnet.stellar.org",
    passphrase: "Test SDF Network ; September 2015",
  },
  mainnet: {
    rpcUrl: "https://mainnet.sorobanrpc.com",
    passphrase: "Public Global Stellar Network ; September 2015",
  },
};

const DUMMY_SOURCE = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";

export const VANE_TESTNET_VAULTS = {
  usdc: {
    routerId: "CAH4AATIQZSYNI7ATXS6NCEOEHAPQSW6IIJNS6FZCQXG3E5OQQ3GDZUU",
    assetId: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    shareSymbol: "vUSDC",
    assetSymbol: "USDC",
  },
  xlm: {
    routerId: "CDXF45B2NDV36EF236BYDEWA76SCY77MBFMG5AK7I3W77IS4FJPVAGZB",
    assetId: "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC",
    shareSymbol: "vXLM",
    assetSymbol: "XLM",
  },
  eur: {
    routerId: "CBL3YRUWNB3QBPCCHP54NXXH73X37NNYSLWV6OUZFP2IYEBV7PO4FA7J",
    assetId: "CCUUDM434BMZMYWYDITHFXHDMIVTGGD6T2I5UKNX5BSLXLW7HVR4MCGZ",
    shareSymbol: "vEUR",
    assetSymbol: "EURC",
  },
} as const;

export function applySlippageBps(amount: bigint, slippageBps: number): bigint {
  if (amount <= 0n) return 0n;
  const clamped = Math.max(0, Math.min(5_000, Math.floor(slippageBps)));
  const out = (amount * BigInt(10_000 - clamped)) / 10_000n;
  return out > 0n ? out : 1n;
}

export class VaneClient {
  readonly network: VaneNetwork;
  readonly routerId: string;
  readonly rpcUrl: string;
  readonly passphrase: string;
  readonly partnerId: number;
  private readonly server: SorobanRpc.Server;

  constructor(config: VaneSdkConfig) {
    this.network = config.network;
    this.routerId = config.routerId;
    this.rpcUrl = config.rpcUrl ?? DEFAULTS[config.network].rpcUrl;
    this.passphrase = DEFAULTS[config.network].passphrase;
    this.partnerId = config.partnerId ?? 0;
    this.server = new SorobanRpc.Server(this.rpcUrl);
  }

  private async simulate<T>(method: string, args: xdr.ScVal[] = []): Promise<T> {
    const contract = new Contract(this.routerId);
    const dummy = new Account(DUMMY_SOURCE, "0");
    const tx = new TransactionBuilder(dummy, { fee: "100", networkPassphrase: this.passphrase })
      .addOperation(contract.call(method, ...args))
      .setTimeout(30)
      .build();
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "simulateTransaction",
      params: { transaction: tx.toXDR() },
    });

    // Direct JSON-RPC call + results[0].xdr avoids Protocol 30 ScValType 22 crash.
    for (let attempt = 0; attempt < 2; attempt++) {
      const res = await fetch(this.rpcUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await new Promise((r) => setTimeout(r, 300));
        continue;
      }
      if (!res.ok) {
        throw new Error(`Soroban RPC HTTP ${res.status} for ${method}`);
      }
      const json = (await res.json()) as {
        error?: { message?: string };
        result?: { error?: string; results?: Array<{ xdr?: string }> };
      };
      if (json.error) {
        throw new Error(json.error.message || `Soroban RPC error for ${method}`);
      }
      if (json.result?.error) {
        throw new Error(json.result.error);
      }
      const retvalXdr = json.result?.results?.[0]?.xdr;
      if (!retvalXdr) {
        throw new Error(`No simulation result for ${method}`);
      }
      return scValToNative(xdr.ScVal.fromXDR(retvalXdr, "base64")) as T;
    }
    throw new Error(`Soroban RPC failed for ${method}`);
  }

  private async buildUnsignedCall(user: string, method: string, args: xdr.ScVal[]): Promise<string> {
    const account = await this.server.getAccount(user);
    const contract = new Contract(this.routerId);
    const tx = new TransactionBuilder(account, {
      fee: "100000",
      networkPassphrase: this.passphrase,
    })
      .addOperation(contract.call(method, ...args))
      .setTimeout(60)
      .build();
    const sim = await this.server.simulateTransaction(tx);
    if (SorobanRpc.Api.isSimulationError(sim)) throw new Error(sim.error);
    // A deposit rehearses the venue's exit and rolls it back. The network counts those entries as writes,
    // simulation does not.
    const res = sim.transactionData.build().resources;
    sim.transactionData.setResources(
      Math.ceil(res.instructions * 1.05),
      res.diskReadBytes,
      res.writeBytes + 2_048
    );
    sim.minResourceFee = String(BigInt(sim.minResourceFee) * 2n);
    return SorobanRpc.assembleTransaction(tx, sim).build().toXDR();
  }

  async getVaultState(): Promise<VaultState> {
    const raw = await this.simulate<Record<string, unknown>>("get_vault_state");
    return {
      asset: String(raw.asset ?? ""),
      paused: Boolean(raw.paused),
      totalAssets: BigInt(String(raw.total_assets ?? 0)),
      idleAssets: BigInt(String(raw.idle_assets ?? 0)),
      totalShares: BigInt(String(raw.total_shares ?? 0)),
      sharePrice: BigInt(String(raw.share_price ?? 10_000_000)),
      highWaterMark: BigInt(String(raw.high_water_mark ?? 10_000_000)),
      performanceFeeBps: Number(raw.performance_fee_bps ?? 1000),
      idleBufferBps: Number(raw.idle_buffer_bps ?? 1000),
      adapterCount: Number(raw.adapter_count ?? 0),
      totalFeesMinted: BigInt(String(raw.total_fees_minted ?? 0)),
      lastRebalanceTs: Number(raw.last_rebalance_ts ?? 0),
    };
  }

  async getAdapters(): Promise<AdapterConfig[]> {
    const list = await this.simulate<Array<Record<string, unknown>>>("get_adapters");
    return list.map((cfg) => ({
      adapter: String(cfg.adapter),
      status: Array.isArray(cfg.status) ? String(cfg.status[0]) : String(cfg.status ?? "Active"),
      maxAllocationBps: Number(cfg.max_allocation_bps ?? 0),
      maxAbsoluteCap: BigInt(String(cfg.max_absolute_cap ?? 0)),
      riskTier: Number(cfg.risk_tier ?? 2),
      maxUtilBps: Number(cfg.max_util_bps ?? 9000),
    }));
  }

  async previewDeposit(amountStroops: bigint): Promise<bigint> {
    const raw = await this.simulate<bigint>("preview_deposit", [
      nativeToScVal(amountStroops, { type: "i128" }),
    ]);
    return BigInt(raw);
  }

  async previewRedeem(shares: bigint): Promise<bigint> {
    const raw = await this.simulate<bigint>("preview_redeem", [
      nativeToScVal(shares, { type: "i128" }),
    ]);
    return BigInt(raw);
  }

  async getUserPosition(user: string): Promise<UserPosition> {
    const raw = await this.simulate<Record<string, unknown>>("get_user_position", [
      new Address(user).toScVal(),
    ]);
    return {
      shares: BigInt(String(raw.shares ?? 0)),
      pendingRedeemShares: BigInt(String(raw.pending_redeem_shares ?? 0)),
      costBasisAssets: BigInt(String(raw.cost_basis_assets ?? 0)),
      currentValueAssets: BigInt(String(raw.current_value_assets ?? 0)),
      unrealizedPnlAssets: BigInt(String(raw.unrealized_pnl_assets ?? 0)),
    };
  }

  async getPartnerVolume(partnerId = this.partnerId): Promise<bigint> {
    const raw = await this.simulate<bigint>("partner_volume", [
      nativeToScVal(partnerId, { type: "u32" }),
    ]);
    return BigInt(raw);
  }

  async buildDepositWithPartnerTx(params: {
    user: string;
    amountStroops: bigint;
    minSharesOut?: bigint;
    slippageBps?: number;
    partnerId?: number;
  }): Promise<string> {
    const minOut =
      params.minSharesOut ??
      applySlippageBps(await this.previewDeposit(params.amountStroops), params.slippageBps ?? 50);
    return this.buildUnsignedCall(params.user, "deposit_with_partner", [
      new Address(params.user).toScVal(),
      nativeToScVal(params.amountStroops, { type: "i128" }),
      nativeToScVal(minOut, { type: "i128" }),
      nativeToScVal(params.partnerId ?? this.partnerId, { type: "u32" }),
    ]);
  }

  async buildWithdrawMinTx(params: {
    user: string;
    shares: bigint;
    minAssetsOut?: bigint;
    slippageBps?: number;
    partnerId?: number;
  }): Promise<string> {
    const minOut =
      params.minAssetsOut ??
      applySlippageBps(await this.previewRedeem(params.shares), params.slippageBps ?? 50);
    return this.buildUnsignedCall(params.user, "withdraw_min", [
      new Address(params.user).toScVal(),
      nativeToScVal(params.shares, { type: "i128" }),
      nativeToScVal(minOut, { type: "i128" }),
      nativeToScVal(params.partnerId ?? this.partnerId, { type: "u32" }),
    ]);
  }

  async buildRequestRedeemTx(user: string, shares: bigint): Promise<string> {
    return this.buildUnsignedCall(user, "request_redeem", [
      new Address(user).toScVal(),
      nativeToScVal(shares, { type: "i128" }),
    ]);
  }

  async buildCancelRedeemTx(user: string): Promise<string> {
    return this.buildUnsignedCall(user, "cancel_redeem", [new Address(user).toScVal()]);
  }

  async buildTransferTx(from: string, to: string, shares: bigint): Promise<string> {
    return this.buildUnsignedCall(from, "transfer", [
      new Address(from).toScVal(),
      new Address(to).toScVal(),
      nativeToScVal(shares, { type: "i128" }),
    ]);
  }
}
