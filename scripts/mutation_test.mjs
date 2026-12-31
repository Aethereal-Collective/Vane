import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { join, resolve } from "node:path";

const SRC_DIR = resolve(process.cwd(), "../contracts/vane-router/src");
const CONTRACTS_DIR = resolve(process.cwd(), "../contracts");

const MUTANTS = [
  {
    id: "M01_UTIL_HARD_CAP",
    desc: "Relax MAX_UTIL_HARD_CAP_BPS from 9_000 (90%) to 10_000 (100%)",
    target: "const MAX_UTIL_HARD_CAP_BPS: u32 = 9_000;",
    replace: "const MAX_UTIL_HARD_CAP_BPS: u32 = 10_000;",
    filter: "test_security_add_adapter_rejects_max_util_above_90_percent",
  },
  {
    id: "M02_ABDICATE_BYPASS",
    desc: "Disable assert_not_abdicated enforcement",
    target: "if abdicated {\n            return Err(RouterError::SelectorAbdicated);\n        }",
    replace: "if false && abdicated {\n            return Err(RouterError::SelectorAbdicated);\n        }",
    filter: "test_morpho_v2_abdicate_permanently_locks_fee_and_upgrade",
  },
  {
    id: "M03_FIRST_TOTAL_ASSETS",
    desc: "Disable firstTotalAssets intra-TX flash-loan cap anchor",
    target:
      "        let cap_basis = if anchored > 0 && anchored < total_assets {\n            anchored\n        } else {\n            total_assets\n        };",
    replace: "        let _ = anchored;\n        let cap_basis = total_assets;",
    filter: "test_morpho_v2_first_total_assets_blocks_same_ledger_flash_cap_bypass",
  },
  {
    id: "M04_MAX_RATE_VELOCITY",
    desc: "Disable Morpho V2 maxRate yield velocity ceiling",
    target: "if max_rate_bps > 0 && last_accounted > 0 && realized_total > 0 {",
    replace: "if false && max_rate_bps > 0 && last_accounted > 0 && realized_total > 0 {",
    filter: "test_morpho_v2_max_rate_caps_excess_yield_velocity",
  },
  {
    id: "M05_FORCE_DEALLOCATE_GUARD",
    desc: "Disable DeallocateNotPermitted guard on healthy pools",
    target: "if !is_winddown_or_overutil && deficit <= 0 && !is_move {",
    replace: "if false {",
    filter: "test_permissionless_force_deallocate_on_winddown_or_high_util",
  },
  {
    id: "M06_TIMELOCK_BYPASS",
    file: "performance_fee.rs", // the timelock reduction has the same check
    desc: "Bypass TimelockNotElapsed check in accept_fee_increase",
    target:
      "if env.ledger().timestamp() < executable_at {\n            return Err(RouterError::TimelockNotElapsed);\n        }",
    replace:
      "if false && env.ledger().timestamp() < executable_at {\n            return Err(RouterError::TimelockNotElapsed);\n        }",
    filter: "test_lifecycle_fee_asymmetric_timelock_and_idle_buffer_bounds",
  },
  {
    id: "M07_READ_ONLY_REENTRANCY",
    desc: "Disable ReentrancyLock read-only NAV view guard",
    target: "        if locked {\n            return Err(RouterError::Reentrancy);\n        }\n        Ok(())",
    replace:
      "        if false && locked {\n            return Err(RouterError::Reentrancy);\n        }\n        Ok(())",
    filter: "test_security_read_only_reentrancy_blocked_on_nav_views",
  },
  {
    id: "M08_PAUSED_DEPOSIT_GUARD",
    desc: "Allow deposits while vault is emergency paused",
    target:
      "fn deposit_core(\n        env: &Env,\n        user: Address,\n        amount: i128,\n        min_shares_out: i128,\n    ) -> Result<i128, RouterError> {\n        if Self::is_paused(env) {\n            return Err(RouterError::Paused);\n        }",
    replace:
      "fn deposit_core(\n        env: &Env,\n        user: Address,\n        amount: i128,\n        min_shares_out: i128,\n    ) -> Result<i128, RouterError> {\n        if false && Self::is_paused(env) {\n            return Err(RouterError::Paused);\n        }",
    filter: "test_emergency_pause_blocks_deposit_allows_withdraw",
  },
  {
    id: "M09_PQ_DEADLINE",
    desc: "Disable CAP-87 SignatureExpired deadline check",
    target:
      "if env.ledger().timestamp() > deadline {\n            return Err(RouterError::SignatureExpired);\n        }",
    replace:
      "if false && env.ledger().timestamp() > deadline {\n            return Err(RouterError::SignatureExpired);\n        }",
    filter: "test_uat_hack_cap87_expired_deadline_and_wrong_nonce_pq_pause_rejected",
  },
  {
    id: "M10_PQ_NONCE",
    desc: "Disable CAP-87 InvalidPqNonce replay protection",
    target: "if nonce != current_nonce {\n            return Err(RouterError::InvalidPqNonce);\n        }",
    replace: "if false && nonce != current_nonce {\n            return Err(RouterError::InvalidPqNonce);\n        }",
    filter: "test_uat_hack_cap87_expired_deadline_and_wrong_nonce_pq_pause_rejected",
  },
  {
    id: "M11_EXIT_FLOOR",
    desc: "Fund a venue whose rehearsed exit is below the floor",
    target: "if recovered_bps >= required_bps {",
    replace: "if true || recovered_bps >= required_bps {",
    filter: "venue_that_cannot_pay_back_gets_no_money",
  },
  {
    id: "M12_EXIT_FLOOR_OFF_BY_ONE",
    desc: "Accept a result one bps under the floor",
    target: "if recovered_bps >= required_bps {",
    replace: "if recovered_bps + 1 >= required_bps {",
    filter: "passing_venue_is_funded_and_refusal",
  },
  {
    id: "M13_REHEARSAL_SALT",
    desc: "Trust any contract error as a rehearsal result",
    target: "&& e.get_code() >> REHEARSAL_BPS_BITS == salt =>",
    replace: "&& (true || e.get_code() >> REHEARSAL_BPS_BITS == salt) =>",
    filter: "a_venue_cannot_forge_a_passing_rehearsal",
  },
  {
    id: "M14_REBALANCE_EXIT",
    desc: "Skip the exit test on rebalance",
    target: "if !Self::exit_is_proven(&env, &to_adapter, deploy_amt)? {",
    replace: "if false && !Self::exit_is_proven(&env, &to_adapter, deploy_amt)? {",
    filter: "rebalance_into_unproven_venue_is_rejected",
  },
  {
    id: "M15_EXIT_FLOOR_RATCHET",
    desc: "Let the curator lower the floor under a timelock",
    target: "if min_exit_bps < Self::min_exit_bps(env.clone())",
    replace: "if false && min_exit_bps < Self::min_exit_bps(env.clone())",
    filter: "floor_only_tightens_once_timelocked",
  },
  {
    id: "M16_DEGRADED_BYPASS",
    desc: "Allow the degraded exit while every venue answers",
    target: "        if !degraded {\n            return Err(RouterError::VaultNotDegraded);",
    replace: "        if false && !degraded {\n            return Err(RouterError::VaultNotDegraded);",
    filter: "broken_venue_does_not_trap_depositors",
  },
  {
    id: "M17_ZERO_FEE_HWM",
    desc: "Leave the high-water mark behind at a zero fee",
    target: "total_shares > 0 && fee_bps == 0 {",
    replace: "total_shares > 0 && fee_bps == 0 && false {",
    filter: "a_new_fee_never_reaches_old_gains",
  },
  {
    id: "M18_AUTO_ROUTE_OFF",
    desc: "Leave deposits idle while the exit guard is on",
    target: "        let mut best_room: i128 = 0;\n",
    replace: "        let mut best_room: i128 = 0;\n        if pick_one {\n            return Ok(0);\n        }\n",
    filter: "deposits_fund_one_tested_venue_each_without_an_operator",
  },
  {
    id: "M19_REFUSED_VENUE_SKIP",
    desc: "Keep retrying a venue that was just refused",
    target: "|| Self::exit_recently_refused(env, &cfg.adapter)",
    replace: "|| (false && Self::exit_recently_refused(env, &cfg.adapter))",
    filter: "a_refused_venue_does_not_block_the_next_deposit",
  },
  {
    id: "M20_SUPPLY_QUEUE_FILTER",
    desc: "Let a deposit fund a venue the curator left out of the queue",
    target: "if pick_one && !supply_queue.contains(&cfg.adapter) {",
    replace: "if false && pick_one && !supply_queue.contains(&cfg.adapter) {",
    filter: "deposits_only_reach_venues_in_the_supply_queue",
  },
  {
    id: "M21_MOVE_ALLOCATOR_ONLY",
    desc: "Let anyone pull healthy money past the cash target",
    target: "amount > deficit && is_allocator;",
    replace: "amount > deficit;",
    filter: "the_allocator_can_rebalance_in_two_steps_with_a_cooldown_and_a_loss_limit",
  },
  {
    id: "M22_MOVE_COOLDOWN",
    desc: "Skip the cooldown when the allocator moves money to cash",
    target: "if is_move {\n                Self::start_rebalance_cooldown(&env)?;",
    replace: "if false {\n                Self::start_rebalance_cooldown(&env)?;",
    filter: "the_allocator_can_rebalance_in_two_steps_with_a_cooldown_and_a_loss_limit",
  },
  {
    id: "M23_MOVE_LOSS_LIMIT",
    desc: "Let the allocator take any loss while moving money",
    target: "(is_move || !is_allocator)",
    replace: "(!is_allocator)",
    filter: "the_allocator_can_rebalance_in_two_steps_with_a_cooldown_and_a_loss_limit",
  },
];

