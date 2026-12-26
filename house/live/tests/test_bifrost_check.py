"""bifrost check: PASS/FAIL per rule with its OP-PROC line, non-zero on FAIL; --dry-run never writes; live steps hit only --repo/--target."""
import http.server, json, os, subprocess, sys, tempfile, threading, unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "bifrost-check"


def run(*args, env=None):
    return subprocess.run([sys.executable, str(TOOL), *args], capture_output=True, text=True, env={**os.environ, "BIFROST_GITHUB_API": "http://127.0.0.1:9", **(env or {})}, timeout=240)


def fleet(d, needles=("@arch10x",)):
    (Path(d) / "inbox-roles.json").write_text(json.dumps({"extra_seats": {"arch1": {"needles": list(needles)}}}))
    (Path(d) / "nodes.json").write_text(json.dumps({"arch10x[bot]": "arch1"}))
    return ["--seats", "arch1", "--routing-dir", d, "--nodes", str(Path(d) / "nodes.json")]


class Offline(unittest.TestCase):
    def test_dry_run_passes_and_skips_live(self):
        with tempfile.TemporaryDirectory() as d:
            r = run(*fleet(d), "--dry-run", "--only", "routing,deliver-sim,edit-sim,tripwire,deliver,ack")
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertRegex(r.stdout, r"PASS routing +\[grok-bot/runbooks/OPERATING-REFERENCE\.md:\d+\]")
            self.assertIn("PASS tripwire", r.stdout)
            self.assertIn("PASS edit-sim", r.stdout)
            self.assertIn("would: post issue + @arch10x comment on <repo>", r.stdout)
            self.assertIn("SKIP deliver", r.stdout)

    def test_nickname_only_route_fails_nonzero(self):
        with tempfile.TemporaryDirectory() as d:
            r = run(*fleet(d, ["@arch"]), "--only", "routing,deliver-sim")
            self.assertEqual(r.returncode, 1)
            self.assertIn("FAIL routing", r.stdout)
            self.assertIn("nickname-only arch1", r.stdout)
            self.assertIn("FAIL deliver-sim", r.stdout)   # a real @arch10x comment would not reach arch1

    def test_stale_phrase_fails(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "docs").mkdir()
            (Path(d) / "docs" / "a.md").write_text("ok\nForge files them into Arch1's Bifrost inbox.\n")
            (Path(d) / "tools").mkdir()
            (Path(d) / "tools" / "stale.json").write_text(json.dumps({"paths": ["docs"], "phrases": ["files them into Arch1's Bifrost inbox"]}))
            r = run(*fleet(d), "--only", "names", "--stale", str(Path(d) / "tools" / "stale.json"))
            self.assertEqual(r.returncode, 1)
            self.assertIn("a.md:2", r.stdout)


class Resolve(unittest.TestCase):
    """The routing rule asks the GitHub users API about every non-null login (mocked: 200 / 404)."""
    def test_404_login_fails_routing_and_names_the_seat(self):
        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                self.send_response(200 if self.path == "/users/arch10x%5Bbot%5D" else 404); self.end_headers(); self.wfile.write(b"{}")
        srv = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        api = {"BIFROST_GITHUB_API": f"http://127.0.0.1:{srv.server_port}"}
        with tempfile.TemporaryDirectory() as d:
            ok = run(*fleet(d), "--only", "routing", env=api)
            (Path(d) / "nodes.json").write_text(json.dumps({"arch10xx[bot]": "arch1"}))
            (Path(d) / "inbox-roles.json").write_text(json.dumps({"extra_seats": {"arch1": {"needles": ["@arch10xx"]}}}))
            bad = run("--seats", "arch1", "--routing-dir", d, "--nodes", str(Path(d) / "nodes.json"), "--only", "routing", env=api)
        srv.shutdown()
        self.assertEqual(ok.returncode, 0, ok.stdout)
        self.assertEqual(bad.returncode, 1, bad.stdout)
        self.assertIn("login 404 on GitHub: arch1=arch10xx[bot]", bad.stdout)


