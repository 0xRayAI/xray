#!/usr/bin/env bash
# teleport-selftest.sh — regression test for the Teleport kit scripts.
# Builds temp trees that reproduce every finding from the xray#1390 Strict review
# and asserts pack / verify / unpack fail, exclude, or pass as expected.
# Usage: bash teleport-selftest.sh    Exit 0 = all passed.
# Portable: bash 3.2+ (macOS), GNU tar or bsdtar. Prints no secret values.
set -u
HERE="$(cd "$(dirname "$0")" && pwd)"
PACK="$HERE/teleport-pack.sh"; VERIFY="$HERE/teleport-verify.sh"; UNPACK="$HERE/teleport-unpack.sh"
KIT="$(cd "$HERE/.." && pwd)"
T="$(mktemp -d)"
trap 'rm -rf "$T"' EXIT
pass=0; fail=0
# Earlier security cases unpack with the hash printed by pack.
export TELEPORT_TEST_REAL_UNPACK="$UNPACK"
UNPACK="$T/unpack-with-sha.sh"
cat > "$T/unpack-adapter.py" <<'ADAPTER'
#!/usr/bin/env python3
# Test adapter: supply the expected hash to preserve the earlier security cases.
import hashlib, os, sys
args=sys.argv[1:]
if "--sha256" not in args and args and os.path.isfile(args[0]):
    with open(args[0],"rb") as f: h=hashlib.sha256(f.read()).hexdigest()
    args += ["--sha256",h]
real=os.environ["TELEPORT_TEST_REAL_UNPACK"]
os.execvp("bash",["bash",real]+args)
ADAPTER
cat > "$UNPACK" <<'ADAPTER2'
#!/usr/bin/env bash
exec python3 "$(dirname "$0")/unpack-adapter.py" "$@"
ADAPTER2
ok()  { pass=$((pass+1)); printf 'PASS %s\n' "$1"; }
bad() { fail=$((fail+1)); printf 'FAIL %s\n' "$1"; }
expect_rc() { # expect_rc <want> <label> <cmd...>
  local want="$1" label="$2"; shift 2
  "$@" > "$T/out" 2> "$T/err"; local rc=$?
  if [ "$rc" -eq "$want" ]; then ok "$label (exit $rc)"; else bad "$label (want exit $want, got $rc)"; sed 's/^/    /' "$T/out" "$T/err"; fi
}
expect_out() { # expect_out <pattern> <label>
  if grep -q -- "$1" "$T/out" "$T/err"; then ok "$2"; else bad "$2 (missing: $1)"; sed 's/^/    /' "$T/out" "$T/err"; fi
}
refute_member() { # refute_member <tarball> <pattern> <label>
  if tar -tzf "$1" | grep -q -- "$2"; then bad "$3 (found $2 in bundle)"; else ok "$3"; fi
}

echo "teleport-selftest on $(uname -s), bash $BASH_VERSION, $(tar --version 2>/dev/null | head -1)"

# ---------- clean tree ----------
C="$T/clean"; mkdir -p "$C/suit/ops"
echo notes > "$C/suit/NOTES.md"; echo tracks > "$C/suit/ops/TRACKS.md"
ln -s TRACKS.md "$C/suit/ops/ok-link"
H="$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')"
{ printf 'sha256 %s  bundle.tar.gz\n' "$H"; printf '%s  bundle.tar.gz\n' "$H"; printf 'SHA256: %s\n' "$H"; printf '"sha256": "%s"\n' "$H"; } > "$C/suit/ops/receipt.md"
printf 'MOVE suit\n' > "$C/manifest.md"
expect_rc 0 "clean tree packs" bash "$PACK" --root "$C" --manifest "$C/manifest.md" --out "$T/clean.tgz"
expect_out 'SIZE [0-9][0-9]* bytes' "pack prints a non-empty SIZE"
expect_rc 0 "clean bundle verifies" bash "$VERIFY" "$T/clean.tgz"
expect_out 'TELEPORT VERIFY: PASS' "clean verify says PASS"
rm -rf "$T/u-clean"; expect_rc 0 "clean bundle unpacks" bash "$UNPACK" "$T/clean.tgz" --dest "$T/u-clean"

