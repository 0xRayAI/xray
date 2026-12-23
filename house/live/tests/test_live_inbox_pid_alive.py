"""live-inbox pid_alive treats a pid os.kill cannot accept as not alive."""
import ast
import os
import unittest
from pathlib import Path

TOOL = Path(__file__).resolve().parent.parent / "tools" / "live-inbox"


def load_pid_alive():
    tree = ast.parse(TOOL.read_text())
    nodes = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "pid_alive"]
    ns = {"os": os}
    exec(compile(ast.Module(body=nodes, type_ignores=[]), str(TOOL), "exec"), ns)
    return ns["pid_alive"]


class PidAlive(unittest.TestCase):
    def test_large_owner_token_is_not_alive(self):
        pid_alive = load_pid_alive()
        self.assertFalse(pid_alive(1794252178575))

    def test_pid_above_signed_32_bit_is_not_alive(self):
        pid_alive = load_pid_alive()
        self.assertFalse(pid_alive(2147483648))

    def test_current_process_is_alive(self):
        pid_alive = load_pid_alive()
        self.assertTrue(pid_alive(os.getpid()))


if __name__ == "__main__":
    unittest.main()
