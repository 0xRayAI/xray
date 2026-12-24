"""Routing lands on our seats only (lap 2 P1: issue #281 routed to the kit's sample 'triager', an inbox nobody reads).
(a) every seat reference in feed/routing/inbox-roles.json is one of ours (fleet-roster.json); kit role rules map to ours
(b) a GitHub issue-opened event lands in blinky's inbox  (c) pr-opened and new-head events land in critic's inbox
(d) a line routed to an unknown seat falls back to blinky."""
import json, os, sys, tempfile, unittest
from datetime import datetime, timezone
from pathlib import Path

FEED = Path(__file__).resolve().parent.parent / "feed"
sys.path.insert(0, str(FEED))
os.environ.setdefault("MESH_RUN", tempfile.mkdtemp())
import inbox_pass  # noqa: E402  (patches routing/inbox.py: our seats, kit role -> seat)
inbox = inbox_pass.inbox

_ROSTER = json.loads((FEED / "fleet-roster.json").read_text())
OURS = set(_ROSTER["seats"])
BOARD = set(_ROSTER.get("board") or [])
ROLES = json.loads((FEED / "routing" / "inbox-roles.json").read_text())
KIT_ROLES = {"reviewer", "builder", "tester", "operator", "coord"}
R = "0xRayAI/xray"


def ev(kind, n, **kw):
    return {"id": f"{R}#{n}:{kind}:{kw.get('sha', '')}", "t_ct": datetime.now(timezone.utc).isoformat(), "kind": kind,
            "repo": R, "number": n, "label": f"{kind} #{n}", "source": f"https://github.com/{R}/issues/{n}", **kw}


def deliver(events, roles=ROLES):
    with tempfile.TemporaryDirectory() as d:
        inbox.deliver(events, directory=Path(d), roles=roles, activity=[])
        return {p.stem: [json.loads(x) for x in p.read_text().splitlines()] for p in Path(d).glob("*.jsonl")}


class EverySeatIsOurs(unittest.TestCase):
    def test_roster_is_our_nine(self):
        self.assertEqual(OURS, {"blinky", "critic", "forge", "mill", "near", "arch1", "herald", "magnet", "nibbler", "sound", "lookout", "rivet"})

    def test_every_seat_reference(self):
        refs = [("mirror_seat", ROLES["mirror_seat"]), ("fallback.seat", ROLES["fallback"]["seat"])]
        refs += [("watcher_seats", s) for s in ROLES.get("watcher_seats") or []]
        refs += [("fallback.from", s) for s in ROLES["fallback"].get("from") or []]
        refs += [("aliases." + k, v) for k, v in inbox_pass.aliases_of(ROLES).items()]
        refs += [("extra_seats", k) for k in ROLES["extra_seats"]]
        refs += [("pr_heads", k) for k in ROLES["pr_heads"]["seats"]]
        refs += [("handoffs.reviewer", ROLES["handoffs"]["reviewer"]), ("handoffs.merger", ROLES["handoffs"]["merger"])]
        refs += [("comment_watch", k) for k in ROLES["comment_watch"]["seats"]]
        self.assertEqual(set(ROLES["seats"]), KIT_ROLES)   # role rules keyed by kit role, each mapped to one of ours or off
        for role, rule in ROLES["seats"].items():
            if not rule.get("off"):
                refs.append(("seats." + role + ".seat", rule.get("seat")))
        bad = [(where, s) for where, s in refs if s not in OURS and s not in BOARD]
        self.assertEqual(bad, [], "seat references outside our seats")

    def test_server_and_key_defaults_name_no_sample_seat(self):
        src = (FEED.parent / "app" / "server.mjs").read_text()
        ids = src[src.index("const SEAT_IDS = "):].split("];\n", 1)[0]   # env override (LIVE_SEAT_IDS) or the default list
        keys = [l for l in (FEED / "seat_keys.sh").read_text().splitlines() if l.startswith("DEFAULT_SEATS=")][0]
        for sample in ("reviewer", "tester", "'qa'", "coord", "operator", "triager", "growth", "seat-c", "chatbot", "seo-", "qa-one"):
            self.assertNotIn(sample, ids); self.assertNotIn(sample.strip("'"), keys.split("#")[0])

    def test_guest_seat_needles_avoid_real_github_accounts(self):
        extra = ROLES["extra_seats"]
        self.assertEqual(extra["lookout"]["needles"], ["@lookout0x"])
        self.assertEqual(extra["rivet"]["needles"], ["@rivet0x"])
        all_needles = [n.lower() for rule in extra.values() for n in (rule.get("needles") or [])]
        self.assertNotIn("@lookout", all_needles)
        self.assertNotIn("@rivet", all_needles)


class RealEventsLand(unittest.TestCase):
    def test_issue_opened_to_blinky(self):
        got = deliver([ev("issue_open", 281)])
        self.assertIn("blinky", got); self.assertEqual(got["blinky"][0]["number"], 281)
        self.assertTrue(set(got) <= OURS, got.keys())

    def test_pr_open_and_new_head_to_critic(self):
        got = deliver([ev("pr_open", 280), ev("pr_update", 280, sha="6addc51c0000aaaa")])
        self.assertEqual(len(got["critic"]), 2); self.assertEqual(len(got["blinky"]), 2)   # blinky heads-up, as #266
        self.assertTrue(set(got) <= OURS, got.keys())

    def test_deploy_and_ci_fail_to_forge(self):
        got = deliver([ev("deploy_fail", 0), ev("ci_fail", 280, sha="abc")])
        self.assertEqual(len(got.get("forge", [])), 2); self.assertTrue(set(got) <= OURS, got.keys())

    def test_review_lands_on_the_pr_author(self):
        got = deliver([ev("review", 596, pr_author="arch10x[bot]", actor="critic0x[bot]", state="CHANGES_REQUESTED")])
        self.assertIn("arch1", got)
        self.assertEqual(got["arch1"][0]["type"], "review")
        self.assertEqual(got["arch1"][0]["number"], 596)
        self.assertEqual(got["arch1"][0]["reason"], "review on your PR")
        self.assertNotIn("critic", got)

    def test_unknown_seat_falls_back_to_blinky(self):
        roles = {"extra_seats": {"ghost": {"kinds": ["review_requested"], "reason": "x"}}, "fallback": {"seat": "blinky", "from": ["arch1"]}}
        got = deliver([ev("review_requested", 7)], roles)
        self.assertEqual(list(got), ["blinky"])


if __name__ == "__main__":
    unittest.main()