# ---------- kit itself ----------
mkdir -p "$T/kitsrc"; cp -R "$KIT" "$T/kitsrc/teleport"; printf 'MOVE teleport\n' > "$T/kitsrc/manifest.md"
expect_rc 0 "kit directory packs (docs do not false-positive)" bash "$PACK" --root "$T/kitsrc" --manifest "$T/kitsrc/manifest.md" --out "$T/kit.tgz"
expect_rc 0 "kit bundle verifies" bash "$VERIFY" "$T/kit.tgz"

# ---------- BLOCKER: base64 private keys in env assignments ----------
B64="$(head -c 1200 /dev/urandom | od -An -tx1 | tr -d ' \n' | fold -w 2 | while read -r x; do printf '%b' "\\x$x"; done | base64 | tr -d '\n')"
i=0
for form in eq colon quoted; do
  i=$((i+1)); D="$T/b64$i"; mkdir -p "$D/suit"; echo notes > "$D/suit/NOTES.md"; printf 'MOVE suit\n' > "$D/manifest.md"
  case "$form" in
    eq)     printf 'CRITIC_GITHUB_APP_PRIVATE_KEY=%s\n' "$B64" > "$D/suit/leak.txt" ;;
    colon)  printf 'FORGE_GITHUB_APP_PRIVATE_KEY: %s\n' "$B64" > "$D/suit/leak.txt" ;;
    quoted) printf 'GITHUB_APP_PRIVATE_KEY="%s"\n' "$B64" > "$D/suit/leak.txt" ;;
  esac
  expect_rc 5 "blocker base64 private key ($form) fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/b64$i.tgz"
  if grep -q "$B64" "$T/out" "$T/err"; then bad "blocker ($form): secret value printed"; else ok "blocker ($form): secret value not printed"; fi
  # hand-built bundle bypassing pack must fail verify
  tar -czf "$T/b64$i-raw.tgz" -C "$D" suit
  expect_rc 1 "blocker base64 private key ($form) fails verify" bash "$VERIFY" "$T/b64$i-raw.tgz"
done
# other *_KEY / *_SECRET / *_TOKEN base64 assignments
D="$T/kst"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"
printf 'MY_SERVICE_TOKEN=%s\nAPP_CLIENT_SECRET: "%s"\n' "$B64" "$B64" > "$D/suit/leak.txt"
expect_rc 5 "base64 assigned to *_TOKEN / *_SECRET fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/kst.tgz"

# ---------- FU1: absolute and .. members ----------
mkdir -p "$T/abs/fp"; echo keep > "$T/abs/fp/keep.txt"
tar -czf "$T/abs.tgz" -P -C "$T/abs/fp" "$T/abs/fp/keep.txt" 2>/dev/null || tar -czPf "$T/abs.tgz" -C "$T/abs/fp" "$T/abs/fp/keep.txt"
if tar -tzf "$T/abs.tgz" | grep -q '^/'; then ok "absolute-member tarball built"; else bad "could not build absolute-member tarball"; fi
expect_rc 1 "FU1 absolute member fails verify" bash "$VERIFY" "$T/abs.tgz"
expect_out 'FORBIDDEN absolute-path' "FU1 absolute member reported"
rm -rf "$T/u-abs"; expect_rc 1 "FU1 absolute member refused by unpack" bash "$UNPACK" "$T/abs.tgz" --dest "$T/u-abs"
mkdir -p "$T/dd"; echo k > "$T/dd/k"
if tar -czf "$T/dd.tgz" -s '|^|../|' -C "$T/dd" k 2>/dev/null && tar -tzf "$T/dd.tgz" | grep -q '^\.\./'; then :
else tar -czf "$T/dd.tgz" --transform 's|^|../|' -C "$T/dd" k 2>/dev/null; fi
if tar -tzf "$T/dd.tgz" | grep -q '^\.\./'; then
  expect_rc 1 "FU1 .. member fails verify" bash "$VERIFY" "$T/dd.tgz"
  expect_out 'FORBIDDEN dotdot-path' "FU1 .. member reported"
else bad "could not build .. member tarball"; fi
# escaping symlink in a hand-built bundle
mkdir -p "$T/esc/a"; echo x > "$T/esc/a/f"; ln -s ../../outside "$T/esc/a/l"; ln -s /etc/hostname "$T/esc/a/abs"
tar -czf "$T/esc.tgz" -C "$T/esc" .
expect_rc 1 "escaping / absolute symlink fails verify" bash "$VERIFY" "$T/esc.tgz"

