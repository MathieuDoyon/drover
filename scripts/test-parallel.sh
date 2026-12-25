#!/usr/bin/env bash
# Run the whole suite as independent shards at once: the same files CI runs (mods/_lib/*.test.js mods/_test/*.test.js), none dropped.
#
#   scripts/test-parallel.sh [-s <shards>] [-c <per-shard concurrency>]
#
#   -s  number of shards (default 2). Node splits the file list into <shards> disjoint parts (--test-shard i/n); together they are every file.
#   -c  --test-concurrency inside each shard (default 2). Shards x concurrency is the number of test files running at once: keep it at or
#       below the cores you can spare (default 4, as in CI). It never exceeds 8.
# Each shard has its own TMPDIR (a leftover entry fails the run, as in CI) and its own log under a temp folder; only the summary lines
# and the failing test names are printed. Exit 0 only when every shard passed and left nothing behind.
# The slow install tests (mods/_test/install/) are not part of this set, as in CI: see docs/development.md.
set -uo pipefail
shards=2; conc=2
while getopts "s:c:h" o; do
  case "$o" in
    s) shards="$OPTARG" ;;
    c) conc="$OPTARG" ;;
    *) sed -n '2,12p' "$0"; exit 2 ;;
  esac
done
case "$shards$conc" in *[!0-9]*|"") echo "test-parallel: -s and -c take a number" >&2; exit 2 ;; esac
[ "$shards" -ge 1 ] && [ "$conc" -ge 1 ] && [ $((shards * conc)) -le 8 ] || { echo "test-parallel: shards x concurrency must be between 1 and 8" >&2; exit 2; }
root="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
cd "$root" || exit 2
pids=()
for i in $(seq 1 "$shards"); do
  mkdir -p "$work/tmp$i"
  ( TMPDIR="$work/tmp$i" node --test --test-concurrency="$conc" --test-shard="$i/$shards" mods/_lib/*.test.js mods/_test/*.test.js >"$work/log$i" 2>&1 ) &
  pids+=($!)
done
rc=0
for i in $(seq 1 "$shards"); do
  wait "${pids[$((i - 1))]}" || rc=1
  echo "shard $i/$shards: $(grep -E '^# (tests|pass|fail|cancelled|skipped) ' "$work/log$i" | tr '\n' ' ')"
  grep -E '^\s*not ok ' "$work/log$i" | head -20
  leaks="$(find "$work/tmp$i" -mindepth 1 -maxdepth 1 -exec basename {} \; | sort)"
  if [ -n "$leaks" ]; then echo "shard $i: temp leak guard: entries left in isolated TMPDIR:"; printf '%s\n' "$leaks"; rc=1; fi
done
[ "$rc" -eq 0 ] && echo "test-parallel: all $shards shards passed" || echo "test-parallel: FAILED (logs are removed on exit; rerun the failing file with node --test <file>)"
exit "$rc"
