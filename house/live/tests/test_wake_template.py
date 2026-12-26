"""The pack's seat wake routine is the standard wake: turn start, STATION.md then NOTES.md, inbox, NOTES.md update, turn end on every exit."""
import json, os, re, subprocess, sys, tempfile, threading, unittest
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from zoneinfo import ZoneInfo

TEMPLATE = Path(os.environ.get("WAKE_TEMPLATE") or Path(__file__).resolve().parents[3] / "house" / "fleet" / "WAKE-ROUTINE.md")  # 0xRay fleet routine (xray#1055)
TOOL = Path(__file__).resolve().parents[1] / "tools" / "live-inbox"
CT = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$")


def steps(text):
    return [m.group(1) for m in re.finditer(r"^\d+\.\s+(.*)$", text, re.M)]


class WakeTemplate(unittest.TestCase):
    def setUp(self):
        self.text = TEMPLATE.read_text()
        self.steps = steps(self.text)
        self.assertGreaterEqual(len(self.steps), 6, TEMPLATE)


    def test_boot_links_the_packet_rule(self):
        boot = [s for s in self.steps if s.startswith("Boot read")]
        self.assertEqual(len(boot), 1)
        self.assertIn("../../grok-bot/runbooks/OPERATING-REFERENCE.md#packet", boot[0])
        self.assertIn("Do not hand-post a card", boot[0])
        root = Path(__file__).resolve().parents[3]
        watcher = "$XRAY_MAIN/house/live/tools/inbox-watch.sh"
        for rel in ("AGENTS.md", "AGENTS-consumer.md"):
            text = (root / rel).read_text()
            self.assertIn("#packet", text, rel)
            self.assertIn("issue or pull", text, rel)
            self.assertIn("Do not hand-post a card", text, rel)
            self.assertIn(watcher, text, rel)
        lens = (root / ".agents" / "skills" / "boot" / "SKILL.md").read_text()
        self.assertIn(watcher, lens)
        self.assertIn("only TUI monitor", lens)
        station = (root / "grok-bot" / "skills" / "station" / "SKILL.md").read_text()
        self.assertIn("#packet", station)
        self.assertIn("Do not hand-post a card", station)

    def test_station_step_reads_station_then_notes(self):
        hit = [s for s in self.steps if "STATION.md" in s]
        self.assertEqual(len(hit), 1)
        first = hit[0]
        self.assertIn(".xray/state/STATION.md", first)
        self.assertIn(".xray/state/NOTES.md", first)
        self.assertLess(first.index("STATION.md"), first.index("NOTES.md"), "STATION.md is read before NOTES.md")
        self.assertRegex(first, r"(?i)\bread")

    def test_notes_step_updates_notes_with_intent_next_cut_no_secrets(self):
        hit = [s for s in self.steps if re.search(r"(?i)\bupdate\b.*\.xray/state/NOTES\.md", s)]
        self.assertEqual(len(hit), 1)
        last = hit[0]
        for want in ("intent", "next cut", "no secrets"):
            self.assertIn(want, last.lower())

    def test_turn_start_and_turn_end_on_every_exit(self):
        self.assertRegex(self.steps[0], r"live-inbox <seat> --prompt")
        self.assertNotIn("--from blaze", self.steps[0])
        self.assertNotIn("--from blaze", self.text)
        self.assertIn('trap \'"$INBOX" <seat> --peek || true; "$INBOX" <seat> --turn end --tag wake; "$INBOX" <seat> --release\' EXIT', self.text)
        self.assertIn(': "${XRAY_MAIN:?set XRAY_MAIN to the main checkout}"', self.text)
        self.assertIn('INBOX="$XRAY_MAIN/house/live/tools/live-inbox"', self.text)
        bash = re.search(r"```bash\n(.*?)```", self.text, re.S)
        self.assertIsNotNone(bash)
        block = bash.group(1)
        self.assertNotIn("LIVE_INBOX_BIN", block)
        self.assertNotIn("export PATH", block)
        self.assertIn('"$INBOX" --migrate-cursors', block)
        self.assertIn("does not run a copied binary", self.text)
        self.assertLess(self.steps[0].index("--prompt"), self.steps[0].index("--turn start"))
        self.assertRegex(self.steps[0], r"live-inbox <seat> --turn start --tag wake")
        self.assertIn("--room", self.steps[0])
        low = self.steps[0].lower()
        self.assertIn("owner message", low)
        self.assertIn("1:1", low)
        self.assertIn("room", low)
        self.assertRegex(self.steps[-1], r"live-inbox <seat> --turn end --tag wake")
        self.assertEqual(self.steps[-1].count("--turn end"), 1)
        self.assertIn("trap", self.steps[-1].lower())
        end = self.steps[-1].lower()
        self.assertIn("every exit", end)
        for phrase in ("empty inbox", "early return", "error"):
            self.assertIn(phrase, end)
        blob = "\n".join(self.steps)
        self.assertLess(blob.index("--turn start"), blob.index("STATION.md"))
        self.assertLess(blob.index("update"), blob.rindex("--turn end"))
        self.assertNotIn("prompts.jsonl", self.text)

    def test_wake_never_launches_or_resumes(self):
        cloud = self.steps[4]
        self.assertIn("never launches or resumes a cloud agent", cloud)
        self.assertIn("duplicate", cloud)
        self.assertIn("still-waiting", cloud)
        self.assertIn("records the event", cloud)
        self.assertIn("forge for builds", cloud)
        self.assertIn("critic for reviews", cloud)
        self.assertIn("seat message pointing at the card", cloud)
        self.assertIn("chat doorbell", cloud.lower())
        self.assertIn("not a cloud resume", cloud.lower())
        self.assertIn("persistent chat", cloud)
        self.assertIn("launches or resumes a cloud agent", cloud)
        self.assertNotIn("build_bc", self.text)
        self.assertNotIn("resume that same agent", self.text)
        self.assertIn("critic_bc", cloud)
        self.assertIn("one critic agent per pr", cloud.lower())
        self.assertIn("launches a new agent only when", cloud.lower())
        low = self.steps[0].lower()
        self.assertIn("posts no turn end", low)
        self.assertIn("owner token", low)
        self.assertIn("still waiting", low)
        self.assertIn("does not stop a newer line", low)
        self.assertIn("pushes its branch only", cloud.lower())
        self.assertIn("never opens a pull request or an issue", cloud.lower())

    def test_cos_seat_does_not_post_a_handoff(self):
        handoff = self.steps[3]
        self.assertIn(
            "The CoS seat does not post a handoff. The CoS seat only acks a dev line, in the step 0 `--repeat` order, and sends no message about it.",
            handoff,
        )
        self.assertIn("live-inbox <seat> --handoff", handoff)
        self.assertIn("critic_fail", handoff)
        self.assertNotIn("The board does every", handoff)
        self.assertNotIn("merge go", handoff)
        self.assertNotIn("re-check", handoff)


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(n).decode()
        self.server.hits.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": json.loads(raw)})
        reply = getattr(self.server, "reply", {"ok": True})
        out = json.dumps(reply).encode()
        self.send_response(202)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def do_GET(self):
        self.server.gets.append(self.path)
        out = json.dumps({"events": getattr(self.server, "history", [])}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(out)))
        self.end_headers()
        self.wfile.write(out)

    def log_message(self, fmt, *args):
        return