# ---------- FU2: macOS portability (relative symlink + SIZE) ----------
D="$T/rel"; mkdir -p "$D/suit/ops"; echo t > "$D/suit/ops/TRACKS.md"; ln -s ops/TRACKS.md "$D/suit/link"; ln -s ../ops/TRACKS.md "$D/suit/ops/up" 2>/dev/null
printf 'MOVE suit\n' > "$D/manifest.md"
expect_rc 0 "FU2 pack with relative symlinks" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/rel.tgz"
expect_out 'SIZE [0-9][0-9]* bytes' "FU2 pack SIZE is filled"
expect_rc 0 "FU2 verify with relative symlinks" bash "$VERIFY" "$T/rel.tgz"

# ---------- FU3: case-insensitive forbidden paths and backups ----------
D="$T/case"; mkdir -p "$D/suit/SEAT_KEYS"; printf 'MOVE suit\n' > "$D/manifest.md"
echo n > "$D/suit/NOTES.md"
for f in SEAT.PEM .ENV critic.key.bak app.pem.bak seat.key.1 prod.env.local; do echo x > "$D/suit/$f"; done
echo x > "$D/suit/SEAT_KEYS/k"
expect_rc 0 "FU3 tree with forbidden names packs" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/case.tgz"
for f in SEAT.PEM .ENV critic.key.bak app.pem.bak seat.key.1 prod.env.local SEAT_KEYS; do refute_member "$T/case.tgz" "suit/$f" "FU3 $f excluded from bundle"; done
mkdir -p "$T/case-raw/suit/SEAT_KEYS"; echo n > "$T/case-raw/suit/NOTES.md"
for f in SEAT.PEM .ENV critic.key.bak app.pem.bak; do echo x > "$T/case-raw/suit/$f"; done
echo x > "$T/case-raw/suit/SEAT_KEYS/k"
tar -czf "$T/case-raw.tgz" -C "$T/case-raw" suit
expect_rc 1 "FU3 hand-built bundle with forbidden names fails verify" bash "$VERIFY" "$T/case-raw.tgz"

# ---------- FU4: hex seat keys ----------
D="$T/hex1"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"; printf 'SEAT_KEYS={"critic":"%s"}\n' "$H" > "$D/suit/keys.json"
expect_rc 5 "FU4 SEAT_KEYS JSON 64-hex fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/hex1.tgz"
tar -czf "$T/hex1-raw.tgz" -C "$D" suit; expect_rc 1 "FU4 SEAT_KEYS JSON 64-hex fails verify" bash "$VERIFY" "$T/hex1-raw.tgz"
D="$T/hex2"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"; printf '%s\n' "$H" > "$D/suit/bare.txt"
expect_rc 5 "FU4 bare 64-hex key line fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/hex2.tgz"
D="$T/hex3"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"; printf 'CHILD_KEY=%s\n' "$(printf '%s' "$H" | cut -c1-32)" > "$D/suit/k.txt"
expect_rc 5 "FU4 *_KEY assigned 32 hex fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/hex3.tgz"