// Every source file except the tests, in a fixed order.
const sources = readdirSync(SRC_DIR, { recursive: true })
  .map(String)
  .filter((f) => f.endsWith(".rs") && !f.startsWith("test"))
  .sort()
  .map((f) => ({ path: join(SRC_DIR, f), original: readFileSync(join(SRC_DIR, f), "utf8") }));

// Line breaks and indentation in a target do not have to match the formatter's.
const pattern = (target) =>
  new RegExp(
    target
      .trim()
      .split(/\s+/)
      .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join("\\s+"),
  );

const find = (m) => sources.filter((s) => (!m.file || s.path.endsWith(m.file)) && pattern(m.target).test(s.original));

if (process.argv.includes("--check")) {
  for (const m of MUTANTS) {
    const hits = find(m).map((s) => s.path.slice(SRC_DIR.length + 1));
    console.log(m.id, hits.join(", ") || "NOT FOUND");
  }
  process.exit(0);
}

let killed = 0;
let survived = 0;

for (const m of MUTANTS) {
  const hits = find(m);
  if (hits.length !== 1) {
    console.error(`[ERROR] Target found in ${hits.length} files for ${m.id}`);
    process.exitCode = 1;
    break;
  }
  const [source] = hits;
  writeFileSync(
    source.path,
    source.original.replace(pattern(m.target), () => m.replace),
    "utf8",
  );

  const t0 = Date.now();
  try {
    const out = execSync(`cargo test -p vane-router ${m.filter}`, {
      cwd: CONTRACTS_DIR,
      stdio: "pipe",
      encoding: "utf8",
    });
    if (out.includes("0 passed; 0 failed")) {
      console.error(`[ERROR] Filter matched 0 tests for ${m.id}: ${m.filter}`);
      process.exitCode = 1;
      break;
    }
    survived += 1;
    console.error(`[SURVIVED] ${m.id} (${Date.now() - t0}ms): ${m.desc}`);
  } catch (err) {
    // Only a failing test kills a mutant. A compile error proves nothing.
    if (!String(err.stdout).includes("test result: FAILED")) {
      console.error(`[ERROR] ${m.id} did not reach the test: ${String(err.stderr).slice(-400)}`);
      process.exitCode = 1;
      break;
    }
    killed += 1;
    console.log(`[KILLED]   ${m.id} (${Date.now() - t0}ms): ${m.desc}`);
  } finally {
    writeFileSync(source.path, source.original, "utf8");
  }
}

console.log(`\n=== MUTATION SCORE: ${killed}/${MUTANTS.length} KILLED (${survived} SURVIVED) ===`);
if (survived > 0 || killed !== MUTANTS.length) {
  process.exit(1);
}
