#!/usr/bin/env bash
# teleport-lib.sh — shared checks for the Teleport seat-port kit.
# Source this from teleport-pack.sh / teleport-verify.sh / teleport-unpack.sh.
# HARD: nothing in this file ever prints file CONTENT. Findings name the path and
# the rule only, so a secret can never leak through a scan report.
# Portable: bash 3.2+ (macOS), GNU tar or bsdtar, python3 (member + link checks).

# Name of the optional file pack writes into the bundle root listing the paths
# that were allowed with --allow-secret (informational receipt only; verify and unpack do not trust it).
TELEPORT_ALLOW_FILE=".teleport-allow-secret"

# ---- forbidden paths -------------------------------------------------------
# Case-insensitive. Key/cert files match with any backup suffix (*.key, *.key.bak,
# *.pem.old, ...). .env files (.env, .env.<x>, *.env, *.env.<x>, .ENV) are
# forbidden UNLESS the name ends in .example, .sample or .template.
teleport_forbidden_reason() {
  local p="${1#./}" b lb lp
  b="${p##*/}"
  lb="$(printf '%s' "$b" | tr '[:upper:]' '[:lower:]')"
  lp="$(printf '%s' "$p" | tr '[:upper:]' '[:lower:]')"
  case "$lb" in
    *.key|*.key.*|*.pem|*.pem.*|*.p12|*.p12.*|*.pfx|*.pfx.*) echo "key-or-pem"; return 0 ;;
    *.env.example|*.env.sample|*.env.template|env.example|env.sample|env.template) ;;
    .env|.env.*|*.env|*.env.*) echo "env-file"; return 0 ;;
    *credential*) echo "credential-file"; return 0 ;;
    id_rsa|id_rsa.*|id_ed25519|id_ed25519.*|id_ecdsa|.npmrc|.netrc|.pypirc) echo "credential-file"; return 0 ;;
  esac
  case "/$lp/" in
    */node_modules/*) echo "node_modules"; return 0 ;;
    */seat-keys/*|*/seat_keys/*) echo "seat-keys"; return 0 ;;
    */ops/private/*) echo "private-dir"; return 0 ;;
    */chrome-profile/*|*/.chrome/*|*/chromium/*|*/browser-profile/*|*/.mozilla/*|*/user-data-dir/*) echo "browser-profile"; return 0 ;;
    */.git/*) echo "git-dir"; return 0 ;;
  esac
  return 1
}

# ---- secret content patterns ----------------------------------------------
# Each entry: <rule-name><TAB><extended regex>. Deliberately broad; fix a false
# positive by editing the file, or name the path with --allow-secret after review.
# key-secret-token-b64 / key-hex-assign: KEY/SECRET/TOKEN must be a whole name-part
# (case-insensitive), preceded by start-of-name or a non-alphanumeric char (_, -, .)
# or by a lowercase-to-Uppercase camelCase transition (authToken, apiKey), and followed by
# end-of-name then = or :. Plain words (monkey, donkey, turkey, token_count) do not match.
# Name-part spelling: KEY/SECRET/TOKEN, Key/Secret/Token, or all caps. Other mixed case is not matched.
teleport_secret_rules() {
  printf '%s\t%s\n' \
    pem-block            '-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY( BLOCK)?-----' \
    github-token         '(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})' \
    openai-style-key     'sk-[A-Za-z0-9_-]{32,}' \
    xai-key              'xai-[A-Za-z0-9]{40,}' \
    slack-token          'xox[abprs]-[A-Za-z0-9-]{10,}' \
    aws-access-key       'AKIA[0-9A-Z]{16}' \
    google-api-key       'AIza[0-9A-Za-z_-]{35}' \
    npm-token            'npm_[A-Za-z0-9]{36}' \
    jwt                  'eyJ[A-Za-z0-9_-]{10,}\\.eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}' \
    private-key-assign   '[A-Za-z0-9_-]*[Pp][Rr][Ii][Vv][Aa][Tt][Ee][_-]?[Kk][Ee][Yy]["'"'"']?[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9+/_=-]{16,}' \
    key-secret-token-b64 '((([^A-Za-z0-9]|^)([Kk][Ee][Yy]|[Ss][Ee][Cc][Rr][Ee][Tt]|[Tt][Oo][Kk][Ee][Nn]))|([a-z](Key|KEY|Secret|SECRET|Token|TOKEN)))["'"''"'"]?[[:space:]]*[=:][[:space:]]*["'"''"'"]?[A-Za-z0-9+/_=-]{40,}' \
    key-hex-assign       '((([^A-Za-z0-9]|^)[Kk][Ee][Yy])|([a-z](Key|KEY)))["'"''"'"]?[[:space:]]*[=:][[:space:]]*["'"''"'"]?[0-9a-fA-F]{32,}' \
    token-assign         '(RAILWAY_(API_)?TOKEN|WEBHOOK_SECRET[A-Z0-9_]*|[A-Z0-9_]*WAKE_KEY)[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9+/_=-]{16,}' \
    secret-assign        '([Pp]assword|[Pp]asswd|[Ss]ecret|[Aa]pi[_-]?[Kk]ey|[Aa]ccess[_-]?[Tt]oken|[Ww]ebhook[_-]?[Ss]ecret|[Cc]lient[_-]?[Ss]ecret)["'"'"']?[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9+/_.=-]{16,}'
}

# teleport_is_allowed <relpath>: true if the path is in TELEPORT_ALLOW (newline list).
teleport_is_allowed() {
  local a
  [ -n "${TELEPORT_ALLOW:-}" ] || return 1
  while IFS= read -r a; do
    [ -n "$a" ] || continue
    a="${a#./}"
    [ "$a" = "${1#./}" ] && return 0
  done <<< "$TELEPORT_ALLOW"
  return 1
}

# teleport_scan_dir <dir>: prints "SECRET <rule> <relative path>" per hit (skipping
# paths in TELEPORT_ALLOW); prints "ALLOWED <rule> <path>" for allowed hits.
# Returns 1 on any un-allowed hit.
# Hex seat keys: a 64-hex value inside SEAT_KEYS JSON, or a line that is only a
# 64-hex value, is flagged. sha256 hashes are NOT flagged when they are labelled
# on the same line (sha256, sha-256, sha:, shasum) or written in shasum/sha256sum
# output form (<64hex><space><space or *><filename>).
teleport_scan_dir() {
  local dir="$1" rule re hits=0 f rel tag
  while IFS=$'\t' read -r rule re; do
    while IFS= read -r -d '' f; do
      rel="${f#"$dir"/}"
      [ "$rel" = "$TELEPORT_ALLOW_FILE" ] && continue
      if teleport_is_allowed "$rel"; then printf 'ALLOWED %s %s\n' "$rule" "$rel"; continue; fi
      printf 'SECRET %s %s\n' "$rule" "$rel"
      hits=$((hits+1))
    done < <(grep -rIlE --binary-files=text -e "$re" -- "$dir" 2>/dev/null | tr '\n' '\0')
  done < <(teleport_secret_rules)
  while IFS= read -r -d '' f; do
    rel="${f#"$dir"/}"
    [ "$rel" = "$TELEPORT_ALLOW_FILE" ] && continue
    tag=""
    if grep -E 'SEAT_KEYS' "$f" 2>/dev/null | grep -vE '[Ss][Hh][Aa]-?256' | grep -qE '[0-9a-fA-F]{64}'; then tag="seat-keys-hex"; fi
    if grep -qE '^[[:space:]]*[0-9a-fA-F]{64}[[:space:]]*$' "$f" 2>/dev/null; then tag="${tag:+$tag,}bare-hex-key"; fi
    [ -n "$tag" ] || continue
    if teleport_is_allowed "$rel"; then printf 'ALLOWED %s %s\n' "$tag" "$rel"; continue; fi
    printf 'SECRET %s %s\n' "$tag" "$rel"
    hits=$((hits+1))
  done < <(find "$dir" -type f -print0)
  [ "$hits" -eq 0 ]
}

# teleport_resolve <path>: print the path with symlinks resolved, tolerating a
# tail that does not exist (like GNU realpath -m). Pure bash + readlink; works
# on macOS where realpath -m is missing.
teleport_resolve() {
  local p="$1" dir base target hops=0
  case "$p" in /*) ;; *) p="$PWD/$p" ;; esac
  while :; do
    dir="$(dirname -- "$p")"; base="$(basename -- "$p")"
    if [ -d "$dir" ]; then dir="$(cd -P -- "$dir" && pwd -P)"; else dir="$(teleport_resolve "$dir")"; fi
    if [ "$base" = "/" ] || [ -z "$base" ]; then p="$dir"; break; fi
    p="$dir/$base"; [ "$dir" = "/" ] && p="/$base"
    if [ -L "$p" ]; then
      hops=$((hops+1)); [ "$hops" -gt 40 ] && { printf '%s\n' "$p"; return 1; }
      target="$(readlink -- "$p")"
      case "$target" in /*) p="$target" ;; *) p="$dir/$target" ;; esac
      continue
    fi
    break
  done
  p="$(printf '%s' "$p" | sed -e 's://*:/:g' -e 's:/$::')"
  printf '%s\n' "${p:-/}"
}

# teleport_check_members <tarball>: flags forbidden paths, absolute paths, ..
# traversal, links that escape the tree, and special entries.
# Member names are also read with tar -tzf. Types and link targets come from
# python3's tarfile module, so GNU tar and bsdtar (which differ in -tv columns)
# behave the same.
# Prints "FORBIDDEN <reason> <path>". Returns 1 if any finding.
teleport_check_members() {
  local tb="$1" bad=0 kind name target norm reason base dir depth part ok names
  command -v python3 >/dev/null 2>&1 || { echo "FORBIDDEN python3-missing (needed to read link targets)"; return 1; }
  names="$(tar -tzf "$tb")" || { echo "FORBIDDEN unreadable-archive $tb"; return 1; }
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    case "$name" in /*) printf 'FORBIDDEN absolute-path %s\n' "$name"; bad=1 ;; esac
    case "/${name#./}/" in */../*) printf 'FORBIDDEN dotdot-path %s\n' "$name"; bad=1 ;; esac
  done <<< "$names"
  while IFS=$'\t' read -r kind name target; do
    [ -n "$name" ] || continue
    norm="${name#./}"
    case "$name" in /*) continue ;; esac
    case "/$norm/" in */../*) continue ;; esac
    if reason="$(teleport_forbidden_reason "$norm")"; then
      printf 'FORBIDDEN %s %s\n' "$reason" "$name"; bad=1
    fi
    case "$kind" in
      l|h)
        case "$target" in
          /*) printf 'FORBIDDEN link-absolute %s -> %s\n' "$name" "$target"; bad=1; continue ;;
        esac
        if [ "$kind" = l ]; then dir="${norm%/*}"; [ "$dir" = "$norm" ] && dir="."; base="$dir/$target"; else base="$target"; fi
        depth=0; ok=1
        local IFS=/
        for part in $base; do
          case "$part" in
            ''|.) ;;
            ..) depth=$((depth-1)) ;;
            *) depth=$((depth+1)) ;;
          esac
          [ "$depth" -lt 0 ] && ok=0
        done
        unset IFS
        [ "$ok" -eq 0 ] && { printf 'FORBIDDEN link-escapes %s -> %s\n' "$name" "$target"; bad=1; }
        ;;
      s) printf 'FORBIDDEN special-entry %s\n' "$name"; bad=1 ;;
    esac
  done < <(python3 - "$tb" <<'PY'
import sys, tarfile
with tarfile.open(sys.argv[1], "r:*") as t:
    for m in t:
        if m.issym(): k = "l"
        elif m.islnk(): k = "h"
        elif m.ischr() or m.isblk() or m.isfifo(): k = "s"
        elif m.isdir(): k = "d"
        else: k = "f"
        link = m.linkname if k in ("l", "h") else ""
        sys.stdout.write("%s\t%s\t%s\n" % (k, m.name, link))
PY
)
  [ "$bad" -eq 0 ]
}

teleport_sha256() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum -- "$1" | awk '{print $1}'; else shasum -a 256 -- "$1" | awk '{print $1}'; fi
}

teleport_size() { wc -c < "$1" | tr -d ' '; }

# teleport_need_value <option> <remaining argc>: error if the option has no value.
teleport_need_value() {
  if [ "$2" -lt 2 ]; then echo "option $1 needs a value" >&2; exit 2; fi
}
