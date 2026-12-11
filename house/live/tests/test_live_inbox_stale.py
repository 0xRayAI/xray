"""live-inbox --ack stale is a dry run. --apply sends it. --upto posts the existing receipt."""
import json, os, subprocess, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "live-inbox"


class Inbox(BaseHTTPRequestHandler):
    calls = []

    def log_message(self, fmt, *args):
        return

    def _read(self):
        n = int(self.headers.get("Content-Length") or 0)
        return json.loads(self.rfile.read(n).decode()) if n else None

    def _ok(self, body):
        raw = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    default_rows = [
        {"id": "org/repo#1:merged", "t_ct": "2026-10-01T00:00:00Z", "title": "merged"},
        {"id": "org/repo#2:closed", "t_ct": "2026-10-02T00:00:00Z", "title": "gone"},
    ]
    rows = default_rows

    get_status = 200
    get_body = None

    def do_GET(self):
        if Inbox.get_status != 200 or Inbox.get_body is not None:
            Inbox.calls.append({"method": "GET", "path": self.path, "auth": self.headers.get("Authorization")})
            if Inbox.get_status != 200:
                raw = b'{"error":"down"}'
                self.send_response(Inbox.get_status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
            else:
                self._ok(Inbox.get_body)
            return
        Inbox.calls.append({"method": "GET", "path": self.path, "auth": self.headers.get("Authorization")})
        self._ok({"seat": "arch1", "lines": Inbox.rows})

    fail_ids = set()

    def do_POST(self):
        body = self._read()
        Inbox.calls.append({"method": "POST", "path": self.path, "auth": self.headers.get("Authorization"), "body": body})
        if isinstance(body, dict) and body.get("id") in Inbox.fail_ids:
            raw = b'{"error":"nope"}'
            self.send_response(500)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
            return
        self._ok({"ok": True, "acked": 1, "open": 1})


class StaleAck(unittest.TestCase):
    def setUp(self):
        Inbox.calls = []
        Inbox.rows = list(Inbox.default_rows)
        Inbox.fail_ids = set()
        Inbox.get_status = 200
        Inbox.get_body = None
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Inbox)
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()
        self.keys = Path(self.id().replace(".", "_") + "-keys")
        self.keys.mkdir(exist_ok=True)
        (self.keys / "arch1.key").write_text("seat-key-arch1\n")
        self.env = {**os.environ, "LIVE_URL": f"http://127.0.0.1:{self.httpd.server_address[1]}",
                    "SEAT_KEYS_DIR": str(self.keys), "LIVE_CURSORS": str(self.keys / "cursors")}

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        for p in self.keys.glob("*"):
            p.unlink()
        self.keys.rmdir()

    def run_tool(self, *args):
        return subprocess.run([str(TOOL), "arch1", *args], env=self.env, capture_output=True, text=True)

    def test_stale_is_a_dry_run_until_apply(self):
        dry = self.run_tool("--ack", "stale")
        self.assertEqual(dry.returncode, 0, dry.stderr)
        self.assertIn("org/repo#1:merged", dry.stdout)
        self.assertIn("org/repo#2:closed", dry.stdout)
        self.assertIn("dry run: 2 stale line(s)", dry.stderr)
        self.assertNotIn("seat-key-arch1", dry.stdout + dry.stderr)
        self.assertEqual([c["method"] for c in Inbox.calls], ["GET"])
        self.assertIn("stale=1", Inbox.calls[0]["path"])
        applied = self.run_tool("--ack", "stale", "--apply")
        self.assertEqual(applied.returncode, 0, applied.stderr)
        self.assertEqual(json.loads(applied.stdout)["acked"], 2)
        posts = [c for c in Inbox.calls if c["method"] == "POST"]
        self.assertEqual([c["body"] for c in posts], [
            {"id": "org/repo#1:merged"},
            {"id": "org/repo#2:closed"},
        ])
        self.assertNotIn("seat-key-arch1", applied.stdout + applied.stderr)
        self.assertNotIn("stale", json.dumps(posts))

    def test_upto_posts_the_receipt(self):
        r = self.run_tool("--upto", "org/repo#2:closed")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(Inbox.calls[-1]["method"], "POST")
        self.assertEqual(Inbox.calls[-1]["body"], {"upto": "org/repo#2:closed"})

    def test_a_failed_apply_still_prints_the_ids_it_acked(self):
        Inbox.fail_ids = {"org/repo#2:closed"}
        applied = self.run_tool("--ack", "stale", "--apply")
        self.assertNotEqual(applied.returncode, 0)
        receipt = json.loads(applied.stdout)
        self.assertEqual(receipt["ids"], ["org/repo#1:merged"])
        self.assertIn("HTTP 500", receipt["error"])
        self.assertNotIn("seat-key-arch1", applied.stdout + applied.stderr)

    def test_apply_without_stale_is_refused(self):
        refused = self.run_tool("--ack", "all", "--apply")
        self.assertNotEqual(refused.returncode, 0)
        self.assertEqual(Inbox.calls, [])
        bare = self.run_tool("--apply")
        self.assertNotEqual(bare.returncode, 0)
        self.assertEqual(Inbox.calls, [])

    def test_ack_all_is_refused_while_a_work_line_is_open(self):
        refused = self.run_tool("--ack", "all")
        self.assertEqual(refused.returncode, 2)
        self.assertIn("would close 2 open work line(s)", refused.stderr)
        self.assertIn("org/repo#1:merged", refused.stderr)
        self.assertEqual([c["method"] for c in Inbox.calls], ["GET"])
        popped = self.run_tool("--pop", "all")
        self.assertEqual(popped.returncode, 2)
        self.assertEqual([c["method"] for c in Inbox.calls], ["GET", "GET"])

    def test_ack_all_with_handled_acks_everything(self):
        done = self.run_tool("--ack", "all", "--handled")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(Inbox.calls[-1]["body"], {"all": True})
        self.assertEqual([c["method"] for c in Inbox.calls], ["POST"])

    def test_ack_all_clears_nudges_and_beats_without_the_flag(self):
        Inbox.rows = [{"id": "nudge:station:arch1:1", "type": "nudge"}, {"id": "beat:1", "type": "beat"}]
        done = self.run_tool("--ack", "all")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(Inbox.calls[-1]["body"], {"all": True})

    def test_ack_all_fails_closed_when_the_inbox_read_fails(self):
        for status, body in ((500, None), (404, None), (200, {"seat": "arch1"}), (200, {"lines": "nope"})):
            for flag in ("--ack", "--pop"):
                Inbox.calls = []
                Inbox.get_status, Inbox.get_body = status, body
                refused = self.run_tool(flag, "all")
                self.assertEqual(refused.returncode, 2, (status, body, flag, refused.stderr))
                self.assertIn("could not read the inbox", refused.stderr)
                self.assertIn("--handled", refused.stderr)
                self.assertEqual({c["method"] for c in Inbox.calls}, {"GET"}, (status, body, flag))

    def test_ack_all_fails_closed_when_the_board_is_unreachable(self):
        env = {**self.env, "LIVE_URL": "http://127.0.0.1:1", "LIVE_INBOX_TIMEOUT": "0.3"}
        refused = subprocess.run([str(TOOL), "arch1", "--ack", "all"], env=env, capture_output=True, text=True)
        self.assertEqual(refused.returncode, 2, refused.stderr)
        self.assertIn("could not read the inbox", refused.stderr)

    def test_ack_all_with_handled_acks_even_when_the_read_would_fail(self):
        Inbox.get_status = 500
        done = self.run_tool("--ack", "all", "--handled")
        self.assertEqual(done.returncode, 0, done.stderr)
        self.assertEqual(Inbox.calls[-1]["body"], {"all": True})

    def test_handled_needs_ack_all(self):
        for args in (("--handled",), ("--ack", "one-id", "--handled"), ("--ack", "stale", "--handled")):
            bad = self.run_tool(*args)
            self.assertNotEqual(bad.returncode, 0, args)
        self.assertEqual(Inbox.calls, [])
