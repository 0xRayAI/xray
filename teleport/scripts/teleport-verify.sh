#!/usr/bin/env bash
# teleport-verify.sh — verify a Teleport bundle (run on the box and on Blaze's Mac).
#
# Usage:
#   teleport-verify.sh <bundle.tar.gz> [--sha256 <expected hex>] [--extract-check]
#
# Checks, in order:
#   1. gzip integrity (gzip -t)
#   2. forbidden paths (.key, *.pem, .env with values, node_modules, seat-keys,
#      ops/private, browser profiles, .git), absolute or .. member paths,
#      links that escape the tree, special entries
#   3. secret content scan of the extracted files (paths + rule names only)
#   4. sha256 of the tarball (compared with --sha256 when given)
# Exit 0 = PASS, non-zero = FAIL. Never prints file content.
# Works with GNU tar and macOS bsdtar. Needs bash, tar, gzip, and sha256sum or shasum.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=teleport-lib.sh
. "$HERE/teleport-lib.sh"

TB=""; EXPECT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --sha256) EXPECT="$2"; shift 2 ;;
    --extract-check) shift ;;   # kept for compatibility; extraction is always checked
    -h|--help) sed -n '2,16p' "$0"; exit 0 ;;
    *) if [ -z "$TB" ]; then TB="$1"; shift; else echo "unexpected arg: $1" >&2; exit 2; fi ;;
  esac
done
if [ -z "$TB" ] || [ ! -f "$TB" ]; then echo "usage: teleport-verify.sh <bundle.tar.gz> [--sha256 <hex>]" && exit 2; fi

fail=0
if gzip -t -- "$TB" 2>/dev/null; then echo "OK   gzip integrity"; else echo "FAIL gzip integrity"; fail=1; fi

if [ "$fail" -eq 0 ]; then
  members="$(teleport_check_members "$TB")"
  if [ -z "$members" ]; then echo "OK   no forbidden paths, no escaping links, no traversal"; else printf '%s\n' "$members"; echo "FAIL forbidden path / link check"; fail=1; fi

  X="$(mktemp -d)"
  trap 'rm -rf "$X"' EXIT
  if tar -xzf "$TB" -C "$X" 2>/dev/null; then
    scan="$(teleport_scan_dir "$X" || true)"
    if [ -z "$scan" ]; then echo "OK   secret scan clean"; else printf '%s\n' "$scan"; echo "FAIL secret scan"; fail=1; fi
    # extracted symlinks: confirm each resolves inside the extraction dir
    while IFS= read -r -d '' l; do
      res="$(realpath "$l" 2>/dev/null || true)"
      if [ -n "$res" ]; then case "$res/" in "$X/"*) ;; *) echo "FAIL extracted link resolves outside tree: ${l#"$X"/}"; fail=1 ;; esac; fi
    done < <(find "$X" -type l -print0)
  else
    echo "FAIL extract"; fail=1
  fi
fi

if command -v sha256sum >/dev/null 2>&1; then SUM="$(sha256sum -- "$TB" | awk '{print $1}')"; else SUM="$(shasum -a 256 -- "$TB" | awk '{print $1}')"; fi
echo "SIZE $(wc -c < "$TB" | tr -d ' ') bytes"
echo "SHA256 $SUM  $TB"
if [ -n "$EXPECT" ]; then
  if [ "$(printf '%s' "$EXPECT" | tr 'A-F' 'a-f')" = "$SUM" ]; then echo "OK   sha256 matches expected"; else echo "FAIL sha256 mismatch (expected $EXPECT)"; fail=1; fi
fi

if [ "$fail" -eq 0 ]; then echo "TELEPORT VERIFY: PASS"; else echo "TELEPORT VERIFY: FAIL"; fi
exit "$fail"