class TurnFlag(unittest.TestCase):
    def setUp(self):
        self.srv = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.srv.hits = []
        self.srv.gets = []
        self.thread = threading.Thread(target=self.srv.serve_forever, daemon=True)
        self.thread.start()
        self.tmp = tempfile.TemporaryDirectory()
        self.keys = Path(self.tmp.name) / "keys"
        self.keys.mkdir()
        self.secret = "bifrost-seat-key-9f3c7a\n"
        (self.keys / "forge.key").write_text(self.secret)
        self.house = Path(self.tmp.name) / "HOUSE.md"
        self.house.write_text("## Owner\nname: Ada\n", encoding="utf-8")
        self.env = {
            "PATH": os.environ["PATH"],
            "LIVE_URL": f"http://127.0.0.1:{self.srv.server_address[1]}",
            "SEAT_KEYS_DIR": str(self.keys),
            "LIVE_CURSORS": str(Path(self.tmp.name) / "cursors"),
            "HOUSE": str(self.house),
        }

    def tearDown(self):
        self.srv.shutdown()
        self.srv.server_close()
        self.tmp.cleanup()

    def run_turn(self, *args):
        return subprocess.run([sys.executable, str(TOOL), "forge", *args], env=self.env, capture_output=True, text=True, timeout=20)

    def assert_chicago(self, stamp):
        self.assertRegex(stamp, CT)
        got = datetime.fromisoformat(stamp)
        as_ct = got.astimezone(ZoneInfo("America/Chicago"))
        self.assertEqual(got.replace(tzinfo=None), as_ct.replace(tzinfo=None))
        self.assertLess(abs((datetime.now(got.tzinfo) - got).total_seconds()), 120)

    def assert_secret_hidden(self, proc):
        leaked = self.secret.strip()
        self.assertNotIn(leaked, proc.stdout)
        self.assertNotIn(leaked, proc.stderr)
        for hit in self.srv.hits:
            self.assertNotIn(leaked, json.dumps(hit["body"]))

    def test_turn_start_posts_body_and_hides_key(self):
        proc = self.run_turn("--turn", "start", "--tag", "wake")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(proc.stdout.strip(), '{"ok": true}')
        self.assertEqual(len(self.srv.hits), 1)
        hit = self.srv.hits[0]
        self.assertEqual(hit["path"], "/activity")
        self.assertEqual(hit["auth"], "Bearer " + self.secret.strip())
        self.assertEqual(list(hit["body"]), ["kind", "action", "t_ct", "tag"])
        self.assertEqual(hit["body"]["kind"], "turn")
        self.assertEqual(hit["body"]["action"], "start")
        self.assertEqual(hit["body"]["tag"], "wake")
        self.assert_chicago(hit["body"]["t_ct"])
        self.assert_secret_hidden(proc)

    def test_turn_end_omits_tag_when_unset(self):
        proc = self.run_turn("--turn", "end")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        hit = self.srv.hits[0]
        self.assertEqual(list(hit["body"]), ["kind", "action", "t_ct"])
        self.assertEqual(hit["body"]["action"], "end")
        self.assertEqual(hit["auth"], "Bearer " + self.secret.strip())
        self.assert_chicago(hit["body"]["t_ct"])
        self.assert_secret_hidden(proc)

    def test_prompt_posts_activity_and_writes_no_file(self):
        run = Path(self.tmp.name) / "run"
        home = Path(self.tmp.name) / "home"
        self.env["MESH_RUN"] = str(run)
        self.env["LIVE_HOME"] = str(home)
        proc = self.run_turn("--prompt", "--room", "ops")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(self.srv.hits), 1)
        hit = self.srv.hits[0]
        self.assertEqual(hit["path"], "/activity")
        self.assertEqual(hit["auth"], "Bearer " + self.secret.strip())
        self.assertEqual(list(hit["body"]), ["t_ct", "seat", "kind", "action", "from", "to", "room"])
        self.assertEqual(hit["body"]["kind"], "prompt")
        self.assertEqual(hit["body"]["action"], "sent")
        self.assertEqual(hit["body"]["from"], "Ada")
        self.assertEqual(hit["body"]["to"], "forge")
        self.assertEqual(hit["body"]["seat"], "forge")
        self.assertNotIn("note", hit["body"])
        self.assertEqual(hit["body"]["room"], "ops")
        self.assert_chicago(hit["body"]["t_ct"])
        self.assert_secret_hidden(proc)
        self.assertFalse((run / "fleet" / "prompts.jsonl").exists())
        self.assertFalse((home / "run" / "fleet" / "prompts.jsonl").exists())

    def test_prompt_note_is_one_line(self):
        proc = self.run_turn("--prompt", "--note", "check the message on the board")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        hit = self.srv.hits[0]
        self.assertEqual(hit["body"]["note"], "check the message on the board")
        self.assertEqual(hit["body"]["from"], "Ada")
        self.assertEqual(hit["body"]["to"], "forge")
        self.assert_secret_hidden(proc)
        arrow = self.run_turn("--prompt", "--note", "ship it -> main")
        self.assertEqual(arrow.returncode, 0, arrow.stderr)
        self.assertEqual(self.srv.hits[-1]["body"]["note"], "ship it -> main")
        before = len(self.srv.hits)
        lesser = self.run_turn("--prompt", "--note", "ship it < main")
        self.assertNotEqual(lesser.returncode, 0)
        self.assertIn("short plain line", lesser.stderr)
        self.assertIn("rejected: <", lesser.stderr)
        self.assertEqual(len(self.srv.hits), before)
        bad = self.run_turn("--prompt", "--note", "x" * 241)
        self.assertNotEqual(bad.returncode, 0)
        self.assertIn("short plain line", bad.stderr)
        self.assertEqual(len(self.srv.hits), before)
        broken = self.run_turn("--prompt", "--note", "line\nwith a break")
        self.assertNotEqual(broken.returncode, 0)
        self.assertEqual(len(self.srv.hits), before)
        self.assertNotIn("blaze", (broken.stdout + broken.stderr).lower())

    def test_prompt_at_stamps_the_real_time_in_chicago(self):
        proc = self.run_turn("--prompt", "--room", "eng", "--at", "2026-11-09T15:24:07Z")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(self.srv.gets, ["/history?date=2026-11-09"])
        self.assertEqual(self.srv.hits[0]["body"]["t_ct"], "2026-11-09T09:24:07-06:00")
        self.assertEqual(self.srv.hits[0]["body"]["room"], "eng")
        self.assert_secret_hidden(proc)

    def test_prompt_at_refuses_a_bad_or_future_time(self):
        for bad in ("yesterday", "2026-11-09T09:24:00", "2999-01-01T00:00:00-06:00"):
            proc = self.run_turn("--prompt", "--at", bad)
            self.assertEqual(proc.returncode, 2, bad)
            self.assertIn("--at", proc.stderr)
        self.assertEqual(self.srv.hits, [])

    def test_prompt_at_skips_a_line_already_on_the_board(self):
        self.srv.history = [{"id": "act:x.1", "kind": "seat_prompt", "from": "Ada", "to": "forge",
                             "t_ct": "2026-11-09T09:24:01-06:00"}]
        dup = self.run_turn("--prompt", "--at", "2026-11-09T09:24:00-06:00")
        self.assertEqual(dup.returncode, 0, dup.stderr)
        self.assertEqual(json.loads(dup.stdout), {"ok": True, "skipped": "dup", "id": "act:x.1"})
        self.assertEqual(self.srv.hits, [])
        far = self.run_turn("--prompt", "--at", "2026-11-09T09:24:15-06:00")  # a second real message 14s later still posts
        self.assertEqual(far.returncode, 0, far.stderr)
        self.assertEqual(len(self.srv.hits), 1)

    def test_prompt_to_names_the_receiver(self):
        proc = self.run_turn("--prompt", "--to", "critic", "--note", "field report")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        hit = self.srv.hits[0]
        self.assertEqual(hit["body"]["seat"], "forge")
        self.assertEqual(hit["body"]["to"], "critic")
        self.assertEqual(hit["body"]["from"], "Ada")
        self.assertEqual(hit["body"]["note"], "field report")
        bare = self.run_turn("--to", "critic")
        self.assertNotEqual(bare.returncode, 0)
        bad = self.run_turn("--prompt", "--to", "Critic")
        self.assertNotEqual(bad.returncode, 0)
        self.assertEqual(len(self.srv.hits), 1)

    def test_prompt_at_dedupes_on_the_receiver(self):
        self.srv.history = [{"id": "act:own.1", "kind": "prompt", "from": "Ada", "to": "forge",
                             "t_ct": "2026-11-09T09:24:01-06:00"}]
        other = self.run_turn("--prompt", "--to", "critic", "--at", "2026-11-09T09:24:00-06:00")
        self.assertEqual(other.returncode, 0, other.stderr)
        self.assertEqual(len(self.srv.hits), 1)
        self.assertEqual(self.srv.hits[0]["body"]["to"], "critic")
        self.srv.hits.clear()
        self.srv.history.append({"id": "act:x.2", "kind": "prompt", "from": "Ada", "to": "critic",
                                 "t_ct": "2026-11-09T09:24:01-06:00"})
        dup = self.run_turn("--prompt", "--to", "critic", "--at", "2026-11-09T09:24:00-06:00")
        self.assertEqual(dup.returncode, 0, dup.stderr)
        self.assertEqual(json.loads(dup.stdout), {"ok": True, "skipped": "dup", "id": "act:x.2"})
        self.assertEqual(self.srv.hits, [])

    def test_prompt_from_override(self):
        proc = self.run_turn("--prompt", "--from", "mill")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        hit = self.srv.hits[0]
        self.assertEqual(hit["body"]["from"], "mill")
        self.assertNotIn("room", hit["body"])
        self.assert_secret_hidden(proc)

    def test_prompt_prints_ok_and_id_only(self):
        self.srv.reply = {"ok": True, "id": "ada.9", "key": self.secret.strip(), "token": "planted-token"}
        self.env["PLANTED_KEY"] = "planted-token"
        proc = self.run_turn("--prompt")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        body = json.loads(proc.stdout)
        self.assertEqual(set(body), {"ok", "id"})
        self.assertEqual(body, {"ok": True, "id": "ada.9"})
        self.assertNotIn("planted-token", proc.stdout + proc.stderr)
        self.assert_secret_hidden(proc)
        self.assertEqual(self.srv.hits[0]["body"]["from"], "Ada")

    def test_missing_name_exits_2_and_posts_nothing(self):
        missing = Path(self.tmp.name) / "missing.md"
        self.env["HOUSE"] = str(missing)
        proc = self.run_turn("--prompt")
        self.assertEqual(proc.returncode, 2, proc.stderr)
        self.assertIn(f"missing name: in {missing}", proc.stderr)
        self.assertEqual(self.srv.hits, [])
        blob = (proc.stdout + proc.stderr).lower()
        self.assertNotIn("blaze", blob)

    def test_missing_name_line_warns_and_uses_owner(self):
        self.house.write_text("## Owner\nThe owner decides.\n", encoding="utf-8")
        proc = self.run_turn("--prompt")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertIn("using from=owner", proc.stderr)
        self.assertEqual(self.srv.hits[0]["body"]["from"], "owner")
        self.assertEqual(len(self.srv.hits), 1)

    def test_prompt_reads_repo_house(self):
        repo_house = Path(__file__).resolve().parents[3] / "house" / "HOUSE.md"
        text = repo_house.read_text(encoding="utf-8")
        self.assertRegex(text, r"(?m)^name:\s*owner\s*$")
        self.env["HOUSE"] = str(repo_house)
        proc = self.run_turn("--prompt")
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertNotIn("no name:", proc.stderr)
        self.assertEqual(self.srv.hits[0]["body"]["from"], "owner")


