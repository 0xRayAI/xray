#!/usr/bin/env bash
# Poll live-inbox <seat> (default arch1) every 60s.
# The session hook orders one CLI monitor. Do not launchd a copy. A detached copy is not heard.
# FAIL once per distinct error. The line names LIVE_URL and the error, then backs off.
# A JSON line whose GitHub item is closed or merged is acked and logged as auto-ack.
# A held line (hold label, or a card whose state is held) prints once as "held: N" and is not popped.
# The poll is live-inbox <seat> --watch: the queue head, then every other open line.
# The oldest open line in this poll is the head. It is printed on every poll until the seat acks it.
# A seen id that is not the head stays quiet. The watcher does not ack an open id. The seat acks after the work.
# A new event is a new line. A raw line with no id still reprints. A failed ack of a closed item leaves that line open.
# After every poll that prints work, live-inbox <seat> --turn start --tag wake.
# The start is after the todo write. An ack is the seat's, after the work.
# An empty poll does not end the turn. The seat posts the turn end when the chat finishes.
# A start is a drain (arch1 inbox cleanup on restart): the first poll prints every open line, not only the head, and
# rebuilds the seat todo and seen files from the open set, so an acked or closed id does not linger from the last run.
# Never prints the key. Never bulk-acks. A gh miss still delivers the line onto the todo and does not ack it.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
seat="${1:-arch1}"
if ! [[ "$seat" =~ ^[a-z0-9-]{2,16}$ ]]; then
  echo "usage: inbox-watch.sh [seat]" >&2
  exit 2
fi
# One copy. A live pid in this file is the copy this chat can hear. A second start exits.
pid_file="${INBOX_WATCH_PID:-$HOME/.burst/inbox-watch.pid}"
if [[ -f "$pid_file" ]]; then
  existing="$(awk 'NR==1{print; exit}' "$pid_file" | tr -cd '0-9')"
  if [[ -n "$existing" && "$existing" != "$$" ]] && ps -p "$existing" >/dev/null 2>&1; then
    exit 0
  fi
fi
interval="${INBOX_WATCH_INTERVAL:-60}"
: "${LIVE_URL:=https://bifrost.0xray.dev}"
: "${SEAT_KEYS_DIR:=$HOME/.burst/seat-keys}"
# The cursor folder rule is grok-bot/runbooks/OPERATING-REFERENCE.md#cursor-folder. This overwrites a pre-set folder.
export LIVE_URL SEAT_KEYS_DIR
export LIVE_CURSORS="$HOME/.burst/cursors"
if [[ -n "${LIVE_INBOX:-}" ]]; then
  bin="$LIVE_INBOX"
else
  here="$(cd "$(dirname "$0")" && pwd)"
  case "$here" in
    */.burst/bin)
      bin="${XRAY_MAIN:?set XRAY_MAIN to the main checkout}/house/live/tools/live-inbox"
      ;;
    *)
      if [[ -x "$here/live-inbox" ]]; then
        bin="$here/live-inbox"
      else
        bin="${XRAY_MAIN:?set XRAY_MAIN to the main checkout}/house/live/tools/live-inbox"
      fi
      ;;
  esac
fi
class_py="$(mktemp)"
cat > "$class_py" << 'PY'
import json, os, re, subprocess, sys, urllib.parse, urllib.request
from pathlib import Path

seat = sys.argv[1]
lines_path = Path(sys.argv[2])
out_dir = Path(sys.argv[3])
REPO_RE = re.compile(r"^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$")
ID_RE = re.compile(r"^[^\s\x1f]{1,300}$")


def hold_names():
    raw = os.environ.get("GITHUB_HOLD_LABEL")
    if raw is None:
        names = ["on-hold"]
    else:
        names = [part.strip() for part in raw.split(",") if part.strip()]
    return {name.casefold() for name in names}


def parse_line(raw):
    try:
        obj = json.loads(raw)
    except json.JSONDecodeError:
        return None
    return obj if isinstance(obj, dict) else None


