#!/usr/bin/env bash
# teleport-pack.sh — build a Teleport bundle from a scope manifest.
#
# Usage:
#   teleport-pack.sh --root <source dir> --manifest <SCOPE-MANIFEST.md> --out <bundle.tar.gz> [--allow-secret <relpath>]...
#
# Manifest lines that select files (everything else in the manifest is prose):
#   MOVE <path relative to --root>        a file or directory to pack
#   MOVE <path> -> <path in bundle>       same, renamed inside the bundle
# Paths listed under STAY are never packed. Forbidden paths (.key, *.pem, .env with
# values, node_modules, seat-keys, ops/private, browser profiles, .git) are left out
# and reported by name. Any secret-looking CONTENT in what remains fails the pack
# unless that path is named with --allow-secret (use only for a reviewed false positive).
# Output: excluded list, sha256, size. Never prints file content.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=teleport-lib.sh
. "$HERE/teleport-lib.sh"

ROOT=""; MANIFEST=""; OUT=""; ALLOW=()
usage() { sed -n '2,16p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --manifest) MANIFEST="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --allow-secret) ALLOW+=("$2"); shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown arg: $1" >&2; usage; exit 2 ;;
  esac
done
if [ -z "$ROOT" ] || [ -z "$MANIFEST" ] || [ -z "$OUT" ]; then usage; exit 2; fi
[ -d "$ROOT" ] || { echo "root not found: $ROOT" >&2; exit 2; }
[ -f "$MANIFEST" ] || { echo "manifest not found: $MANIFEST" >&2; exit 2; }
ROOT="$(cd "$ROOT" && pwd)"

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/tree"

moved=0
while IFS= read -r line || [ -n "$line" ]; do
  line="${line#"${line%%[![:space:]]*}"}"          # ltrim
  line="${line#- }"; line="${line#\* }"             # optional list bullet
  line="${line#\`}"
  case "$line" in
    MOVE\ *|MOVE:*|move\ *) ;;
    *) continue ;;
  esac
  spec="${line#[Mm][Oo][Vv][Ee]}"; spec="${spec#:}"; spec="${spec#"${spec%%[![:space:]]*}"}"
  src="$spec"; dst=""
  if [[ "$spec" == *" -> "* ]]; then src="${spec%% -> *}"; dst="${spec##* -> }"; fi
  src="${src%\`}"; src="${src%\"\"}"; src="${src#\`}"
  src="$(printf '%s' "$src" | sed -e 's/[[:space:]]*$//' -e 's/^\`//' -e 's/\`$//')"
  dst="$(printf '%s' "$dst" | sed -e 's/[[:space:]]*$//' -e 's/^\`//' -e 's/\`$//')"
  [ -n "$dst" ] || dst="$src"
  case "$src/$dst" in /*|*..*) echo "MANIFEST bad path: $src -> $dst" >&2; exit 2 ;; esac
  if [ ! -e "$ROOT/$src" ] && [ ! -L "$ROOT/$src" ]; then echo "MANIFEST missing: $src" >&2; exit 3; fi
  mkdir -p "$STAGE/tree/$(dirname "$dst")"
  cp -a -- "$ROOT/$src" "$STAGE/tree/$dst"
  moved=$((moved+1))
done < "$MANIFEST"
[ "$moved" -gt 0 ] || { echo "manifest has no MOVE lines" >&2; exit 3; }

# Drop forbidden paths (reported by name only).
excluded=0
while IFS= read -r -d '' f; do
  rel="${f#"$STAGE"/tree/}"
  if reason="$(teleport_forbidden_reason "$rel")"; then
    printf 'EXCLUDED %s %s\n' "$reason" "$rel"; rm -rf -- "$f"; excluded=$((excluded+1))
  fi
done < <(find "$STAGE/tree" -mindepth 1 \( -type f -o -type l -o -type d \) -print0)
# drop now-empty forbidden dirs is harmless; leave structure otherwise.

# Drop links that escape the staged tree (reported by name only).
while IFS= read -r -d '' l; do
  t="$(readlink -- "$l")"; drop=0
  case "$t" in /*) drop=1 ;; *)
    resolved="$(realpath -m -- "$(dirname "$l")/$t")"
    case "$resolved/" in "$STAGE/tree/"*) ;; *) drop=1 ;; esac ;;
  esac
  if [ "$drop" -eq 1 ]; then printf 'EXCLUDED link-escapes %s\n' "${l#"$STAGE"/tree/}"; rm -f -- "$l"; excluded=$((excluded+1)); fi
done < <(find "$STAGE/tree" -type l -print0)

# Secret content scan.
scan_out="$(teleport_scan_dir "$STAGE/tree" || true)"
if [ -n "$scan_out" ]; then
  remaining=""
  while IFS= read -r s; do
    p="${s#SECRET * }"; skip=0
    for a in "${ALLOW[@]+"${ALLOW[@]}"}"; do [ "$a" = "$p" ] && skip=1; done
    if [ "$skip" -eq 1 ]; then printf 'ALLOWED-FALSE-POSITIVE %s\n' "$s"; else remaining+="$s"$'\n'; fi
  done <<< "$scan_out"
  if [ -n "${remaining//$'\n'/}" ]; then
    printf '%s' "$remaining"
    echo "PACK FAIL: secret-looking content found (paths and rules above; content not shown). Remove it or move the secret to the vault." >&2
    exit 5
  fi
fi

mkdir -p "$(dirname "$OUT")"
tar -czf "$OUT" -C "$STAGE/tree" .
chmod 600 "$OUT"
gzip -t "$OUT"
# Self-check the finished archive with the same member rules verify uses.
teleport_check_members "$OUT" >/dev/null || { echo "PACK FAIL: archive member check" >&2; exit 6; }
echo "MOVED $moved manifest entries; EXCLUDED $excluded forbidden paths"
echo "FILES $(tar -tzf "$OUT" | grep -vc '/$' || true)"
echo "SIZE $(stat -c %s "$OUT") bytes"
echo "SHA256 $(teleport_sha256 "$OUT")  $OUT"
