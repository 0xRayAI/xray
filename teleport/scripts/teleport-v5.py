#!/usr/bin/env python3
# Teleport v5 receipt, integrity and local Merkle verification.
# Never executes code from the bundle and never prints file contents.
import argparse, hashlib, json, os, re, shutil, stat, subprocess, sys, tarfile

HERE = os.path.dirname(os.path.realpath(__file__))
RECEIPT = ".teleport-receipt.json"
ALLOW = ".teleport-allow-secret"
DEFAULT_TREE = ".teleport-merkle"
SEAT_RE = re.compile(r"^[a-z0-9_-]+$")
SHA40 = re.compile(r"^[0-9a-f]{40}$")
SHA256 = re.compile(r"^[0-9a-f]{64}$")

class Fail(Exception):
    pass

def digest(path):
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def local_kit():
    parent = os.path.dirname(os.path.dirname(HERE))
    candidates = [
        os.path.join(parent, "grok-bot", "templates", "house"),
        os.path.join(parent, "templates", "house"),
    ]
    for c in candidates:
        if os.path.isfile(os.path.join(c, "kits", "tree-walker-kit", "tools", "merkle-tree-check.mjs")):
            return c
    raise Fail("local trusted Merkle checker not found; run Teleport from the 0xray checkout or installed package")

def inventory(root):
    files = {}
    for base, dirs, names in os.walk(root, followlinks=False):
        dirs.sort()
        for name in sorted(dirs + names):
            p = os.path.join(base, name)
            rel = os.path.relpath(p, root).replace(os.sep, "/")
            st = os.lstat(p)
            if stat.S_ISLNK(st.st_mode):
                files[rel] = "link:" + os.readlink(p)
            elif stat.S_ISREG(st.st_mode):
                if rel in (RECEIPT, ALLOW):
                    continue
                files[rel] = "sha256:" + digest(p)
            elif not stat.S_ISDIR(st.st_mode):
                raise Fail("special file: " + rel)
    return dict(sorted(files.items()))

def merkle_sets(root):
    found = []
    for base, dirs, names in os.walk(root, followlinks=False):
        dirs[:] = sorted(d for d in dirs if d not in (".git", "node_modules"))
        rel = os.path.relpath(base, root).replace(os.sep, "/")
        if rel == DEFAULT_TREE:
            found.append({"repo": ".", "tree": DEFAULT_TREE + "/tree.json", "walks": DEFAULT_TREE + "/walks"})
        elif rel == "docs/merkle" or rel.endswith("/docs/merkle"):
            repo = rel[:-len("docs/merkle")].rstrip("/") or "."
            found.append({"repo": repo, "tree": "", "walks": "docs/merkle/walks"})
        elif rel == "house/exo/merkle" or rel.endswith("/house/exo/merkle"):
            repo = rel[:-len("house/exo/merkle")].rstrip("/") or "."
            repo_abs = os.path.join(root, repo)
            if not os.path.isdir(os.path.join(repo_abs, "docs", "merkle")):
                found.append({"repo": repo, "tree": "house/exo/merkle/tree.json", "walks": "house/exo/merkle/walks"})
    return sorted(found, key=lambda x: (x["repo"], x["tree"]))

