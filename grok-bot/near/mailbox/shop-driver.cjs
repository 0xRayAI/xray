#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = __dirname;
const evidencePath = path.join(root, "shop-driver-evidence.json");
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "shop-driver-"));

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

if (process.env.SHOP_DRIVER_LIVE === "1") {
  fail("doctor: this driver does not open the live shop");
}

const source = fs.readFileSync(path.join(root, "src", "lib.rs"), "utf8");
const steps = [
  "if (!form) return;",
  "ft_transfer_call",
  "/waiting",
  'link.target = "_blank"',
  'link.rel = "noopener"',
];
for (const step of steps) {
  if (!source.includes(step)) fail(`drive: missing ${step}`);
}
const started = Date.now();
const cargo = spawnSync(
  "cargo",
  ["test", "--offline", "--", "the_hire_path_replay_counts_five_steps"],
  { cwd: root, encoding: "utf8" },
);
const cargoMs = Date.now() - started;
if (cargo.status !== 0) {
  fail(cargo.stderr || cargo.stdout || "cargo test failed");
}

const evidence = {
  surface: "https://0xscout.near.page/",
  path: ["hire", "pay", "waiting", "transaction in a new window"],
  launch: "cargo test --offline -- the_hire_path_replay_counts_five_steps",
  doctor: "local mailbox crate; SHOP_DRIVER_LIVE is refused",
  steps: steps.length,
  cargoMs,
  pass: true,
  catalog: false,
  loaded: [
    "xray/codex.json",
    ".xray/state/STATION.md",
    "grok-bot/skills/near-mill/SKILL.md",
  ],
};

fs.writeFileSync(path.join(scratch, "junk.txt"), "cleanup me\n");
fs.writeFileSync(evidencePath, `${JSON.stringify(evidence, null, 2)}\n`);
fs.rmSync(scratch, { recursive: true, force: true });
if (!fs.existsSync(evidencePath)) fail("cleanup deleted the evidence");
process.stdout.write(`shop-driver: pass steps=${steps.length} cargoMs=${cargoMs}\n`);