# ---------- FU6: --allow-secret parity ----------
D="$T/allow"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"; printf 'pass%s = "FAKE-PLACEHOLDER-VALUE-123"\n' word > "$D/suit/fixture.md"
expect_rc 5 "FU6 fixture without allow fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/allow0.tgz"
expect_rc 0 "FU6 pack --allow-secret" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/allow.tgz" --allow-secret suit/fixture.md
expect_rc 1 "#1391 verify does NOT trust recorded allow list" bash "$VERIFY" "$T/allow.tgz"
expect_out 'INFO bundle receipt .teleport-allow-secret claims' "#1391 verify prints in-bundle receipt as INFO"
rm -rf "$T/u-allow"; expect_rc 1 "#1391 unpack does NOT trust recorded allow list" bash "$UNPACK" "$T/allow.tgz" --dest "$T/u-allow"
[ ! -e "$T/u-allow/suit/fixture.md" ] && ok "#1391 refused unpack wrote nothing" || bad "#1391 refused unpack wrote files"
rm -rf "$T/u-allow3"; expect_rc 0 "#1391 unpack passes with explicit --allow-secret" bash "$UNPACK" "$T/allow.tgz" --dest "$T/u-allow3" --allow-secret suit/fixture.md
expect_rc 0 "#1391 verify passes with explicit --allow-secret" bash "$VERIFY" "$T/allow.tgz" --allow-secret suit/fixture.md
tar -czf "$T/allow-raw.tgz" -C "$D" suit
expect_rc 1 "FU6 unrecorded fixture fails verify" bash "$VERIFY" "$T/allow-raw.tgz"
expect_rc 0 "FU6 verify --allow-secret flag" bash "$VERIFY" "$T/allow-raw.tgz" --allow-secret suit/fixture.md
rm -rf "$T/u-allow2"; expect_rc 0 "FU6 unpack --allow-secret flag" bash "$UNPACK" "$T/allow.tgz" --dest "$T/u-allow2" --allow-secret suit/fixture.md

# ---------- FU7: dangling / excluded-target symlink ----------
D="$T/dangle"; mkdir -p "$D/suit" "$D/secrets"; printf 'MOVE suit\n' > "$D/manifest.md"
echo n > "$D/suit/NOTES.md"; echo tok > "$D/secrets/tok.txt"
ln -s ../secrets/tok.txt "$D/suit/link.txt"; ln -s nowhere.txt "$D/suit/dangling.txt"
expect_rc 0 "FU7 tree with dangling links packs" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/dangle.tgz"
expect_out 'EXCLUDED link-dangling-or-excluded-target suit/link.txt' "FU7 link to excluded target listed as dropped"
refute_member "$T/dangle.tgz" 'suit/link.txt' "FU7 link to excluded target not in bundle"
refute_member "$T/dangle.tgz" 'suit/dangling.txt' "FU7 dangling link not in bundle"
refute_member "$T/dangle.tgz" 'secrets' "FU7 excluded secrets dir not in bundle"
expect_rc 0 "FU7 bundle verifies" bash "$VERIFY" "$T/dangle.tgz"
mkdir -p "$T/esc2/suit"; echo n > "$T/esc2/suit/NOTES.md"; ln -s ../../outside "$T/esc2/suit/esc"; printf 'MOVE suit\n' > "$T/esc2/manifest.md"
expect_rc 0 "FU7 escaping link dropped at pack" bash "$PACK" --root "$T/esc2" --manifest "$T/esc2/manifest.md" --out "$T/esc2.tgz"
refute_member "$T/esc2.tgz" 'suit/esc' "FU7 escaping link not in bundle"

# ---------- FU8: CLI polish ----------
expect_rc 2 "FU8 pack --root without value" bash "$PACK" --root
expect_out 'option --root needs a value' "FU8 pack clear missing-value error"
expect_rc 2 "FU8 verify --sha256 without value" bash "$VERIFY" "$T/clean.tgz" --sha256
expect_out 'option --sha256 needs a value' "FU8 verify clear missing-value error"
expect_rc 2 "FU8 unpack --dest without value" bash "$TELEPORT_TEST_REAL_UNPACK" "$T/clean.tgz" --dest
expect_out 'option --dest needs a value' "FU8 unpack clear missing-value error"
expect_rc 2 "FU8 pack --allow-secret without value" bash "$PACK" --root "$C" --manifest "$C/manifest.md" --out "$T/x.tgz" --allow-secret
D="$T/absdst"; mkdir -p "$D/suit"; echo n > "$D/suit/NOTES.md"
printf 'MOVE suit -> /abs/path\n' > "$D/m-abs.md"; expect_rc 2 "FU8 MOVE a -> /abs/path rejected" bash "$PACK" --root "$D" --manifest "$D/m-abs.md" --out "$T/absdst.tgz"
printf 'MOVE suit -> ../up\n' > "$D/m-dd.md"; expect_rc 2 "FU8 MOVE a -> ../up rejected" bash "$PACK" --root "$D" --manifest "$D/m-dd.md" --out "$T/absdst.tgz"
printf 'MOVE /abs\n' > "$D/m-src.md"; expect_rc 2 "FU8 MOVE /abs source rejected" bash "$PACK" --root "$D" --manifest "$D/m-src.md" --out "$T/absdst.tgz"
# unpack must not hide tar errors: bad gzip fails in verify with a clear message
head -c 50 "$T/clean.tgz" > "$T/trunc.tgz"
rm -rf "$T/u-trunc"; expect_rc 1 "FU8 corrupt bundle refused by unpack" bash "$UNPACK" "$T/trunc.tgz" --dest "$T/u-trunc"
expect_out 'FAIL gzip integrity' "FU8 corrupt bundle reports gzip failure"
# non-empty dest refused
mkdir -p "$T/u-full"; echo x > "$T/u-full/x"; expect_rc 3 "unpack refuses non-empty dest" bash "$UNPACK" "$T/clean.tgz" --dest "$T/u-full"
# wrong sha refused
expect_rc 1 "verify wrong --sha256 fails" bash "$VERIFY" "$T/clean.tgz" --sha256 0000