def git_head(path):
    try:
        r = subprocess.run(["git", "-C", path, "rev-parse", "--verify", "HEAD"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
        v = r.stdout.strip()
        if r.returncode == 0 and SHA40.match(v):
            return v
    except OSError:
        pass
    return ""

def manifest_choice(path):
    mode = seat = parent = ""
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            m = re.match(r"^\s*[-*]?\s*Chosen:\s*([^·\n]+)", line)
            if m:
                v = m.group(1).strip().strip(chr(96))
                if v in ("new-seat", "takeover"):
                    mode = v
                elif v and not v.startswith("<"):
                    raise Fail("manifest Chosen must be new-seat or takeover")
                s = re.search(r"Child board seat name:\s*([^·\s]+)", line)
                if s and not s.group(1).startswith("<"):
                    seat = s.group(1).strip(chr(96))
            p = re.match(r"^\s*[-*]?\s*Parent seat:\s*([^·\s]+)", line)
            if p and not p.group(1).startswith("<"):
                parent = p.group(1).strip(chr(96))
    return mode, seat, parent

def validate_mode(mode, seat, parent):
    if mode not in ("new-seat", "takeover"):
        raise Fail("mode must be new-seat or takeover")
    for label, v in (("seat", seat), ("parent seat", parent)):
        if not isinstance(v, str) or (v and not SEAT_RE.match(v)):
            raise Fail("invalid " + label)
    if mode == "new-seat" and seat and parent and seat == parent:
        raise Fail("new-seat requires a child seat different from the parent seat")
    if mode == "takeover" and seat and parent and seat != parent:
        raise Fail("takeover requires the child to use the parent seat name")

def no_duplicates(pairs):
    out = {}
    for k, v in pairs:
        if k in out:
            raise Fail("duplicate receipt field: " + k)
        out[k] = v
    return out

def read_receipt(root):
    p = os.path.join(root, RECEIPT)
    try:
        st = os.lstat(p)
    except FileNotFoundError:
        raise Fail("missing Teleport v5 receipt " + RECEIPT + "; repack the bundle")
    if not stat.S_ISREG(st.st_mode) or st.st_size > 16 * 1024 * 1024:
        raise Fail("invalid Teleport receipt file")
    try:
        with open(p, encoding="utf-8") as f:
            r = json.load(f, object_pairs_hook=no_duplicates)
    except (ValueError, UnicodeError):
        raise Fail("Teleport receipt is not valid JSON")
    if not isinstance(r, dict):
        raise Fail("Teleport receipt must be an object")
    required = {"schema", "head_sha", "suit_version", "mode", "seat", "parent_seat", "merkle", "files"}
    if set(r.keys()) != required:
        raise Fail("Teleport receipt schema mismatch; required fields: " + ", ".join(sorted(required)))
    if r["schema"] != "0xray-teleport-v5":
        raise Fail("unsupported Teleport receipt schema")
    if not isinstance(r["head_sha"], str) or not SHA40.match(r["head_sha"]):
        raise Fail("Teleport receipt head_sha must be a 40-character commit SHA")
    if r["suit_version"] != "5":
        raise Fail("Teleport receipt suit_version must be 5")
    validate_mode(r["mode"], r["seat"], r["parent_seat"])
    if not isinstance(r["files"], dict) or not isinstance(r["merkle"], list) or not r["merkle"]:
        raise Fail("Teleport receipt must list files and Merkle trees")
    for name, value in r["files"].items():
        if not isinstance(name, str) or not name or name.startswith("/") or "\\" in name or ".." in name.split("/"):
            raise Fail("Teleport receipt contains an unsafe path")
        if not isinstance(value, str) or not (value.startswith("link:") or (value.startswith("sha256:") and SHA256.match(value[7:]))):
            raise Fail("Teleport receipt contains an invalid file digest")
    return r

def create(a):
    root = a.tree
    for reserved in (RECEIPT, DEFAULT_TREE):
        p = os.path.join(root, reserved)
        if os.path.lexists(p):
            raise Fail("source uses reserved Teleport path " + reserved + "; remove it before repacking")
    m_mode, m_seat, m_parent = manifest_choice(a.manifest)
    if a.mode and m_mode and a.mode != m_mode:
        raise Fail("--mode conflicts with the manifest decision")
    mode = a.mode or m_mode or "new-seat"
    seat = a.seat or m_seat
    parent = a.parent_seat or m_parent
    validate_mode(mode, seat, parent)
    head = a.head_sha or git_head(a.root) or git_head(HERE)
    if not SHA40.match(head or ""):
        raise Fail("cannot determine head_sha; pass --head-sha <40-character commit SHA>")
    sets = merkle_sets(root)
    if not sets:
        kit = local_kit()
        os.makedirs(os.path.join(root, DEFAULT_TREE))
        shutil.copyfile(os.path.join(kit, "exo", "merkle", "tree.json"), os.path.join(root, DEFAULT_TREE, "tree.json"))
        sets = merkle_sets(root)
    r = {
        "schema": "0xray-teleport-v5",
        "head_sha": head,
        "suit_version": "5",
        "mode": mode,
        "seat": seat,
        "parent_seat": parent,
        "merkle": sets,
        "files": inventory(root),
    }
    with open(os.path.join(root, RECEIPT), "x", encoding="utf-8") as f:
        json.dump(r, f, indent=2, sort_keys=True)
        f.write("\n")
    print("OK   Teleport v5 receipt written (mode " + mode + ")")

def check_archive(path):
    seen = set()
    try:
        with tarfile.open(path, "r:*") as t:
            for m in t:
                name = m.name
                while name.startswith("./"):
                    name = name[2:]
                name = name.rstrip("/")
                if name in ("", "."):
                    continue
                if name.startswith("/") or "\\" in name or ".." in name.split("/"):
                    raise Fail("unsafe archive path: " + name)
                norm = os.path.normpath(name)
                if norm in seen:
                    raise Fail("duplicate archive member: " + name)
                seen.add(norm)
    except (tarfile.TarError, OSError, EOFError):
        raise Fail("unreadable archive")

def verify(a):
    root = a.tree
    p = os.path.join(root, RECEIPT)
    if not a.required and not os.path.lexists(p):
        print("INFO no Teleport v5 receipt; unpack will refuse this bundle")
        return
    r = read_receipt(root)
    actual = inventory(root)
    if actual != r["files"]:
        changed = sorted(set(actual) ^ set(r["files"])) or sorted(k for k in actual if actual[k] != r["files"].get(k))
        raise Fail("bundle content does not match receipt: " + ", ".join(changed[:10]))
    if merkle_sets(root) != r["merkle"]:
        raise Fail("bundle Merkle trees do not match receipt")
    if a.head_sha and r["head_sha"] != a.head_sha:
        raise Fail("receipt head_sha does not match expected head")
    if a.mode and r["mode"] != a.mode:
        raise Fail("receipt mode does not match expected mode")
    if a.seat and r["seat"] != a.seat:
        raise Fail("receipt seat does not match expected seat")
    print("OK   Teleport v5 receipt schema and content (mode " + r["mode"] + ", head " + r["head_sha"] + ")")
    if a.merkle:
        kit = local_kit()
        checker = os.path.realpath(os.path.join(kit, "kits", "tree-walker-kit", "tools", "merkle-tree-check.mjs"))
        real_root = os.path.realpath(root)
        if os.path.commonpath([checker, real_root]) == real_root:
            raise Fail("refusing to run a Merkle checker from inside the bundle")
        node = shutil.which("node")
        if not node:
            raise Fail("node is required for local check:merkle --strict")
        env = dict(os.environ)
        # Verification of an incoming bundle is local and does not publish board activity.
        for k in ("LIVE_URL", "SEAT_KEY", "SEAT_KEY_FILE", "SEAT_KEYS_DIR", "EXO_BOARD_RECEIPT_FILE", "NODE_OPTIONS", "NODE_PATH"):
            env.pop(k, None)
        env["EXO_BOARD_NO_DEFAULT_KEYS"] = "1"
        for item in r["merkle"]:
            repo = os.path.join(root, item["repo"])
            args = [node, checker, "--strict", "--repo", repo]
            if item["tree"]:
                args += ["--tree", item["tree"], "--walks", item["walks"]]
            res = subprocess.run(args, cwd=repo, env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
            if res.returncode != 0:
                sys.stderr.write(res.stdout + res.stderr)
                raise Fail("local check:merkle --strict failed for " + item["repo"])
            print("OK   local check:merkle --strict (" + item["repo"] + "); bundled receipts are not trusted")

def key(a):
    p = a.key_file
    if not p:
        if not a.seat or not SEAT_RE.match(a.seat):
            raise Fail("key check needs --key-file or a valid --seat")
        d = os.environ.get("SEAT_KEYS_DIR", "")
        if not d:
            raise Fail("SEAT_KEYS_DIR is not set")
        p = os.path.join(d, a.seat + ".key")
        nested = os.path.join(d, a.seat, a.seat + ".key")
        if not os.path.lexists(p) and os.path.lexists(nested):
            p = nested
    try:
        st = os.lstat(p)
        if not stat.S_ISREG(st.st_mode):
            raise Fail("seat key must be a regular file, not a link: " + p)
        fd = os.open(p, os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0))
        with os.fdopen(fd, "rb") as f:
            data = f.read(1024)
    except OSError:
        raise Fail("seat key is missing or unreadable: " + p)
    if len(data) != 64 or any(b <= 0x20 or b >= 0x7f for b in data):
        raise Fail("seat key must be exactly 64 bytes with no whitespace or trailing newline: " + p)
    h = hashlib.sha256(data).hexdigest()
    if a.key_sha256 and h != a.key_sha256.lower():
        raise Fail("seat key sha256 does not match SEAT_KEYS: " + p)
    print("OK   seat key 64 bytes sha256 " + h)

def safe_dest(a):
    src, dest = a.tree, a.dest
    if os.path.islink(dest):
        raise Fail("destination is a symlink")
    for base, dirs, names in os.walk(src, followlinks=False):
        for name in sorted(dirs + names):
            p = os.path.join(base, name)
            rel = os.path.relpath(p, src)
            parts = rel.split(os.sep)
            cur = dest
            for i, part in enumerate(parts):
                cur = os.path.join(cur, part)
                if os.path.lexists(cur):
                    st = os.lstat(cur)
                    if stat.S_ISLNK(st.st_mode):
                        raise Fail("destination path crosses an existing symlink: " + os.path.relpath(cur, dest))
                    last = i == len(parts) - 1
                    if not last and not stat.S_ISDIR(st.st_mode):
                        raise Fail("destination parent is not a directory: " + os.path.relpath(cur, dest))
                    if last:
                        source_dir = os.path.isdir(p) and not os.path.islink(p)
                        if source_dir != stat.S_ISDIR(st.st_mode):
                            raise Fail("destination path type conflict: " + rel)
                        if stat.S_ISREG(st.st_mode) and st.st_nlink > 1:
                            raise Fail("destination file is a hard link: " + rel)

def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    c = sub.add_parser("create")
    c.add_argument("tree"); c.add_argument("--root", required=True); c.add_argument("--manifest", required=True)
    c.add_argument("--mode", default=""); c.add_argument("--seat", default=""); c.add_argument("--parent-seat", default="")
    c.add_argument("--head-sha", default="")
    v = sub.add_parser("verify")
    v.add_argument("tree"); v.add_argument("--required", action="store_true"); v.add_argument("--merkle", action="store_true")
    v.add_argument("--head-sha", default=""); v.add_argument("--mode", default=""); v.add_argument("--seat", default="")
    k = sub.add_parser("key")
    k.add_argument("--key-file", default=""); k.add_argument("--seat", default=""); k.add_argument("--key-sha256", default="")
    ar = sub.add_parser("archive"); ar.add_argument("tree")
    d = sub.add_parser("dest"); d.add_argument("tree"); d.add_argument("dest")
    a = ap.parse_args()
    try:
        if a.cmd == "create": create(a)
        elif a.cmd == "verify": verify(a)
        elif a.cmd == "key": key(a)
        elif a.cmd == "archive": check_archive(a.tree)
        elif a.cmd == "dest": safe_dest(a)
    except Fail as e:
        print("FAIL " + str(e))
        return 1
    return 0

if __name__ == "__main__":
    sys.exit(main())