class Lexicon(unittest.TestCase):
    def test_undefined_bold_term_fails_and_defined_passes(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d); (p / "runbooks").mkdir()
            (p / "LEXICON.md").write_text("| Term | Bucket | Plain |\n|---|---|---|\n| **wave** | Workstream | x |\n| **seat** | Workstream | y |\n")
            (p / "OP-PROC.md").write_text("Every term here is defined in the [lexicon](LEXICON.md).\n- **Wave.** one. **Seats** move.\n")
            (p / "runbooks" / "A.md").write_text("**Volley:** ping-pong\n")
            r = run("--only", "lexicon", "--pack", d)
            self.assertEqual(r.returncode, 1, r.stdout)
            self.assertIn("FAIL lexicon", r.stdout)
            self.assertIn("volley (runbooks/A.md)", r.stdout)
            self.assertNotIn("wave (", r.stdout); self.assertNotIn("seats (", r.stdout)   # case, punctuation and plural ignored
            (p / "LEXICON.md").write_text((p / "LEXICON.md").read_text() + "| **volley** | Workstream | z |\n")
            r = run("--only", "lexicon", "--pack", d)
            self.assertEqual(r.returncode, 0, r.stdout)
            self.assertRegex(r.stdout, r"PASS lexicon +\[grok-bot/OP-PROC\.md:")

    def test_committed_pack_passes(self):
        r = run("--only", "lexicon")
        self.assertEqual(r.returncode, 0, r.stdout)


class Board(unittest.TestCase):
    def test_board_findings(self):
        import importlib.machinery, importlib.util
        ld = importlib.machinery.SourceFileLoader("bc", str(TOOL)); m = importlib.util.module_from_spec(importlib.util.spec_from_loader("bc", ld)); ld.exec_module(m)
        cards = [{"repo": "o/r", "number": 1, "owner": "forge"}, {"repo": "o/r", "number": 1, "owner": "forge"},
                 {"repo": "o/r", "number": 2, "owner": "Somebody"}]
        missing, dupes, bad = m.board_findings(cards, [("o/r", 1), ("o/r", 2), ("o/r", 3)], {"forge", "arch1"})
        self.assertEqual((missing, dupes), (["o/r#3"], ["o/r#1 x2"]))
        self.assertEqual(bad, ["o/r#2 owner='Somebody'"])

    def test_board_page_and_owner_live(self):
        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                if self.path.startswith("/cards"):
                    b = json.dumps({"cards": [{"repo": "o/r", "number": 1, "owner": "arch1"}]}).encode()
                elif self.path == "/healthz":
                    self.send_response(500); self.end_headers(); return
                else:
                    b = b"<html></html>"
                self.send_response(200); self.end_headers(); self.wfile.write(b)
        srv = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as d:
            r = run(*fleet(d), "--only", "board-page,board-owner", "--target", f"http://127.0.0.1:{srv.server_port}")
        srv.shutdown()
        self.assertEqual(r.returncode, 1)
        self.assertIn("FAIL board-page", r.stdout); self.assertIn("/healthz 500", r.stdout)
        self.assertIn("PASS board-owner", r.stdout)


