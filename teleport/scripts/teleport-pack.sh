#!/usr/bin/env bash
# teleport-pack.sh — build a Teleport bundle from a scope manifest.
#
# Usage:
#   teleport-pack.sh --root <source dir> --manifest <SCOPE-MANIFEST.md> --out <bundle.tar.gz> [--allow-secret <relpath>]... [--mode new-seat|takeover] [--seat <name>] [--parent-seat <name>] [--head-sha <sha>]
#
# Manifest lines that select files (everything else in the manifest is prose):
#   MOVE <path relative to --root>        a file or directory to pack
#   MOVE <path> -> <path in bundle>       same, renamed inside the bundle
# Both paths must be relative and must not contain "..".
# Paths listed under STAY are never packed. Forbidden paths (*.key, *.pem, their
# backups, .env with values, node_modules, seat-keys, ops/private, browser
# profiles, .git; case-insensitive) are left out and reported by name. Symlinks
# that escape the tree, dangle, or point at an excluded path are dropped and
# reported. Any secret-looking CONTENT in what remains fails the pack unless that
# path is named with --allow-secret (only for a reviewed false positive). Allowed
# paths are recorded in .teleport-allow-secret at the bundle root as an informational receipt only;
# Output: excluded list, sha256, size. Never prints file content.
# Portable: bash 3.2+, GNU or BSD tools, python3.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=teleport-lib.sh
. "$HERE/teleport-lib.sh"

ROOT=""; MANIFEST=""; OUT=""; ALLOW=(); V5=()
usage() { sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; }
while [ $# -gt 0 ]; do
  case "$1" in
    --root|--manifest|--out|--allow-secret|--mode|--seat|--parent-seat|--head-sha) teleport_need_value "$1" "$#" ;;
  esac
  case "$1" in
    --root) ROOT="$2"; shift 2 ;;
    --manifest) MANIFEST="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    --mode|--seat|--parent-seat|--head-sha) V5+=("$1" "$2"); shift 2 ;;
    --allow-secret) ALLOW+=("${2#./}"); shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "unknown arg: $1" >&2; usage; exit 2 ;;
  esac
done
if [ -z "$ROOT" ] || [ -z "$MANIFEST" ] || [ -z "$OUT" ]; then usage; exit 2; fi
[ -d "$ROOT" ] || { echo "root not found: $ROOT" >&2; exit 2; }
[ -f "$MANIFEST" ] || { echo "manifest not found: $MANIFEST" >&2; exit 2; }
ROOT="$(cd "$ROOT" && pwd -P)"
command -v python3 >/dev/null 2>&1 || { echo "PACK FAIL: python3 is required (member and link checks); nothing written" >&2; exit 7; }

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
mkdir -p "$STAGE/tree"
TREE="$STAGE/tree"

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
  src="$(printf '%s' "$src" | sed -e 's/[[:space:]]*$//' -e 's/^\`//' -e 's/\`$//')"
  dst="$(printf '%s' "$dst" | sed -e 's/[[:space:]]*$//' -e 's/^\`//' -e 's/\`$//')"
  [ -n "$dst" ] || dst="$src"
  for pth in "$src" "$dst"; do
    case "$pth" in
      /*) echo "MANIFEST bad path (absolute): $src -> $dst" >&2; exit 2 ;;
      ..|../*|*/../*|*/..) echo "MANIFEST bad path (..): $src -> $dst" >&2; exit 2 ;;
      '') echo "MANIFEST bad path (empty): $src -> $dst" >&2; exit 2 ;;
    esac
  done
  if [ ! -e "$ROOT/$src" ] && [ ! -L "$ROOT/$src" ]; then echo "MANIFEST missing: $src" >&2; exit 3; fi
  mkdir -p "$TREE/$(dirname "$dst")"
  cp -a -- "$ROOT/$src" "$TREE/$dst"
  moved=$((moved+1))
done < "$MANIFEST"
[ "$moved" -gt 0 ] || { echo "manifest has no MOVE lines" >&2; exit 3; }