# ---------- #1391: hand-built bundle shipping its own allow list ----------
D="$T/evil"; mkdir -p "$D/suit"
printf 'CRITIC_GITHUB_APP_PRIVATE_KEY=%s\n' "$B64" > "$D/suit/leak.txt"
printf 'suit/leak.txt\n' > "$D/.teleport-allow-secret"
tar -czf "$T/evil.tgz" -C "$D" .
expect_rc 1 "#1391 hand-built bundle with own allow list fails verify" bash "$VERIFY" "$T/evil.tgz"
expect_out 'SECRET .* suit/leak.txt' "#1391 shipped allow list does not clear the secret"
rm -rf "$T/u-evil"; expect_rc 1 "#1391 hand-built bundle with own allow list refused by unpack" bash "$UNPACK" "$T/evil.tgz" --dest "$T/u-evil"
[ ! -e "$T/u-evil" ] && ok "#1391 refused unpack left no dest" || bad "#1391 refused unpack created dest"
expect_rc 0 "#1391 same bundle passes verify with explicit --allow-secret" bash "$VERIFY" "$T/evil.tgz" --allow-secret suit/leak.txt
rm -rf "$T/u-evil2"; expect_rc 1 "#1391 hand-built bundle without v5 receipt refused even with --allow-secret" bash "$UNPACK" "$T/evil.tgz" --dest "$T/u-evil2" --allow-secret suit/leak.txt
printf 'MOVE suit\nMOVE .teleport-allow-secret\n' > "$D/manifest.md"
rm -rf "$T/u-evil2"
bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/evil-v5.tgz" --allow-secret suit/leak.txt >/dev/null 2>&1 || true
expect_rc 0 "#1391 same bundle unpacks with explicit --allow-secret" bash "$UNPACK" "$T/evil-v5.tgz" --dest "$T/u-evil2" --allow-secret suit/leak.txt

# ---------- #1391: key/secret/token word boundary ----------
D="$T/bound"; mkdir -p "$D/suit"; printf 'MOVE suit\n' > "$D/manifest.md"
printf 'monkey = "%s"\ndonkey: %s\nturkey = "%s"\n' "$B64" "$B64" "$B64" > "$D/suit/words.txt"
expect_rc 0 "#1391 words ending in key (monkey/donkey/turkey) do not trip the scan" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
for nm in API_KEY KEY MONKEY_KEY SERVICE_TOKEN APP_SECRET; do
  printf '%s=%s\n' "$nm" "$B64" > "$D/suit/words.txt"
  expect_rc 5 "#1391 $nm=<40+ chars> still fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
done
printf 'monkey_key=%s\n' "$H" > "$D/suit/words.txt"
expect_rc 5 "#1391 monkey_key=<hex> fails pack (underscore boundary)" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"

# ---------- #1392: camelCase and prefixed names are caught again ----------
for nm in authToken refreshToken accessToken apiKey clientSecret privateKey githubAppPrivateKey x-api-key clientKey signingToken authTOKEN; do
  printf '%s = "%s"
' "$nm" "$B64" > "$D/suit/words.txt"
  expect_rc 5 "#1392 $nm=<40+ chars> fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
done
printf 'config:
  accessToken: "%s"
  "refreshToken": "%s"
  app.apiKey = %s
