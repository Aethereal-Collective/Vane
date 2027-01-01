import { ArrowUpRight, Check, Copy } from "lucide-react";
import {
  NETWORK_CONFIG,
  type NetworkMode,
  VANE_CONTRACTS,
  VANE_ZAPPER_ID,
  VAULTS,
} from "../../lib/config";
import { shortAddr } from "../../lib/risk";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { ScrollArea, ScrollBar } from "../ui/scroll-area";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/table";

interface ContractsChapterProps {
  onCopy: (text: string) => void;
  copiedId: string;
  network: NetworkMode;
}

export function ContractsChapter({ onCopy, copiedId, network }: ContractsChapterProps) {
  const explorerContractBase = NETWORK_CONFIG[network].explorerContractBase;
  const cliCommand = `stellar contract invoke --id ${
    VANE_CONTRACTS.routerId || "<ROUTER_CONTRACT_ID>"
  } -- get_vault_state`;

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">VaneRouter Soroban ABI (Protocol 30)</CardTitle>
        </CardHeader>
        <ScrollArea className="w-full">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Function</TableHead>
                <TableHead>Parameters</TableHead>
                <TableHead>Returns</TableHead>
                <TableHead className="px-4">Access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                {
                  fn: "deposit",
                  params: "user: Address, amount: i128",
                  ret: "Result<i128, RouterError>",
                  auth: "User",
                },
                {
                  fn: "withdraw",
                  params: "user: Address, shares: i128",
                  ret: "Result<i128, RouterError>",
                  auth: "User",
                },
                {
                  fn: "transfer",
                  params: "from: Address, to: MuxedAddress, amount: i128",
                  ret: "Result<(), RouterError>",
                  auth: "SEP-41 Holder",
                },
                {
                  fn: "approve",
                  params: "from: Address, spender: Address, amount: i128, exp: u32",
                  ret: "Result<(), RouterError>",
                  auth: "SEP-41 Holder",
                },
                {
                  fn: "transfer_from",
                  params: "spender: Address, from: Address, to: Address, amount: i128",
                  ret: "Result<(), RouterError>",
                  auth: "SEP-41 Spender",
                },
                {
                  fn: "withdraw_degraded",
                  params: "user: Address, shares: i128, min_assets_out: i128",
                  ret: "Result<i128, RouterError>",
                  auth: "User",
                },
                {
                  fn: "exit_leg",
                  params: "adapter: Address",
                  ret: "Result<ExitLeg, RouterError>",
                  auth: "Read-only (simulate)",
                },
                {
                  fn: "request_redeem",
                  params: "user: Address, shares: i128",
                  ret: "Result<i128, RouterError>",
                  auth: "User",
                },
                {
                  fn: "cancel_redeem",
                  params: "user: Address",
                  ret: "Result<i128, RouterError>",
                  auth: "User",
                },
                {
                  fn: "fulfill_redeem",
                  params: "user: Address",
                  ret: "Result<i128, RouterError>",
                  auth: "Allocator",
                },
                {
                  fn: "submit_cap_increase",
                  params: "adapter, max_bps, max_cap, status",
                  ret: "Result<u64, RouterError>",
                  auth: "Curator",
                },
                {
                  fn: "accept_cap_increase",
                  params: "adapter: Address",
                  ret: "Result<(), RouterError>",
                  auth: "Permissionless",
                },
                {
                  fn: "revoke_pending_cap",
                  params: "adapter: Address",
                  ret: "Result<(), RouterError>",
                  auth: "Guardian",
                },
                {
                  fn: "set_profit_unlock_period",
                  params: "seconds: u64",
                  ret: "Result<(), RouterError>",
                  auth: "Curator",
                },
                {
                  fn: "check_price_anchor",
                  params: "-",
                  ret: "Result<bool, RouterError>",
                  auth: "Permissionless",
                },
                {
                  fn: "get_vault_state",
                  params: "-",
                  ret: "Result<VaultState, RouterError>",
                  auth: "Read-only",
                },
              ].map((row) => (
                <TableRow key={row.fn}>
                  <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
                    {row.fn}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                    {row.params}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {row.ret}
                  </TableCell>
                  <TableCell className="px-4 font-mono text-xs text-[var(--fg)] whitespace-nowrap">
                    {row.auth}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </Card>

      <Card className="overflow-hidden">
        <CardHeader className="border-b border-[var(--border)] pb-4">
          <CardTitle className="text-base">VaneZapper v2 Smart Route ABI</CardTitle>
        </CardHeader>
        <ScrollArea className="w-full">
          <Table>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                <TableHead className="px-4">Function</TableHead>
                <TableHead>Parameters</TableHead>
                <TableHead>Returns</TableHead>
                <TableHead className="px-4">Access</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[
                {
                  fn: "quote_best_route",
                  params:
                    "token_in, amount_in, target_vault, direct_pair, pair_a, mid_token, pair_b",
                  ret: "BestRouteComparison",
                  auth: "Read-only",
                },
                {
                  fn: "preview_zap_deposit",
                  params: "token_in, amount_in, target_vault, pair",
                  ret: "ZapQuote",
                  auth: "Read-only",
                },
                {
                  fn: "preview_zap_multi_hop",
                  params: "token_in, amount_in, target_vault, pair_a, mid_token, pair_b",
                  ret: "ZapRouteQuote",
                  auth: "Read-only",
                },
                {
                  fn: "preview_zap_split",
                  params:
                    "token_in, amount_in, direct_bps, target_vault, direct_pair, pair_a, mid_token, pair_b",
                  ret: "ZapRouteQuote",
                  auth: "Read-only",
                },
                {
                  fn: "zap_deposit",
                  params:
                    "user, token_in, amount_in, target_vault, pair, min_swapped_out, min_shares_out",
                  ret: "i128",
                  auth: "User",
                },
                {
                  fn: "zap_deposit_multi_hop",
                  params:
                    "user, token_in, amount_in, target_vault, pair_a, mid_token, pair_b, min_swapped_out, min_shares_out",
                  ret: "i128",
                  auth: "User",
                },
                {
                  fn: "zap_deposit_split",
                  params:
                    "user, token_in, amount_in, direct_bps, target_vault, direct_pair, pair_a, mid_token, pair_b, min_swapped_out, min_shares_out",
                  ret: "i128",
                  auth: "User",
                },
              ].map((row) => (
                <TableRow key={row.fn}>
                  <TableCell className="px-4 font-mono text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
                    {row.fn}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--fg-body)]">
                    {row.params}
                  </TableCell>
                  <TableCell className="font-mono text-xs text-[var(--muted)] whitespace-nowrap">
                    {row.ret}
                  </TableCell>
                  <TableCell className="px-4 font-mono text-xs text-[var(--fg)] whitespace-nowrap">
                    {row.auth}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ScrollBar orientation="horizontal" />
        </ScrollArea>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between border-b border-[var(--border)] pb-3">
          <CardTitle className="text-sm">Stellar CLI Verification Command</CardTitle>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onCopy(cliCommand)}
            className="h-7 font-mono text-xs"
          >
            {copiedId === cliCommand ? (
              <>
                <Check className="h-3.5 w-3.5 text-[var(--positive)]" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy CLI
              </>
            )}
          </Button>
        </CardHeader>
        <CardContent className="p-4">
          <pre
            tabIndex={0}
            className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[#0C0A08] p-3 font-mono text-xs text-[#E5E2DC]"
          >
            {cliCommand}
          </pre>

          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {[
              { name: "Vane USDC Vault (vUSDC)", id: VAULTS.usdc.routerId },
              { name: "Vane XLM Vault (vXLM)", id: VAULTS.xlm.routerId },
              { name: "Vane EUR Vault (vEUR)", id: VAULTS.eur.routerId },
              { name: "VaneZapper v2 Smart Router", id: VANE_ZAPPER_ID },
              { name: "vXLM: Blend v2.1 Adapter", id: VANE_CONTRACTS.adapters.blend },
              { name: "vXLM: DeFindex Adapter", id: VANE_CONTRACTS.adapters.defindex },
              { name: "vXLM: Soroswap XLM/USDC Adapter", id: VANE_CONTRACTS.adapters.soroswap },
              { name: "vXLM: Soroswap XLM/bUSDC Adapter", id: VANE_CONTRACTS.adapters.soroswap_b },
              { name: "vXLM: Aquarius Adapter", id: VANE_CONTRACTS.adapters.aquarius },
              {
                name: "vUSDC: Blend v2.1 Adapter",
                id: "CBG66OS3ASGLI3LBBMJ4IGYQ3RF26JLCAV3LUTK5XVNU6YUM6JPRO262",
              },
              {
                name: "vUSDC: Blend TestnetV2 Adapter",
                id: "CCZBJ6WJKKRNOE6XGCJRWLM2UNRJTGYWAIZCDD3POHZ7ZEV53JMZRBTS",
              },
              {
                name: "vEUR: Soroswap EURC/XLM Adapter",
                id: "CANYAE3FXKXLCFTHZMVIOXLJ4BTX6Z6OSCAPQUABETKMVH5T7EKTW325",
              },
              {
                name: "vEUR: Soroswap EURC/USDC Adapter",
                id: "CB2GTM4PVUAY6UKWRQ77J7S3F2GTFAN3LBJJEX5OZ6H2G3ZPCWRIQ2GT",
              },
            ].map((c) => (
              <div
                key={c.name}
                className="flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--bg-2)] px-3 py-2 text-xs"
              >
                <span className="font-medium text-[var(--fg)]">{c.name}</span>
                {c.id ? (
                  <a
                    href={`${explorerContractBase}${c.id}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[var(--accent)] hover:underline"
                  >
                    {shortAddr(c.id)}
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                ) : (
                  <span className="font-mono text-[var(--muted)]">Not set</span>
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>
    </>
  );
}
