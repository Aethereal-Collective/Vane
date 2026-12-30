#!/bin/sh
# One keeper cycle per vault, then a 30 minute wait. Arguments go to the CLI: --live or --dry-run.
# ONCE=1 runs a single round and exits with its result.
cd "$(dirname "$0")" || exit 1
if [ "$1" = "--live" ] && [ -z "$ALLOCATOR_SECRET" ]; then
  echo "ALLOCATOR_SECRET is not set, so nothing can be moved."
  exit 1
fi
router() { node -p "JSON.parse(require('fs').readFileSync('../../scripts/fresh_deployment.json','utf8').replace(/^\uFEFF/,'')).$1.routerId"; }
cycle() {
  echo "$(date -u) $1"
  VANE_ROUTER_ID=$(router "$1") MIN_REBALANCE_USD=$2 timeout 600 npx tsx src/cli.ts "$3" || { echo "$1 cycle failed"; failed=1; }
}
while :; do
  failed=0
  cycle vXLM 25 "$1"
  cycle vUSDC 1 "$1"
  cycle vEUR 0.02 "$1"
  [ -n "$ONCE" ] && exit $failed
  sleep 1800
done