if __name__ == "__main__":
    unittest.main()



class AtDedupeLockstep(unittest.TestCase):
    def test_step0_window_matches_tool_constant(self):
        m = re.search(r"^AT_DEDUPE_SECONDS = (\d+)", TOOL.read_text(), re.M)
        self.assertIsNotNone(m, "live-inbox has no AT_DEDUPE_SECONDS")
        step0 = [s for s in steps(TEMPLATE.read_text()) if "--at" in s]
        self.assertTrue(step0)
        self.assertIn(f"within {m.group(1)}s", step0[0])

    def test_step7_guards_missing_reflection_package(self):
        text = TEMPLATE.read_text()
        self.assertIn('if [ -f "$R" ]', text)
        self.assertIn("exit gate FAIL", text)


class NoCloneOnWake(unittest.TestCase):
    def test_wake_fast_forwards_and_never_clones(self):
        text = TEMPLATE.read_text()
        block = text.split("```bash", 1)[1].split("```", 1)[0]
        self.assertIn('fetch -q origin main', block)
        self.assertIn('merge -q --ff-only origin/main', block)
        self.assertNotIn("git clone", text)
        self.assertNotIn("worktree add", text)
        self.assertIn("never clones the repo", text)


    def test_wake_stops_when_checkout_is_not_main(self):
        text = TEMPLATE.read_text()
        block = text.split("```bash", 1)[1].split("```", 1)[0]
        self.assertNotIn("using it as is", text)
        self.assertIn('rev-parse HEAD)" = "$(git -C "$XRAY_MAIN" rev-parse origin/main)"', block)
        self.assertIn("not at origin/main (xray#959); stop", block)
        self.assertIn("exit 3", block)
        self.assertEqual(block.count("XRAY_MAIN:?"), 1)
        guard = block.split("INBOX=", 1)[0]
        with tempfile.TemporaryDirectory() as d:
            subprocess.run(["git", "init", "-q", d], check=True)
            r = subprocess.run(["bash", "-c", guard], env={**os.environ, "XRAY_MAIN": d}, capture_output=True, text=True)
            self.assertEqual(r.returncode, 3, r.stderr)
            self.assertIn("not at origin/main (xray#959); stop", r.stderr)
