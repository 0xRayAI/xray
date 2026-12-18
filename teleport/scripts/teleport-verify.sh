#!/usr/bin/env bash
# teleport-verify.sh — verify a Teleport bundle (run on the box and on Blaze's Mac).
#
# Usage:
#   teleport-verify.sh <bundle.tar.gz> [--sha256 <expected hex>] [--allow-secret <relpath>]...
#
# Checks, in order:
#   1. gzip integrity (gzip -t)
#   2. forbidden paths (*.key, *.pem and backups, .env with values, node_modules,
#      seat-keys, ops/private, browser profiles, .git; case-insensitive), absolute
#      or .. member paths, links that escape the tree, special entries
#   3. secret content scan of the extracted files (paths + rule names only);
#      ONLY paths named with --allow-secret on this command line are allowed.
#      An in-bundle .teleport-allow-secret is an informational receipt only.
#   4. sha256 of the tarball (compared with --sha256 when given)
# Exit 0 = PASS, non-zero = FAIL. Never prints file content.
# Works with GNU tar and macOS bsdtar. Needs bash 3.2+, tar, gzip, python3,
# and sha256sum or shasum.
set -uo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=teleport-lib.sh
. "$HERE/teleport-lib.sh"

TB=""; EXPECT=""; ALLOW=()
while [ $# -gt 0 ]; do
  case "$1" in
    --sha256|--allow-secret) teleport_need_value "$1" "$#" ;;
  esac
  case "$1" in
    --sha256) EXPECT="$2"; shift 2 ;;
    --allow-secret) ALLOW+=("${2#./}"); shift 2 ;;
    --extract-check) shift ;;   # kept for compatibility; extraction is always checked
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) if [ -z "$TB" ]; then TB="$1"; shift; else echo "unexpected arg: $1" >&2; exit 2; fi ;;
  esac
done
if [ -z "$TB" ] || [ ! -f "$TB" ]; then echo "usage: teleport-verify.sh <bundle.tar.gz> [--sha256 <hex>] [--allow-secret <relpath>]" >&2; exit 2; fi

fail=0
if gzip -t -- "$TB" 2>/dev/null; then echo "OK   gzip integrity"; else echo "FAIL gzip integrity"; fail=1; fi

if [ "$fail" -eq 0 ]; then
  members="$(teleport_check_members "$TB")"
  if [ -z "$members" ]; then echo "OK   no forbidden paths, no escaping links, no traversal"; else printf '%s\n' "$members"; echo "FAIL forbidden path / link check"; fail=1; fi

  X="$(mktemp -d)"
  trap 'rm -rf "$X"' EXIT
  if tar -xzf "$TB" -C "$X"; then
    # Trust boundary (#1391): allowances come ONLY from --allow-secret on this
    # command line. An in-bundle .teleport-allow-secret is printed as INFO only.
    if [ -f "$X/$TELEPORT_ALLOW_FILE" ]; then
      printf 'INFO bundle receipt %s claims (not trusted; pass --allow-secret to allow): %s\n' "$TELEPORT_ALLOW_FILE" "$(sed '/^$/d' "$X/$TELEPORT_ALLOW_FILE" | tr '\n' ' ')"
    fi
    TELEPORT_ALLOW="$(printf '%s\n' "${ALLOW[@]+"${ALLOW[@]}"}" | sed '/^$/d')"
    export TELEPORT_ALLOW
    [ -n "$TELEPORT_ALLOW" ] && printf 'INFO allow-secret paths (command line): %s\n' "$(printf '%s' "$TELEPORT_ALLOW" | tr '\n' ' ')"
    scan="$(teleport_scan_dir "$X" || true)"
    bad_scan="$(printf '%s\n' "$scan" | grep '^SECRET ' || true)"
    printf '%s\n' "$scan" | grep '^ALLOWED ' || true
    if [ -z "$bad_scan" ]; then echo "OK   secret scan clean"; else printf '%s\n' "$bad_scan"; echo "FAIL secret scan"; fail=1; fi
    # extracted symlinks: confirm each resolves inside the extraction dir, and is not dangling
    X_PHYS="$(cd -P "$X" && pwd -P)"
    while IFS= read -r -d '' l; do
      res="$(teleport_resolve "$l" || true)"
      case "$res/" in "$X_PHYS/"*) ;; *) echo "FAIL extracted link resolves outside tree: ${l#"$X"/}"; fail=1; continue ;; esac
      [ -e "$l" ] || { echo "FAIL extracted link is dangling or points at a missing path: ${l#"$X"/}"; fail=1; }
    done < <(find "$X" -type l -print0)
  else
    echo "FAIL extract"; fail=1
  fi
fi

SUM="$(teleport_sha256 "$TB")"
echo "SIZE $(teleport_size "$TB") bytes"
echo "SHA256 $SUM  $TB"
if [ -n "$EXPECT" ]; then
  if [ "$(printf '%s' "$EXPECT" | tr 'A-F' 'a-f')" = "$SUM" ]; then echo "OK   sha256 matches expected"; else echo "FAIL sha256 mismatch (expected $EXPECT)"; fail=1; fi
fi

if [ "$fail" -eq 0 ]; then echo "TELEPORT VERIFY: PASS"; else echo "TELEPORT VERIFY: FAIL"; fi
exit "$fail"
