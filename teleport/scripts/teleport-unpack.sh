#!/usr/bin/env bash
# teleport-unpack.sh — verify, then unpack a Teleport bundle.
#
# Usage:
#   teleport-unpack.sh <bundle.tar.gz> --dest <dir> [--sha256 <expected hex>] [--force]
#
# Runs teleport-verify.sh first and refuses to unpack on FAIL. Extracts into
# <dir> (created if missing). If <dir> exists and is not empty, refuses unless
# --force is given; with --force, existing files with the same path are
# overwritten, so snapshot them first (see TELEPORT.md rollback).
# Prints the top-level entries so the unpack map in the KT can be checked.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

TB=""; DEST=""; EXPECT=""; FORCE=0
while [ $# -gt 0 ]; do
  case "$1" in
    --dest) DEST="$2"; shift 2 ;;
    --sha256) EXPECT="$2"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) sed -n '2,13p' "$0"; exit 0 ;;
    *) if [ -z "$TB" ]; then TB="$1"; shift; else echo "unexpected arg: $1" >&2; exit 2; fi ;;
  esac
done
if [ -z "$TB" ] || [ -z "$DEST" ]; then echo "usage: teleport-unpack.sh <bundle.tar.gz> --dest <dir> [--sha256 <hex>] [--force]" >&2; exit 2; fi

args=("$TB")
[ -n "$EXPECT" ] && args+=(--sha256 "$EXPECT")
if ! bash "$HERE/teleport-verify.sh" "${args[@]}"; then
  echo "UNPACK REFUSED: verify failed" >&2; exit 1
fi

if [ -d "$DEST" ] && [ -n "$(ls -A -- "$DEST" 2>/dev/null)" ] && [ "$FORCE" -ne 1 ]; then
  echo "UNPACK REFUSED: $DEST is not empty (use --force after snapshotting)" >&2; exit 3
fi
mkdir -p "$DEST"
tar -xzf "$TB" -C "$DEST" --no-same-owner 2>/dev/null || tar -xzf "$TB" -C "$DEST"
echo "UNPACKED into $DEST"
echo "TOP-LEVEL:"
( cd "$DEST" && find . -mindepth 1 -maxdepth 1 | sed 's|^\./|  |' | sort )
echo "NEXT: follow the KT unpack map, run npm install where package.json exists, then the gap check."
