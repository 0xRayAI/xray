"""live-inbox --jira posts one Jira write line to POST /activity, and refuses anything malformed before posting."""
import json, os, shutil, subprocess, threading, unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "live-inbox"


class Activity(BaseHTTPRequestHandler):
    posts = []
    status = 202

    def log_message(self, fmt, *args):
        return

    def do_POST(self):
        n = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(n).decode())
        self.posts.append({"path": self.path, "auth": self.headers.get("Authorization"), "body": body})
        self.send_response(self.status)
        self.send_header("Content-Type", "application/json")
        self.end_headers()
        self.wfile.write(b'{"ok":true}' if self.status < 400 else b'{"error":"refused"}')


class JiraFlag(unittest.TestCase):
    def setUp(self):
        Activity.posts = []
        Activity.status = 202
        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Activity)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.keys = Path(self.id().replace(".", "_") + "-keys")
        self.keys.mkdir(exist_ok=True)
        (self.keys / "forge.key").write_text("seat-key-forge\n")
        self.env = {**os.environ, "LIVE_URL": f"http://127.0.0.1:{self.httpd.server_address[1]}",
                    "SEAT_KEYS_DIR": str(self.keys), "LIVE_CURSORS": str(self.keys / "cursors")}

    def tearDown(self):
        self.httpd.shutdown()
        self.httpd.server_close()
        shutil.rmtree(self.keys, ignore_errors=True)

    def run_cli(self, *args):
        return subprocess.run([str(TOOL), "forge", *args], env=self.env, capture_output=True, text=True)

    def test_each_kind_posts_one_activity_line(self):
        cases = [
            (("--kind", "transition", "--from-status", "To Do", "--to-status", "In Progress"),
             {"action": "transition", "from_status": "To Do", "to_status": "In Progress"}),
            (("--kind", "comment", "--note", "asked for repro steps"), {"action": "comment", "note": "asked for repro steps"}),
            (("--kind", "create",), {"action": "create"}),
            (("--kind", "create", "--note", "split from POS-80"), {"action": "create", "note": "split from POS-80"}),
            (("--kind", "assign", "--note", "assigned to operator"), {"action": "assign", "note": "assigned to operator"}),
            (("--kind", "edit", "--note", "labels"), {"action": "edit", "note": "labels"}),
        ]
        for extra, want in cases:
            Activity.posts = []
            r = self.run_cli("--jira", "POS-74", *extra)
            self.assertEqual(r.returncode, 0, r.stderr)
            self.assertEqual(len(Activity.posts), 1, extra)
            post = Activity.posts[0]
            self.assertEqual(post["path"], "/activity")
            self.assertEqual(post["auth"], "Bearer seat-key-forge")
            t_ct = post["body"].pop("t_ct")
            self.assertRegex(t_ct, r"^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$")
            self.assertEqual(post["body"], {"kind": "jira", "jira": "POS-74", **want})
            self.assertEqual(json.loads(r.stdout), {"ok": True})
            self.assertNotIn("seat-key-forge", r.stdout + r.stderr)

    def test_at_stamps_the_time(self):
        r = self.run_cli("--jira", "POS-74", "--kind", "comment", "--note", "gist", "--at", "2026-12-15T14:00:00-06:00")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(Activity.posts[0]["body"]["t_ct"], "2026-12-15T14:00:00-06:00")

    def test_malformed_lines_are_refused_before_any_post(self):
        bad = [
            ("--jira", "pos-74", "--kind", "comment", "--note", "x"),
            ("--jira", "POS74", "--kind", "comment", "--note", "x"),
            ("--jira", "POS-12345678", "--kind", "comment", "--note", "x"),
            ("--jira", "POS-74", "--kind", "delete", "--note", "x"),
            ("--jira", "POS-74", "--kind", "transition", "--from-status", "To Do"),
            ("--jira", "POS-74", "--kind", "transition", "--to-status", "Done"),
            ("--jira", "POS-74", "--kind", "transition", "--from-status", "x" * 81, "--to-status", "Done"),
            ("--jira", "POS-74", "--kind", "comment"),
            ("--jira", "POS-74", "--kind", "assign"),
            ("--jira", "POS-74", "--kind", "edit"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x" * 241),
            ("--jira", "POS-74", "--kind", "comment", "--note", "bad <tag>"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--from-status", "To Do"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--at", "2026-12-15T14:00:00"),
            ("--jira", "POS-74", "--note", "x"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--prompt"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--turn", "start"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--cloud", "launch", "--agent", "bc-abc"),
            ("--jira", "POS-74", "--kind", "comment", "--note", "x", "--handoff", "critic", "--pr", "a/b#1", "--sha", "abc1234"),
            ("--from-status", "To Do", "--kind", "comment", "--note", "x"),
        ]
        for args in bad:
            r = self.run_cli(*args)
            self.assertNotEqual(r.returncode, 0, args)
            self.assertNotIn("seat-key-forge", r.stdout + r.stderr)
        self.assertEqual(Activity.posts, [])

    def test_a_board_refusal_exits_nonzero(self):
        Activity.status = 422
        r = self.run_cli("--jira", "POS-74", "--kind", "comment", "--note", "x")
        self.assertNotEqual(r.returncode, 0)
        self.assertNotIn("seat-key-forge", r.stdout + r.stderr)


if __name__ == "__main__":
    unittest.main()