' "$B64" "$B64" "$B64" > "$D/suit/words.txt"
expect_rc 5 "#1392 YAML/JSON/dotted camelCase names fail pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
for nm in apiKey authToken privateKey; do
  printf '%s=%s
' "$nm" "$H" > "$D/suit/words.txt"
  expect_rc 5 "#1392 $nm=<64 hex> fails pack" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
done
# negatives: plain words and continued names still pack
printf 'monkey = "%s"
donkey: %s
turkey = "%s"
turnkey=%s
token_count = %s
keyboard: %s
tokenizer = "%s"
' "$B64" "$B64" "$B64" "$B64" "$B64" "$B64" "$B64" > "$D/suit/words.txt"
expect_rc 0 "#1392 monkey/donkey/turkey/turnkey/token_count/keyboard/tokenizer do not trip the scan" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
printf 'monkey=%s
' "$H" > "$D/suit/words.txt"
expect_rc 0 "#1392 monkey=<hex> does not trip the scan" bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound.tgz"
# a hand-built bundle carrying a camelCase secret must fail verify too
printf 'authToken=%s
' "$B64" > "$D/suit/words.txt"
bash "$PACK" --root "$D" --manifest "$D/manifest.md" --out "$T/bound2.tgz" --allow-secret suit/words.txt >/dev/null 2>&1
rm -rf "$T/camel"; mkdir -p "$T/camel"; tar -xzf "$T/bound2.tgz" -C "$T/camel"
rm -f "$T/camel/.teleport-allow-secret"
tar -czf "$T/camel.tgz" -C "$T/camel" .
expect_rc 1 "#1392 hand-built bundle with authToken fails verify" bash "$VERIFY" "$T/camel.tgz"
expect_out 'SECRET key-secret-token-b64 suit/words.txt' "#1392 verify names key-secret-token-b64 for authToken"

# ---------- #1391: missing python3 fails pack before writing ----------
PB="$T/nopy"; mkdir -p "$PB"
for tool in bash sh tar gzip gunzip grep find sed awk mktemp wc tr cat cp rm mkdir chmod dirname basename readlink od head ln ls env sort cut stat id date uname touch mv expr; do
  tp="$(command -v "$tool" 2>/dev/null)" && ln -sf "$tp" "$PB/$tool"
done
if PATH="$PB" command -v python3 >/dev/null 2>&1; then bad "#1391 could not simulate missing python3"; else
  rm -f "$T/nopy.tgz"
  expect_rc 7 "#1391 pack without python3 fails closed" env PATH="$PB" bash "$PACK" --root "$C" --manifest "$C/manifest.md" --out "$T/nopy.tgz"
  expect_out 'python3 is required' "#1391 missing python3 reported"
  [ ! -e "$T/nopy.tgz" ] && ok "#1391 missing python3 left no tarball behind" || bad "#1391 missing python3 left a tarball"
  # existing output must not be replaced by a partial file
  cp "$T/clean.tgz" "$T/nopy-existing.tgz"
  env PATH="$PB" bash "$PACK" --root "$C" --manifest "$C/manifest.md" --out "$T/nopy-existing.tgz" >/dev/null 2>&1
  cmp -s "$T/clean.tgz" "$T/nopy-existing.tgz" && ok "#1391 missing python3 left an existing output unchanged" || bad "#1391 existing output changed"
fi

# ---------- onboarding index: every referenced repo path exists ----------
if [ -d "$KIT/../grok-bot" ]; then
  expect_rc 0 "onboarding refs all exist in repo" bash "$HERE/teleport-check-onboarding.sh"
  expect_out 'ONBOARDING REFS: [0-9]* checked, 0 missing' "onboarding ref check reports 0 missing"
  FAKE="$T/fakeroot"; mkdir -p "$FAKE"; cp -R "$KIT/.."/. "$FAKE/" 2>/dev/null || true
  rm -f "$FAKE/house/live/docs/fleet-setup.md"
  expect_rc 1 "onboarding ref check fails on a missing referenced path" bash "$HERE/teleport-check-onboarding.sh" "$FAKE"
  expect_out 'MISSING house/live/docs/fleet-setup.md' "onboarding ref check names the missing path"
else
  echo "SKIP onboarding ref check (not inside a repo checkout)"
fi

echo "----"
echo "SELFTEST: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
