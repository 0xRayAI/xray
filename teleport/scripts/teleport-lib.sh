#!/usr/bin/env bash
# teleport-lib.sh — shared checks for the Teleport seat-port kit.
# Source this from teleport-pack.sh / teleport-verify.sh / teleport-unpack.sh.
# HARD: nothing in this file ever prints file CONTENT. Findings name the path and
# the rule only, so a secret can never leak through a scan report.

# ---- forbidden paths -------------------------------------------------------
# .env handling: any .env / .env.<x> / *.env is forbidden UNLESS it ends in
# .example, .sample or .template (names and load paths only, no values).
teleport_forbidden_reason() {
  local p="${1#./}" b
  b="${p##*/}"
  case "$b" in
    *.key|*.pem|*.p12|*.pfx) echo "key-or-pem"; return 0 ;;
    *.env.example|*.env.sample|*.env.template) ;;
    .env|.env.*|*.env) echo "env-file"; return 0 ;;
    *credential*) echo "credential-file"; return 0 ;;
    id_rsa|id_ed25519|id_ecdsa|.npmrc|.netrc|.pypirc) echo "credential-file"; return 0 ;;
  esac
  case "/$p/" in
    */node_modules/*) echo "node_modules"; return 0 ;;
    */seat-keys/*) echo "seat-keys"; return 0 ;;
    */ops/private/*) echo "private-dir"; return 0 ;;
    */chrome-profile/*|*/.chrome/*|*/chromium/*|*/browser-profile/*|*/.mozilla/*|*/user-data-dir/*) echo "browser-profile"; return 0 ;;
    */.git/*) echo "git-dir"; return 0 ;;
  esac
  return 1
}

# ---- secret content patterns ----------------------------------------------
# Each entry: <rule-name><TAB><extended regex>. Deliberately broad; fix a false
# positive by editing the file, never by printing it.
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
    jwt                  'eyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}' \
    token-assign         '(RAILWAY_(API_)?TOKEN|WEBHOOK_SECRET[A-Z0-9_]*|[A-Z0-9_]*WAKE_KEY)[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9+/_=-]{16,}' \
    secret-assign        '(^|[^A-Za-z0-9_])([Pp]assword|[Pp]asswd|[Ss]ecret|[Aa]pi[_-]?[Kk]ey|[Pp]rivate[_-]?[Kk]ey|[Aa]ccess[_-]?[Tt]oken|[Ww]ebhook[_-]?[Ss]ecret|[Cc]lient[_-]?[Ss]ecret)[[:space:]]*[=:][[:space:]]*["'"'"']?[A-Za-z0-9+/_.=-]{16,}'
}

# teleport_scan_dir <dir>: prints "SECRET <rule> <relative path>" per hit; returns 1 on any hit.
teleport_scan_dir() {
  local dir="$1" rule re hits=0 f
  while IFS=$'\t' read -r rule re; do
    while IFS= read -r -d '' f; do
      printf 'SECRET %s %s\n' "$rule" "${f#"$dir"/}"
      hits=$((hits+1))
    done < <(grep -rIlE --binary-files=text -e "$re" -- "$dir" 2>/dev/null | tr '\n' '\0')
  done < <(teleport_secret_rules)
  [ "$hits" -eq 0 ]
}

# teleport_check_members <tarball>: flags forbidden paths, absolute paths, .. traversal,
# links that escape the tree, and special entries. Prints "FORBIDDEN <reason> <path>".
teleport_check_members() {
  local tb="$1" bad=0 line type rest name target norm reason base dir depth part ok
  while IFS= read -r line; do
    type="${line:0:1}"
    # perms owner size date time name...  (collapse runs of spaces first)
    rest="$(printf '%s' "$line" | tr -s ' ')"
    rest="${rest#* }"; rest="${rest#* }"; rest="${rest#* }"; rest="${rest#* }"; rest="${rest#* }"
    name="$rest"; target=""
    case "$type" in
      l) name="${rest%% -> *}"; target="${rest##* -> }" ;;
      h) name="${rest%% link to *}"; target="${rest##* link to }" ;;
    esac
    norm="${name#./}"
    case "$norm" in
      /*) printf 'FORBIDDEN absolute-path %s\n' "$name"; bad=1 ;;
      ..|../*|*/../*|*/..) printf 'FORBIDDEN dotdot-path %s\n' "$name"; bad=1 ;;
    esac
    if reason="$(teleport_forbidden_reason "$norm")"; then
      printf 'FORBIDDEN %s %s\n' "$reason" "$name"; bad=1
    fi
    case "$type" in
      l|h)
        case "$target" in
          /*) printf 'FORBIDDEN link-absolute %s -> %s\n' "$name" "$target"; bad=1; continue ;;
        esac
        if [ "$type" = l ]; then dir="${norm%/*}"; [ "$dir" = "$norm" ] && dir="."; base="$dir/$target"; else base="$target"; fi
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
      c|b|p|s) printf 'FORBIDDEN special-entry %s\n' "$name"; bad=1 ;;
    esac
  done < <(tar -tvzf "$tb")
  [ "$bad" -eq 0 ]
}

teleport_sha256() { sha256sum -- "$1" | awk '{print $1}'; }
