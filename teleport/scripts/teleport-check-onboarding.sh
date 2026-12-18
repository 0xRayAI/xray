#!/usr/bin/env bash
# teleport-check-onboarding.sh — every repo path referenced by teleport/ONBOARDING.md
# must exist in the repo (or in the unpacked kit, for teleport/ paths).
#
# Usage: teleport-check-onboarding.sh [repo-root]
# Default repo root: the parent of the teleport/ directory holding this script.
# References are backtick-quoted paths that start with grok-bot/, house/, or teleport/.
# Prints "MISSING <path>" for each missing reference. Exit 0 = all present.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
ROOT="${1:-$(cd "$HERE/../.." && pwd)}"
DOC="$HERE/../ONBOARDING.md"
[ -f "$DOC" ] || DOC="$ROOT/teleport/ONBOARDING.md"
[ -f "$DOC" ] || { echo "ONBOARDING.md not found" >&2; exit 2; }
missing=0; count=0
while IFS= read -r p; do
  [ -n "$p" ] || continue
  count=$((count+1))
  if [ -e "$ROOT/$p" ]; then printf 'OK      %s\n' "$p"; else printf 'MISSING %s\n' "$p"; missing=$((missing+1)); fi
done < <(grep -oE '`(grok-bot|house|teleport)/[A-Za-z0-9._/-]+`' "$DOC" | tr -d '`' | sed 's:/$::' | sort -u)
echo "ONBOARDING REFS: $count checked, $missing missing (root $ROOT)"
[ "$missing" -eq 0 ]
