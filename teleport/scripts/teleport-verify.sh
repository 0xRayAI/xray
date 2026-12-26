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

TB=""; EXPECT=""; ALLOW=(); V5=(); REQUIRE_V5=0; KEY_FILE=""; KEY_SEAT=""; KEY_SHA=""; SHA_GIVEN=0
while [ $# -gt 0 ]; do
  case "$1" in
    --sha256|--allow-secret|--key-file|--seat|--key-sha256|--head-sha|--mode) teleport_need_value "$1" "$#" ;;
  esac
  case "$1" in
    --sha256) EXPECT="$2"; SHA_GIVEN=1; shift 2 ;;
    --key-file) KEY_FILE="$2"; shift 2 ;;
    --key-sha256) KEY_SHA="$2"; shift 2 ;;
    --seat) KEY_SEAT="$2"; V5+=("$1" "$2"); shift 2 ;;
    --head-sha|--mode) V5+=("$1" "$2"); shift 2 ;;
    --require-v5) REQUIRE_V5=1; shift ;;
    --allow-secret) ALLOW+=("${2#./}"); shift 2 ;;
    --extract-check) shift ;;   # kept for compatibility; extraction is always checked
    -h|--help) sed -n '2,19p' "$0"; exit 0 ;;
    *) if [ -z "$TB" ]; then TB="$1"; shift; else echo "unexpected arg: $1" >&2; exit 2; fi ;;
  esac
done
fail=0
if [ -n "$KEY_FILE" ] || [ -n "$KEY_SEAT" ] || [ -n "$KEY_SHA" ]; then
  key_args=(key)
  [ -n "$KEY_FILE" ] && key_args+=(--key-file "$KEY_FILE")
  [ -n "$KEY_SEAT" ] && key_args+=(--seat "$KEY_SEAT")
  [ -n "$KEY_SHA" ] && key_args+=(--key-sha256 "$KEY_SHA")
  if ! python3 "$HERE/teleport-v5.py" "${key_args[@]}"; then fail=1; fi
  if [ -z "$TB" ]; then
    if [ "$fail" -eq 0 ]; then echo "TELEPORT VERIFY: PASS"; else echo "TELEPORT VERIFY: FAIL"; fi
    exit "$fail"
  fi
fi
if [ -z "$TB" ] || [ ! -f "$TB" ]; then echo "usage: teleport-verify.sh <bundle.tar.gz> [--sha256 <hex>] [--allow-secret <relpath>]" >&2; exit 2; fi

KEY_FAIL=$fail
fail=0
if gzip -t -- "$TB" 2>/dev/null; then echo "OK   gzip integrity"; else echo "FAIL gzip integrity"; fail=1; fi

if [ "$fail" -eq 0 ]; then
  members="$(teleport_check_members "$TB")"
  archive_check="$(python3 "$HERE/teleport-v5.py" archive "$TB")" || members="$members
$archive_check"
  if [ -z "$members" ]; then echo "OK   no forbidden paths, no escaping links, no traversal"; else printf '%s\n' "$members"; echo "FAIL forbidden path / link check"; fail=1; fi

  X="$(mktemp -d)"
  trap 'rm -rf "$X"' EXIT
  if [ -n "$members" ]; then
    echo "FAIL extract skipped: unsafe archive members"
  elif tar -xzf "$TB" -C "$X"; then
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
    receipt_args=(verify "$X")
    [ "$REQUIRE_V5" -eq 1 ] && receipt_args+=(--required --merkle)
    [ "${#V5[@]}" -gt 0 ] && receipt_args+=("${V5[@]}")
    python3 "$HERE/teleport-v5.py" "${receipt_args[@]}" || fail=1
  else
    echo "FAIL extract"; fail=1
  fi
fi

if [ "$REQUIRE_V5" -eq 1 ] && [ -z "$EXPECT" ]; then echo "FAIL unpack requires --sha256 <expected>"; fail=1; fi
if [ "$SHA_GIVEN" -eq 1 ] && ! [[ "$EXPECT" =~ ^[0-9a-fA-F]{64}$ ]]; then echo "FAIL expected sha256 must be 64 hex characters"; fail=1; fi
SUM="$(teleport_sha256 "$TB")"
echo "SIZE $(teleport_size "$TB") bytes"
echo "SHA256 $SUM  $TB"
if [ -n "$EXPECT" ]; then
  if [ "$(printf '%s' "$EXPECT" | tr 'A-F' 'a-f')" = "$SUM" ]; then echo "OK   sha256 matches expected"; else echo "FAIL sha256 mismatch (expected $EXPECT)"; fail=1; fi
fi

[ "$KEY_FAIL" -eq 0 ] || fail=1
if [ "$fail" -eq 0 ]; then echo "TELEPORT VERIFY: PASS"; else echo "TELEPORT VERIFY: FAIL"; fi
exit "$fail"