# Drop forbidden paths (reported by name only).
excluded=0
while IFS= read -r -d '' f; do
  [ -e "$f" ] || [ -L "$f" ] || continue
  rel="${f#"$TREE"/}"
  if reason="$(teleport_forbidden_reason "$rel")"; then
    printf 'EXCLUDED %s %s\n' "$reason" "$rel"; rm -rf -- "$f"; excluded=$((excluded+1))
  fi
done < <(find "$TREE" -mindepth 1 \( -type f -o -type l -o -type d \) -print0)

# Drop symlinks that escape the tree, are absolute, dangle, or point at an
# excluded path (reported by name only). Repeat until stable, because dropping
# one link can make another dangle.
TREE_PHYS="$(cd -P "$TREE" && pwd -P)"
changed=1
while [ "$changed" -eq 1 ]; do
  changed=0
  while IFS= read -r -d '' l; do
    t="$(readlink -- "$l")"; why=""
    case "$t" in /*) why="link-absolute" ;; esac
    if [ -z "$why" ]; then
      resolved="$(teleport_resolve "$(dirname "$l")/$t")"
      case "$resolved/" in "$TREE_PHYS/"*) ;; *) why="link-escapes" ;; esac
      if [ -z "$why" ] && [ ! -e "$l" ]; then why="link-dangling-or-excluded-target"; fi
    fi
    if [ -n "$why" ]; then
      printf 'EXCLUDED %s %s\n' "$why" "${l#"$TREE"/}"; rm -f -- "$l"
      excluded=$((excluded+1)); changed=1
    fi
  done < <(find "$TREE" -type l -print0)
done

# Teleport v5 receipt binds the transferred content to a commit and suit version.
# Repacking replaces metadata from an earlier Teleport transfer.
rm -rf -- "$TREE/.teleport-receipt.json" "$TREE/.teleport-merkle"
python3 "$HERE/teleport-v5.py" create "$TREE" --root "$ROOT" --manifest "$MANIFEST" ${V5[@]+"${V5[@]}"} || { echo "PACK FAIL: Teleport v5 receipt" >&2; exit 8; }

# Write allowed paths inside the bundle as an informational receipt only.
# verify/unpack do NOT trust it; the auditor passes --allow-secret explicitly (#1391).
if [ "${#ALLOW[@]}" -gt 0 ]; then
  printf '%s\n' "${ALLOW[@]}" > "$TREE/$TELEPORT_ALLOW_FILE"
fi
TELEPORT_ALLOW="$(printf '%s\n' "${ALLOW[@]+"${ALLOW[@]}"}")"
export TELEPORT_ALLOW

# Secret content scan.
scan_out="$(teleport_scan_dir "$TREE" || true)"
if [ -n "$scan_out" ]; then
  remaining=""
  while IFS= read -r s; do
    [ -n "$s" ] || continue
    case "$s" in
      ALLOWED\ *) printf '%s\n' "$s"; continue ;;
    esac
    remaining+="$s"$'\n'
  done <<< "$scan_out"
  if [ -n "$remaining" ]; then
    printf '%s' "$remaining"
    echo "PACK FAIL: secret-looking content found (paths and rules above; content not shown). Remove it or move the secret to the vault." >&2
    exit 5
  fi
fi

mkdir -p "$(dirname "$OUT")"
tar -czf "$OUT" -C "$TREE" .
chmod 600 "$OUT"
gzip -t "$OUT"
# Self-check the finished archive with the same member rules verify uses.
teleport_check_members "$OUT" >/dev/null || { echo "PACK FAIL: archive member check" >&2; exit 6; }
echo "MOVED $moved manifest entries; EXCLUDED $excluded forbidden paths"
echo "FILES $(tar -tzf "$OUT" | grep -vc '/$' || true)"
echo "SIZE $(teleport_size "$OUT") bytes"
echo "SHA256 $(teleport_sha256 "$OUT")  $OUT"
