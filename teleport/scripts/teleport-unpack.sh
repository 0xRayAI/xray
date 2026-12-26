#!/usr/bin/env bash
# teleport-unpack.sh — verify, then unpack a Teleport v5 bundle.
#
# Usage:
#   teleport-unpack.sh <bundle.tar.gz> --dest <dir> --sha256 <expected hex> [--allow-secret <relpath>]... [--force]
#                      [--head-sha <sha>] [--mode new-seat|takeover] [--seat <name>] [--key-file <path>] [--key-sha256 <hex>]
#
# Requires the bundle SHA-256, validates the v5 receipt and re-runs the local
# strict Merkle check before writing anything to <dir>. Bundled PASS receipts
# are never trusted. If <dir> exists and is not empty, refuses unless --force.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=teleport-lib.sh
. "$HERE/teleport-lib.sh"

TB=""; DEST=""; EXPECT=""; FORCE=0; ALLOW=(); EXTRA=()
while [ $# -gt 0 ]; do
  case "$1" in
    --dest|--sha256|--allow-secret|--head-sha|--mode|--seat|--key-file|--key-sha256) teleport_need_value "$1" "$#" ;;
  esac
  case "$1" in
    --dest) DEST="$2"; shift 2 ;;
    --sha256) EXPECT="$2"; shift 2 ;;
    --allow-secret) ALLOW+=(--allow-secret "$2"); shift 2 ;;
    --head-sha|--mode|--seat|--key-file|--key-sha256) EXTRA+=("$1" "$2"); shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) if [ -z "$TB" ]; then TB="$1"; shift; else echo "unexpected arg: $1" >&2; exit 2; fi ;;
  esac
done
if [ -z "$TB" ] || [ -z "$DEST" ]; then echo "usage: teleport-unpack.sh <bundle.tar.gz> --dest <dir> --sha256 <hex> [--allow-secret <relpath>] [--force]" >&2; exit 2; fi
[ -f "$TB" ] || { echo "UNPACK REFUSED: bundle not found" >&2; exit 1; }

# Verify and extract one private snapshot so the archive cannot change between checks.
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
cp -- "$TB" "$STAGE/bundle.tar.gz"
mkdir "$STAGE/tree"

args=("$STAGE/bundle.tar.gz" --require-v5)
[ -n "$EXPECT" ] && args+=(--sha256 "$EXPECT")
[ "${#ALLOW[@]}" -gt 0 ] && args+=("${ALLOW[@]}")
[ "${#EXTRA[@]}" -gt 0 ] && args+=("${EXTRA[@]}")
if ! bash "$HERE/teleport-verify.sh" "${args[@]}"; then
  echo "UNPACK REFUSED: verify failed" >&2; exit 1
fi

if [ -L "$DEST" ]; then echo "UNPACK REFUSED: destination is a symlink" >&2; exit 3; fi
if [ -d "$DEST" ] && [ -n "$(ls -A -- "$DEST" 2>/dev/null)" ] && [ "$FORCE" -ne 1 ]; then
  echo "UNPACK REFUSED: $DEST is not empty (use --force after snapshotting)" >&2; exit 3
fi

extract() {
  if tar --version 2>/dev/null | grep -q 'GNU tar'; then
    tar -xzf "$STAGE/bundle.tar.gz" -C "$1" --no-same-owner
  else
    tar -xzf "$STAGE/bundle.tar.gz" -C "$1"
  fi
}
extract "$STAGE/tree"
if ! python3 "$HERE/teleport-v5.py" dest "$STAGE/tree" "$DEST"; then
  echo "UNPACK REFUSED: unsafe destination" >&2; exit 3
fi

mkdir -p "$DEST"
extract "$DEST"
echo "UNPACKED into $DEST"
echo "TOP-LEVEL:"
( cd "$DEST" && find . -mindepth 1 -maxdepth 1 | sed 's|^\./|  |' | sort )
echo "NEXT: follow the KT unpack map, run npm install --ignore-scripts where package.json exists, then the gap check."