class Live(unittest.TestCase):
    """Fake gh on PATH + a fake Bifrost server: posts go to --repo, inbox reads/acks go to --target with the seat key."""
    def test_deliver_and_ack(self):
        acks, reads = [], []

        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def _send(self, obj):
                b = json.dumps(obj).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b)
            def do_GET(self):
                reads.append((self.path, self.headers.get("Authorization")))
                self._send({"lines": [{"id": "l1", "type": "issue_open", "repo": "org/sandbox", "number": 5},
                                      {"id": "l2", "type": "issue_comment", "repo": "org/sandbox", "number": 5},
                                      {"id": "l2:edit:arch10x", "type": "comment_edit", "repo": "org/sandbox", "number": 5}]})
            def do_POST(self):
                acks.append((self.path, json.loads(self.rfile.read(int(self.headers["Content-Length"])))))
                self._send({"ok": True})

        srv = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as d:
            bind, keys = Path(d) / "bin", Path(d) / "keys"
            bind.mkdir(); keys.mkdir()
            (keys / "arch1.key").write_text("seat-secret\n")
            log = Path(d) / "gh.log"
            (bind / "gh").write_text(f"#!/bin/sh\necho \"$@\" >> {log}\n[ \"$2\" = create ] && echo https://github.com/org/sandbox/issues/5\n[ \"$2\" = comment ] && echo https://github.com/org/sandbox/issues/5#issuecomment-77\nexit 0\n")
            (bind / "gh").chmod(0o755)
            r = run(*fleet(d), "--only", "deliver,ack,addressed", "--repo", "org/sandbox", "--target", f"http://127.0.0.1:{srv.server_port}",
                    "--wait", "5", "--edit-delay", "0", env={"PATH": f"{bind}:{os.environ['PATH']}", "SEAT_KEYS_DIR": str(keys)})
            srv.shutdown()
            self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
            self.assertIn("PASS deliver", r.stdout)
            self.assertIn("PASS ack", r.stdout)
            self.assertNotIn("seat-secret", r.stdout + r.stderr)
            calls = log.read_text()
            self.assertIn("issue create --repo org/sandbox", calls)
            self.assertIn("issue comment 5 --repo org/sandbox --body @arch10x", calls)
            self.assertIn("api -X PATCH repos/org/sandbox/issues/comments/77 -f body=bifrost check edit @arch10x", calls)
            self.assertIn("PASS edit", r.stdout)
            self.assertIn("PASS addressed", r.stdout)
            self.assertIn("issue close 5 --repo org/sandbox", calls)
            self.assertEqual(acks, [("/inbox/arch1/ack", {"id": "l1"})])
            self.assertEqual(reads[0], ("/inbox/arch1", "Bearer seat-secret"))

    def test_resolve_fails_an_unresolved_login(self):
        class H(http.server.BaseHTTPRequestHandler):
            def log_message(self, *a): pass
            def do_GET(self):
                b = json.dumps({"ok": False, "seats": [{"seat": "arch1", "login": "arch10x", "aliases": [], "status": "ok"},
                                                      {"seat": "critic", "login": "nobody", "aliases": [], "status": "missing"},
                                                      {"seat": "mill", "login": None, "aliases": [], "status": "no_login"}]}).encode()
                self.send_response(200); self.end_headers(); self.wfile.write(b)
        srv = http.server.HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        with tempfile.TemporaryDirectory() as d:
            r = run(*fleet(d), "--only", "resolve", "--target", f"http://127.0.0.1:{srv.server_port}")
        srv.shutdown()
        self.assertEqual(r.returncode, 1, r.stdout)
        self.assertIn("FAIL resolve", r.stdout)
        self.assertIn("critic=@nobody missing", r.stdout)
        self.assertNotIn("mill", r.stdout)

    def test_live_steps_need_repo_and_target(self):
        with tempfile.TemporaryDirectory() as d:
            r = run(*fleet(d), "--only", "deliver,ack")
            self.assertEqual(r.returncode, 0)
            self.assertIn("SKIP deliver", r.stdout)
            self.assertIn("needs --repo and --target", r.stdout)


def users_api(ok_logins):
    """Fake GitHub users API: 200 for ok_logins, 404 for anything else."""
    import urllib.parse
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            name = urllib.parse.unquote(self.path.rsplit("/", 1)[-1])
            self.send_response(200 if name in ok_logins else 404); self.end_headers(); self.wfile.write(b"{}")
    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class Nodes(unittest.TestCase):
    """#305: every fleet-nodes.json login resolves on GitHub, like the routing logins."""
    def test_fake_name_fails_committed_nodes_pass(self):
        committed = json.loads((TOOL.parent.parent / "feed" / "fleet-nodes.json").read_text())
        srv = users_api(set(committed))
        api = {"BIFROST_GITHUB_API": f"http://127.0.0.1:{srv.server_port}"}
        try:
            good = run("--only", "nodes", env=api)
            with tempfile.TemporaryDirectory() as d:
                (Path(d) / "nodes.json").write_text(json.dumps({**committed, "nobody0x9[bot]": "ghost"}))
                bad = run("--only", "nodes", "--nodes", str(Path(d) / "nodes.json"), env=api)
        finally:
            srv.shutdown()
        self.assertEqual(good.returncode, 0, good.stdout)
        self.assertIn("PASS nodes", good.stdout)
        self.assertEqual(bad.returncode, 1, bad.stdout)
        self.assertIn("login 404 on GitHub: nobody0x9[bot]", bad.stdout)

    def test_dead_names_are_gone(self):
        nodes = json.loads((TOOL.parent.parent / "feed" / "fleet-nodes.json").read_text())
        for dead in ("blinky0x1[bot]", "herald0x1[bot]", "0xray-critic[bot]"):
            self.assertNotIn(dead, nodes)
        self.assertEqual(nodes.get("critic0x1[bot]"), "critic")


def fake_gh(d):
    """A gh on PATH that logs each call with a timestamp and whether GH_TOKEN was set (never its value)."""
    bind = Path(d) / "bin"; bind.mkdir()
    log = Path(d) / "gh.log"
    (bind / "gh").write_text(f"#!/bin/sh\necho \"$(date +%s.%N) tok=${{GH_TOKEN:+set}} $@\" >> {log}\n"
                             "[ \"$2\" = create ] && echo https://github.com/org/sandbox/issues/5\n"
                             "[ \"$2\" = comment ] && echo https://github.com/org/sandbox/issues/5#issuecomment-77\nexit 0\n")
    (bind / "gh").chmod(0o755)
    return bind, log


