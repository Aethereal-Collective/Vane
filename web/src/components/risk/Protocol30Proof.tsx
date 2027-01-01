import type { Protocol30Status } from "../../lib/stellar";
import { Badge } from "../ui/badge";

interface Protocol30ProofProps {
  p30Status: Protocol30Status | null;
}

export function Protocol30Proof({ p30Status }: Protocol30ProofProps) {
  return (
    <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-5 md:grid-cols-2">
      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--fg)]">
            CAP-84 Muxed Contract Sub-Accounts (W...)
          </span>
          <Badge variant="positive" className="font-mono text-xs">
            {p30Status ? `${p30Status.muxedVolumeUsd.toFixed(2)} XLM Routed` : "Live RPC"}
          </Badge>
        </div>
        <p className="font-mono text-xs text-[var(--muted)] break-all">
          {p30Status?.muxedAddress ||
            "WCGE6SKW3CDJJVLDC4L4LMVGS63SUXL7TVURSZKRIBOPBJIJOELNCAAAAAAAAAAECKT2U"}
        </p>
        <a
          href="https://stellar.expert/explorer/testnet/tx/e3774dd506dc894039c41d09dba8ddcbc907b62b59dc71d37e005bbd8626aba4"
          target="_blank"
          rel="noreferrer"
          className="inline-block font-mono text-xs text-[var(--accent)] hover:underline"
        >
          Verify deposit_muxed TX on Stellar Expert
        </a>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-[var(--fg)]">
            CAP-87 Post-Quantum ML-DSA-65 Guardian
          </span>
          <Badge variant="positive" className="font-mono text-xs">
            {p30Status?.pqKeyConfigured ? `Active / Nonce #${p30Status.pqNonce}` : "FIPS-204 Ready"}
          </Badge>
        </div>
        <p className="text-xs text-[var(--fg-body)]">
          NIST FIPS-204 ML-DSA-65 emergency pause &amp; venue isolation verified natively via
          Soroban host crypto.
        </p>
        <div className="flex flex-wrap gap-4 font-mono text-xs">
          <a
            href="https://stellar.expert/explorer/testnet/tx/2a729c1e113ab3808442479d23b953cc117b0a635a0bd42b85b689d4c5a05aae"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] underline"
          >
            PQ Pause TX
          </a>
          <a
            href="https://stellar.expert/explorer/testnet/tx/dbe881d906be397beba2bf36ded03595a467a5b12dbf9cb2164b903516cc06b7"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] underline"
          >
            PQ Unpause TX
          </a>
          <a
            href="https://stellar.expert/explorer/testnet/tx/7e86aacf5a676b9b9e3dd2c8c37c93f70b95474f3a44e38c324076447cfa8f27"
            target="_blank"
            rel="noreferrer"
            className="text-[var(--accent)] underline"
          >
            Timelocked Upgrade TX
          </a>
        </div>
      </div>
    </div>
  );
}