def split_gh(text):
    parts = text.split("\t")
    state = (parts[0] if parts else "").strip().casefold()
    merged = (parts[1] if len(parts) > 1 else "").strip().casefold()
    labels = []
    if len(parts) > 2:
        labels = [part.strip() for part in parts[2].split(",") if part.strip()]
    if not state and not merged and not labels:
        return None
    return state, merged, labels


def run_hook(cmd, repo, number):
    try:
        proc = subprocess.run([cmd, repo, str(number)], capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout


def gh_lookup(hook, repo, number):
    if hook:
        text = run_hook(hook, repo, number)
        if text is None:
            return None
        return split_gh(text)
    try:
        proc = subprocess.run(
            ["gh", "api", "repos/%s/issues/%s" % (repo, number),
             "--jq", '[.state, (if (.pull_request.merged // false) then "merged" else "" end), ((.labels // []) | map(.name) | join(","))] | @tsv'],
            capture_output=True, text=True, timeout=20)
    except (OSError, subprocess.TimeoutExpired):
        return None
    if proc.returncode != 0:
        return None
    return split_gh(proc.stdout)


def load_cards():
    keys = os.environ.get("SEAT_KEYS_DIR", "").strip()
    base = os.environ.get("LIVE_URL", "").strip().rstrip("/")
    if not keys or not base:
        return {}
    path = Path(keys).expanduser() / ("%s.key" % seat)
    try:
        token = path.read_text().strip()
    except OSError:
        return {}
    if not token:
        return {}
    req = urllib.request.Request(
        base + "/cards?seat=" + urllib.parse.quote(seat),
        headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            data = json.loads(resp.read().decode())
    except Exception:
        return {}
    found = {}
    cards = data.get("cards") if isinstance(data, dict) else None
    if not isinstance(cards, list):
        return {}
    for card in cards:
        if not isinstance(card, dict):
            continue
        repo = str(card.get("repo") or "").strip()
        number = card.get("number")
        if not repo or not isinstance(number, int):
            continue
        found[(repo.casefold(), number)] = str(card.get("state") or "").strip().casefold()
    return found


def card_state(hook, index, repo, number):
    if hook:
        text = run_hook(hook, repo, number)
        if text is None:
            return ""
        return text.strip().casefold()
    if index is None:
        return ""
    return index.get((repo.casefold(), number), "")


def main():
    hook_gh = os.environ.get("INBOX_WATCH_GH", "").strip()
    hook_card = os.environ.get("INBOX_WATCH_CARD", "").strip()
    wanted = hold_names()
    index = None
    cache = {}
    open_out = []
    held = []
    closed = []
    for raw in lines_path.read_text().splitlines():
        if not raw:
            continue
        obj = parse_line(raw)
        if obj is None:
            open_out.append(raw)
            continue
        repo = str(obj.get("repo") or "").strip()
        number = obj.get("number")
        if isinstance(number, str) and number.isdigit():
            number = int(number)
        ident = obj.get("id")
        ident_ok = isinstance(ident, str) and bool(ID_RE.match(ident))
        if not REPO_RE.match(repo) or not isinstance(number, int) or number < 1 or number > 9999999:
            open_out.append(raw)
            continue
        key = (repo.casefold(), number)
        if key not in cache:
            cache[key] = gh_lookup(hook_gh, repo, number)
        looked = cache[key]
        if looked is None:
            open_out.append(raw)
            continue
        state, merged, labels = looked
        if state in ("closed", "merged") or merged == "merged":
            if ident_ok:
                closed.append(ident + "\x1f" + raw)
            else:
                open_out.append(raw)
            continue
        held_label = any(label.casefold() in wanted for label in labels)
        if not held_label:
            if hook_card:
                state_card = card_state(hook_card, None, repo, number)
            else:
                if index is None:
                    index = load_cards()
                state_card = card_state("", index, repo, number)
        else:
            state_card = ""
        if held_label or state_card == "held":
            if ident_ok:
                held.append(ident)
            else:
                open_out.append(raw)
            continue
        open_out.append(raw)
    (out_dir / "open").write_text("".join(line + "\n" for line in open_out))
    (out_dir / "held").write_text("".join(line + "\n" for line in held))
    (out_dir / "closed").write_text("".join(line + "\n" for line in closed))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit(1)
PY
trap 'rm -f "$class_py"' EXIT
last_err=""
last_held=""
n=0
reprint=1
drain=1
drain_open=0
say_rule=0
boot_stamp=1
max="${INBOX_WATCH_MAX:-0}"
started="$(date +%Y-%m-%dT%H:%M:%S%z)"
fail_sleep="$interval"
export LIVE_INBOX_TIMEOUT="${LIVE_INBOX_TIMEOUT:-60}"
state_file="${INBOX_WATCH_STATE:-$HOME/.burst/inbox-watch.state}"
pid_file="${INBOX_WATCH_PID:-$HOME/.burst/inbox-watch.pid}"
wake_dir="${INBOX_WAKE_DIR:-$HOME/.burst/inbox-wake}"
mkdir -p "$(dirname "$state_file")" "$(dirname "$pid_file")"
prev_ok=""
wake_seen=""
if [[ -f "$state_file" ]]; then
  prev_ok="$(awk -F= '$1=="last_ok"{print substr($0, index($0, "=")+1); exit}' "$state_file")"
  wake_seen="$(awk -F= '$1=="wake"{print substr($0, index($0, "=")+1); exit}' "$state_file")"
fi
stamp_watch_state() {
  local ok="$1"
  mkdir -p "$(dirname "$state_file")" "$(dirname "$pid_file")"
  printf 'pid=%s\nstarted=%s\nlast_ok=%s\nlive_url=%s\nscript=house/live/tools/inbox-watch.sh\nwake=%s\n' "$$" "$started" "$ok" "$LIVE_URL" "$wake_seen" > "$state_file"
  if [[ "${INBOX_WATCH_SESSION:-}" =~ ^[A-Za-z0-9._:-]{1,80}$ ]]; then
    printf 'session=%s\n' "$INBOX_WATCH_SESSION" >> "$state_file"
  fi
  printf '%s\n' "$$" > "$pid_file"
}
stamp_watch_state "$prev_ok"
while true; do
  wake_file="$wake_dir/$seat"
  wake_now=""
  if [[ -f "$wake_file" ]]; then
    wake_now="$(awk 'NR==1{print; exit}' "$wake_file" | tr -cd 'A-Za-z0-9._:-')"
  fi
  if [[ -n "$wake_now" && "$wake_now" != "$wake_seen" ]]; then
    reprint=1
  fi
  errf="$(mktemp)"
  out="$("$bin" "$seat" --watch 2>"$errf")"
  code=$?
  err="$(cat "$errf")"
  rm -f "$errf"
  if [[ "$code" -ne 0 ]]; then
    errf="$(mktemp)"
    out2="$("$bin" "$seat" --watch 2>"$errf")"
    code2=$?
    err2="$(cat "$errf")"
    rm -f "$errf"
    if [[ "$code2" -eq 0 ]]; then
      out="$out2"
      code=0
      err=""
    else
      err="$err2"
    fi
  fi
  if [[ "$code" -ne 0 ]]; then
    if [[ "$err" != "$last_err" ]]; then
      printf 'FAIL\nLIVE_URL=%s\n%s\n' "$LIVE_URL" "$err"
      last_err="$err"
      fail_sleep="$interval"
    fi
    sleep_for="$fail_sleep"
    if [[ "$interval" -ne 0 ]]; then
      fail_sleep=$((fail_sleep * 2))
      if [[ "$fail_sleep" -gt 180 ]]; then
        fail_sleep=180
      fi
    fi
  else
    last_err=""
    fail_sleep="$interval"
    state_file="${INBOX_WATCH_STATE:-$HOME/.burst/inbox-watch.state}"
    pid_file="${INBOX_WATCH_PID:-$HOME/.burst/inbox-watch.pid}"
    if [[ -n "$wake_now" ]]; then
      wake_seen="$wake_now"
    fi
    stamp_watch_state "$(date +%Y-%m-%dT%H:%M:%S%z)"
    if [[ "$drain" -eq 1 ]]; then
      # A start is a drain: forget the last run's seen ids and todo, so every open line below prints and lands on the todo,
      # and a line acked or closed since then does not linger.
      drain=0
      todo_dir="${INBOX_TODO_DIR:-$HOME/.burst/inbox-todo}"
      mkdir -p "$todo_dir"
      : > "$todo_dir/${seat}.seen"
      printf '# inbox todo %s\n\n' "$seat" > "$todo_dir/${seat}.md"
      drain_open=1
    fi
    showed=0
    if [[ -n "$out" ]]; then
      dir="$(mktemp -d)" || exit 1
      printf '%s\n' "$out" > "$dir/lines"
      if python3 "$class_py" "$seat" "$dir/lines" "$dir"; then
        if [[ -s "$dir/closed" ]]; then
          while IFS= read -r rec || [[ -n "$rec" ]]; do
            [[ -z "$rec" ]] && continue
            id="${rec%%$'\x1f'*}"
            raw="${rec#*$'\x1f'}"
            if [[ "$id" == "$rec" || -z "$id" ]]; then
              printf '%s\n' "$rec" >> "$dir/open"
              continue
            fi
            if "$bin" "$seat" --ack "$id" >/dev/null 2>&1; then
              printf 'auto-ack %s\n' "$id"
            else
              printf '%s\n' "$raw" >> "$dir/retry"
            fi
          done < "$dir/closed"
          "$bin" "$seat" --ack merged >/dev/null 2>&1 || true
        fi
        if [[ -s "$dir/open" || -s "$dir/retry" ]]; then
          todo_dir="${INBOX_TODO_DIR:-$HOME/.burst/inbox-todo}"
          mkdir -p "$todo_dir"
          seen="$todo_dir/${seat}.seen"
          todo="$todo_dir/${seat}.md"
          touch "$seen"
          if [[ ! -s "$todo" ]]; then
            printf '# inbox todo %s\n\n' "$seat" > "$todo"
          fi
          : > "$dir/fresh"
          if [[ -s "$dir/open" ]]; then
            python3 - "$dir/open" "$seen" "$todo" "$dir/fresh" "${reprint:-1}" << 'PY'
import json, re, sys
from pathlib import Path
ID_RE = re.compile(r"^[^\s\x1f]{1,300}$")
skip = {"all", "stale"}
open_path, seen_path, todo_path, fresh_path = map(Path, sys.argv[1:5])
reprint = len(sys.argv) > 5 and sys.argv[5] == "1"
seen = {line.strip() for line in seen_path.read_text(encoding="utf-8").splitlines() if line.strip()}
fresh = []
new_seen = []
new_todo = []
head_open = True
for raw in open_path.read_text(encoding="utf-8").splitlines():
    if not raw.strip():
        continue
    try:
        obj = json.loads(raw)
    except json.JSONDecodeError:
        fresh.append(raw)
        continue
    if not isinstance(obj, dict):
        fresh.append(raw)
        continue
    ident = obj.get("id")
    if not isinstance(ident, str) or not ID_RE.match(ident):
        fresh.append(raw)
        continue
    if ident in seen and not head_open:
        continue
    head_open = False
    fresh.append(raw)
    if ident in seen:
        continue
    new_seen.append(ident)
    if ident in skip or ident[:1] == "-":
        continue
    repo = str(obj.get("repo") or "")
    number = obj.get("number") if obj.get("number") is not None else ""
    kind = str(obj.get("type") or "line").replace("\n", " ")
    title = str(obj.get("title") or "").replace("\n", " ")[:80]
    new_todo.append("- [ ] id=%s repo=%s number=%s type=%s title=%s" % (ident, repo, number, kind, title))
if new_seen:
    with seen_path.open("a", encoding="utf-8") as handle:
        for ident in new_seen:
            handle.write(ident + "\n")
if new_todo:
    with todo_path.open("a", encoding="utf-8") as handle:
        for row in new_todo:
            handle.write(row + "\n")
fresh_path.write_text("".join(line + "\n" for line in fresh), encoding="utf-8")
PY
          fi
          if [[ -s "$dir/retry" ]]; then
            cat "$dir/retry" >> "$dir/fresh"
          fi
          if [[ -s "$dir/fresh" ]]; then
            say_rule="$reprint"
            reprint=0
            if [[ "$boot_stamp" -eq 1 ]]; then
              INBOX_WAKE_DIR="$wake_dir" "$here/inbox-wake-stamp.sh" "$seat" >/dev/null 2>&1 || true
              boot_stamp=0
            fi
            open_n="$(awk 'NF{n++} END{print n+0}' "$dir/fresh")"
            printf 'ACTION_REQUIRED\nunfinished:%s\n' "$open_n"
            if [[ "${drain_open:-0}" -eq 1 ]]; then
              printf 'start: %s open line(s) from before this start. Read each, do its work, then ack that id.\n' "$open_n"
            fi
            if [[ "${drain_open:-0}" -eq 1 || "$say_rule" -eq 1 ]]; then
              printf 'ack: only after the work, one id at a time: live-inbox %s --ack <id>. Do not ack a line you have not worked.\n' "$seat"
            fi
            drain_open=0
            python3 - "$dir/fresh" << 'PY'
import json, sys
from collections import Counter
from pathlib import Path
rows = []
for raw in Path(sys.argv[1]).read_text(encoding="utf-8").splitlines():
    if not raw.strip():
        continue
    try:
        obj = json.loads(raw)
    except json.JSONDecodeError:
        obj = {"type": "raw", "title": raw[:120], "t_ct": "", "id": "", "repo": "", "number": ""}
    if isinstance(obj, dict):
        rows.append(obj)
counts = Counter(str(row.get("type") or "line") for row in rows)
census = " ".join("%s=%s" % (key, counts[key]) for key in sorted(counts))
print("open %s: %s" % (len(rows), census))
for row in sorted(rows, key=lambda item: str(item.get("t_ct") or ""), reverse=True):
    title = str(row.get("title") or "").replace("\n", " ")[:80]
    print("%s %s#%s %s %s" % (row.get("type") or "line", row.get("repo") or "", row.get("number") if row.get("number") is not None else "", row.get("id") or "", title))
PY
            showed=1
          fi
        fi
        held_key=""
        held_n=0
        if [[ -s "$dir/held" ]]; then
          held_key="$(sort -u "$dir/held" | awk 'NF{printf "%s%s", sep, $0; sep=","}')"
          held_n="$(sort -u "$dir/held" | awk 'NF{n++} END{print n+0}')"
        fi
        if [[ -n "$held_key" && "$held_key" != "$last_held" ]]; then
          printf 'held: %s\n' "$held_n"
          last_held="$held_key"
          showed=1
        elif [[ -z "$held_key" ]]; then
          last_held=""
        fi
      else
        open_n="$(printf '%s\n' "$out" | awk 'NF{n++} END{print n+0}')"
        printf 'ACTION_REQUIRED\nunfinished:%s\n%s\n' "$open_n" "$out"
        showed=1
      fi
      rm -rf "$dir"
      if [[ "$showed" -eq 1 ]]; then
        "$bin" "$seat" --turn start --tag wake >/dev/null 2>&1 || true
      fi
    else
      last_held=""
    fi
  fi
  if [[ "$code" -eq 0 ]]; then
    sleep_for="$interval"
    drain_open=0
  fi
  n=$((n + 1))
  if [[ "${INBOX_WATCH_ONCE:-}" == "1" ]]; then
    break
  fi
  if [[ "$max" != "0" && "$n" -ge "$max" ]]; then
    break
  fi
  sleep "$sleep_for"
done