def inbox_server():
    class H(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def _send(self, obj):
            b = json.dumps(obj).encode(); self.send_response(200); self.end_headers(); self.wfile.write(b)
        def do_GET(self):
            self._send({"lines": [{"id": "l1", "type": "issue_open", "repo": "org/sandbox", "number": 5},
                                  {"id": "l2", "type": "issue_comment", "repo": "org/sandbox", "number": 5},
                                  {"id": "l2:edit:arch10x", "type": "comment_edit", "repo": "org/sandbox", "number": 5}]})
        def do_POST(self):
            self.rfile.read(int(self.headers["Content-Length"])); self._send({"ok": True})
    srv = http.server.HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class Wave5(unittest.TestCase):
    """#310: (a) edit waits a collector poll, (b) the checking seat's own delivery, (c) --seats scopes routing."""
    def _live(self, d, *extra, env=None):
        bind, log = fake_gh(d)
        keys = Path(d) / "keys"; keys.mkdir(); (keys / "arch1.key").write_text("seat-secret\n")
        srv = inbox_server()
        try:
            r = run(*fleet(d), "--only", "deliver,ack,addressed", "--repo", "org/sandbox", "--target", f"http://127.0.0.1:{srv.server_port}",
                    "--wait", "5", *extra, env={"PATH": f"{bind}:{os.environ['PATH']}", "SEAT_KEYS_DIR": str(keys), **(env or {})})
        finally:
            srv.shutdown()
        return r, [l.split(" ", 2) for l in log.read_text().splitlines()] if log.exists() else []

    def test_a_edit_waits_for_a_collector_poll(self):
        with tempfile.TemporaryDirectory() as d:
            r, calls = self._live(d, env={"COLLECTOR_WATCH_S": "-3"})   # default delay = poll + 5 = 2 s
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("waiting 2.0s", r.stdout)
        plain = next(float(t) for t, _, c in calls if "mention added on edit" in c)
        edit = next(float(t) for t, _, c in calls if c.startswith("api -X PATCH"))
        self.assertGreaterEqual(edit - plain, 1.9)

    def test_a_default_edit_delay_is_poll_plus_5(self):
        src = TOOL.read_text()
        self.assertIn("a.edit_delay = collector_poll_s() + 5", src)
        self.assertIn('os.environ.get("COLLECTOR_WATCH_S") or 45', src)

    def test_b_self_delivery_skips_without_an_alternate_poster(self):
        with tempfile.TemporaryDirectory() as d:
            r, calls = self._live(d, "--self-seat", "arch1", "--edit-delay", "0")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("SKIP deliver", r.stdout)
        self.assertIn("self-delivery SKIP: arch1", r.stdout)
        self.assertNotIn("FAIL", r.stdout)
        self.assertEqual(calls, [])

    def test_b_self_delivery_posts_via_the_alternate_seat(self):
        with tempfile.TemporaryDirectory() as d:
            r, calls = self._live(d, "--self-seat", "arch1", "--alt-token-env", "ALT_SEAT_TOKEN", "--edit-delay", "0",
                                  env={"ALT_SEAT_TOKEN": "alt-secret", "GH_TOKEN": ""})
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("PASS deliver", r.stdout)
        self.assertNotIn("alt-secret", r.stdout + r.stderr)
        posts = [c for _, tok, c in calls if not c.startswith("issue close")]
        self.assertTrue(posts and all(tok == "tok=set" for _, tok, c in calls if not c.startswith("issue close")), calls)

    def test_c_seats_scopes_the_routing_rule(self):
        with tempfile.TemporaryDirectory() as d:
            args = fleet(d)
            (Path(d) / "inbox-roles.json").write_text(json.dumps({"extra_seats": {"arch1": {"needles": ["@arch10x"]},
                                                                                "forge": {"needles": ["@forge0x1"]}}}))
            scoped = run(*args, "--only", "routing", "--no-resolve")
        self.assertEqual(scoped.returncode, 0, scoped.stdout)
        self.assertIn("PASS routing", scoped.stdout)
        self.assertIn("scoped by --seats", scoped.stdout)
        self.assertNotIn("unknown", scoped.stdout)


if __name__ == "__main__":
    unittest.main()
