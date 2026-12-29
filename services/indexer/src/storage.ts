import type { VenueTvlRecord } from "./defillama";

export interface VaultSnapshotRow {
  ts: number;
  ledger: number;
  totalAssetsUsd: number;
  idleAssetsUsd: number;
  sharePrice: number;
  highWaterMark: number;
  blendedApyBps: number;
  paused: boolean;
}

export interface IndexedEventRow {
  id: string;
  eventType: string;
  ledger: number;
  ts: string;
  txHash: string;
  summary: string;
  actor?: string;
  amountUsd?: number;
}

export interface SnapshotStore {
  insertVaultSnapshot(row: VaultSnapshotRow): Promise<void>;
  getHistory(sinceTs: number, limit?: number): Promise<VaultSnapshotRow[]>;
  upsertVenueTvl(rows: VenueTvlRecord[]): Promise<void>;
  getVenueTvl(): Promise<VenueTvlRecord[]>;
  upsertEvents(rows: IndexedEventRow[]): Promise<void>;
  getEvents(limit?: number): Promise<IndexedEventRow[]>;
  /** Marks a payment as used. False when it already was. */
  claimProof(txHash: string): Promise<boolean>;
}

export class MemorySnapshotStore implements SnapshotStore {
  private snapshots: VaultSnapshotRow[] = [];
  private tvl = new Map<string, VenueTvlRecord>();
  private events = new Map<string, IndexedEventRow>();
  private proofs = new Set<string>();

  async claimProof(txHash: string): Promise<boolean> {
    if (this.proofs.has(txHash)) return false;
    this.proofs.add(txHash);
    return true;
  }

  async insertVaultSnapshot(row: VaultSnapshotRow): Promise<void> {
    this.snapshots.push(row);
  }

  async getHistory(sinceTs: number, limit = 720): Promise<VaultSnapshotRow[]> {
    return this.snapshots
      .filter((s) => s.ts >= sinceTs)
      .sort((a, b) => a.ts - b.ts)
      .slice(-limit);
  }

  async upsertVenueTvl(rows: VenueTvlRecord[]): Promise<void> {
    for (const r of rows) {
      this.tvl.set(r.protocolTag, r);
    }
  }

  async getVenueTvl(): Promise<VenueTvlRecord[]> {
    return Array.from(this.tvl.values());
  }

  async upsertEvents(rows: IndexedEventRow[]): Promise<void> {
    for (const e of rows) {
      this.events.set(e.id, e);
    }
  }

  async getEvents(limit = 50): Promise<IndexedEventRow[]> {
    return Array.from(this.events.values())
      .sort((a, b) => b.ledger - a.ledger)
      .slice(0, limit);
  }
}

export class D1SnapshotStore implements SnapshotStore {
  constructor(private readonly db: D1Database) {}

  async claimProof(txHash: string): Promise<boolean> {
    // One statement, so two requests with the same payment cannot both win.
    const res = await this.db
      .prepare(`INSERT OR IGNORE INTO spent_proofs (tx_hash) VALUES (?1)`)
      .bind(txHash)
      .run();
    return res.meta.changes > 0;
  }

  async insertVaultSnapshot(row: VaultSnapshotRow): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO vault_snapshots (ts, ledger, total_assets_usd, idle_assets_usd, share_price, high_water_mark, blended_apy_bps, paused)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
      )
      .bind(
        row.ts,
        row.ledger,
        row.totalAssetsUsd,
        row.idleAssetsUsd,
        row.sharePrice,
        row.highWaterMark,
        row.blendedApyBps,
        row.paused ? 1 : 0
      )
      .run();
  }

  async getHistory(sinceTs: number, limit = 720): Promise<VaultSnapshotRow[]> {
    const res = await this.db
      .prepare(
        `SELECT ts, ledger, total_assets_usd, idle_assets_usd, share_price, high_water_mark, blended_apy_bps, paused
         FROM vault_snapshots WHERE ts >= ?1 ORDER BY ts DESC LIMIT ?2`
      )
      .bind(sinceTs, limit)
      .all<Record<string, unknown>>();
    // Newest rows win the limit; callers get them oldest first.
    return (res.results ?? []).reverse().map((r) => ({
      ts: Number(r.ts),
      ledger: Number(r.ledger),
      totalAssetsUsd: Number(r.total_assets_usd),
      idleAssetsUsd: Number(r.idle_assets_usd),
      sharePrice: Number(r.share_price),
      highWaterMark: Number(r.high_water_mark),
      blendedApyBps: Number(r.blended_apy_bps),
      paused: Boolean(r.paused),
    }));
  }

  async upsertVenueTvl(rows: VenueTvlRecord[]): Promise<void> {
    if (rows.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT INTO venue_tvl_cache (protocol_tag, pool_tvl_usd, apy_bps, source, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5)
       ON CONFLICT(protocol_tag) DO UPDATE SET
         pool_tvl_usd = excluded.pool_tvl_usd,
         apy_bps = excluded.apy_bps,
         source = excluded.source,
         updated_at = excluded.updated_at`
    );
    await this.db.batch(
      rows.map((r) => stmt.bind(r.protocolTag, r.poolTvlUsd, r.apyBps, r.source, r.updatedAt))
    );
  }

  async getVenueTvl(): Promise<VenueTvlRecord[]> {
    const res = await this.db
      .prepare(`SELECT protocol_tag, pool_tvl_usd, apy_bps, source, updated_at FROM venue_tvl_cache`)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      protocolTag: String(r.protocol_tag),
      poolTvlUsd: Number(r.pool_tvl_usd),
      apyBps: Number(r.apy_bps),
      source: String(r.source),
      updatedAt: Number(r.updated_at),
    }));
  }

  async upsertEvents(rows: IndexedEventRow[]): Promise<void> {
    if (rows.length === 0) return;
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO vault_events (id, event_type, ledger, ts, tx_hash, summary, actor, amount_usd)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
    );
    await this.db.batch(
      rows.map((e) =>
        stmt.bind(e.id, e.eventType, e.ledger, e.ts, e.txHash, e.summary, e.actor ?? null, e.amountUsd ?? null)
      )
    );
  }

  async getEvents(limit = 50): Promise<IndexedEventRow[]> {
    const res = await this.db
      .prepare(
        `SELECT id, event_type, ledger, ts, tx_hash, summary, actor, amount_usd
         FROM vault_events ORDER BY ledger DESC LIMIT ?1`
      )
      .bind(limit)
      .all<Record<string, unknown>>();
    return (res.results ?? []).map((r) => ({
      id: String(r.id),
      eventType: String(r.event_type),
      ledger: Number(r.ledger),
      ts: String(r.ts),
      txHash: String(r.tx_hash),
      summary: String(r.summary),
      actor: r.actor ? String(r.actor) : undefined,
      amountUsd: r.amount_usd != null ? Number(r.amount_usd) : undefined,
    }));
  }
}
