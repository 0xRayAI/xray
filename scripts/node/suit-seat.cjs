/**
 * Suit seat: the fastened plant, the wear proof, and the station stamp.
 * TODO(#385): the role picker ranks the full catalog. Until then the lens
 * is the plant or a plane named by the suit config, not a fleet roster.
 */
const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const millPlantProtocol = require("../foundry/mill-plant.cjs");

/** Card a plant shows. Not a fleet roster. */
const PLANT_PLANE = {
  mill: "integration",
  sound: "ecosystem",
  blip: "ecosystem",
};

const CARD_PLANES = ["dev", "integration", "domain", "ecosystem"];

/** Canonical fleet seat -> station plane. Board routing uses eng/dist for integration/distribution. */
const SEAT_PLANE = Object.freeze({
  forge: "integration",
  critic: "integration",
  rivet: "integration",
  mill: "integration",
  arch1: "integration",
  dynamo: "integration",
  herald: "distribution",
  magnet: "distribution",
  near: "distribution",
  nibbler: "distribution",
  sound: "distribution",
  lookout: "distribution",
  voice: "distribution",
  "x-growth": "distribution",
  blinky: "core",
  sync: "core",
});

function planeForSeat(seat) {
  if (typeof seat !== "string") return "";
  const key = seat.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(SEAT_PLANE, key) ? SEAT_PLANE[key] : "";
}

function stationSeatPlane(root) {
  const requested = process.env.XRAY_WEAR_SEAT;
  if (planeForSeat(requested)) return planeForSeat(requested);
  const recorded = requested ? [] : [
    [".xray", "state", "hotpack.json"],
    [".xray", "state", "hotpack-graduated.json"],
    [".xray", "upskill-lock.json"],
  ];
  for (const rel of recorded) {
    const state = readJson(path.join(root, ...rel));
    if (state && typeof state.seat === "string" && state.seat.trim()) return planeForSeat(state.seat);
  }
  const plant = normalizePlant(declaredPlant(root));
  // Sound and mill plants have their own lens planes when no fleet seat is named.
  if (plant && !Object.prototype.hasOwnProperty.call(PLANT_PLANE, plant)) return planeForSeat(plant);
  return "";
}

const NOTES_SEED = ["Point:", "Open:", "Learned:", "Next cut:", ""].join("\n");

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

function foundryExtra(root) {
  return millPlantProtocol.readFoundryExtra(root);
}

/** A held dev card from an older suit is not a choice. Any other plane, or dev marked chosen, stays. A mill plant keeps that dev hold. */
function replaceStaleDevHold(root) {
  const dest = path.join(root, ".xray", "state", "goggles-plane.json");
  const held = readJson(dest);
  if (!held || typeof held !== "object" || Array.isArray(held)) return false;
  if (held.chosen === true) return false;
  if (held.plane !== "dev") return false;
  if (normalizePlant(declaredPlant(root)) === "mill") return false;
  const lens = seatLens(root);
  const next = lens && CARD_PLANES.includes(lens.plane) && lens.plane !== "dev" ? lens.plane : "";
  if (!next) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, `${JSON.stringify({ plane: next, card: next })}\n`);
  return true;
}

function normalizePlant(raw) {
  const token = String(raw || "").trim().toLowerCase();
  if (!token) return "";
  if (token === "mill" || token === "sound" || token === "blip") return token;
  const tail = token.split("/").filter(Boolean).pop() || "";
  if (tail === "sound" || tail === "blip" || tail === "mill") return tail;
  if (token === "@0xray/blip") return "blip";
  return tail;
}

function declaredPlant(root) {
  const extra = foundryExtra(root);
  if (typeof extra.plant === "string" && extra.plant.trim()) return extra.plant.trim();
  if (Array.isArray(extra.plant) && extra.plant.length) return String(extra.plant[0]);
  const inventory = readJson(path.join(root, ".xray", "foundry-inventory.json"));
  if (inventory && Array.isArray(inventory.plant) && inventory.plant.length) {
    return String(inventory.plant[0]);
  }
  return "";
}

function declaredRole(root) {
  const config = readJson(path.join(root, ".xray", "config.json")) || {};
  if (typeof config.role === "string" && config.role.trim()) return config.role.trim().toLowerCase();
  const extra = foundryExtra(root);
  if (typeof extra.role === "string" && extra.role.trim()) return extra.role.trim().toLowerCase();
  return "";
}

function pushNames(into, list) {
  if (!Array.isArray(list)) return;
  for (const name of list) {
    if (typeof name !== "string") continue;
    const trimmed = name.trim();
    if (trimmed && !into.includes(trimmed)) into.push(trimmed);
  }
}

function installedPackageRoot(root) {
  const linked = path.join(root, "node_modules", "0xray");
  if (fs.existsSync(path.join(linked, "package.json"))) {
    try {
      return fs.realpathSync(linked);
    } catch {
      return linked;
    }
  }
  const own = readJson(path.join(root, "package.json"));
  if (own && own.name === "0xray") return root;
  return "";
}

/** Skills for one fastened plant. Inventory for that plant, else the mill package. */
function skillsForPlant(root, plant) {
  const kind = normalizePlant(plant) || "mill";
  const inventory = readJson(path.join(root, ".xray", "foundry-inventory.json"));
  const names = [];
  if (inventory) {
    const spec = millPlantProtocol.inventoryFilesForKind(inventory, kind);
    pushNames(names, spec && spec.skills);
  }
  if (names.length) return names;
  const packageRoot = installedPackageRoot(root);
  const declared = normalizePlant(declaredPlant(root));
  const extra = foundryExtra(root);
  const request = declared === kind && Object.keys(extra).length ? extra : { plant: kind };
  try {
    const seats = millPlantProtocol.resolvePlantSeats(root, packageRoot || root, request);
    const seat = seats.find((item) => item.kind === kind);
    if (seat && Array.isArray(seat.skills) && seat.skills.length) return seat.skills.slice();
  } catch {
    /* this folder has no mill package for that plant */
  }
  if (kind === "mill") return millPlantProtocol.BUILTIN_MILL.skills.slice();
  return [];
}

function fastenedPlantSkills(root) {
  return skillsForPlant(root, normalizePlant(declaredPlant(root)) || "mill");
}

function wornVersion(root) {
  const inventory = readJson(path.join(root, ".xray", "foundry-inventory.json"));
  if (inventory && inventory.mill && inventory.mill.version) return String(inventory.mill.version);
  const local = readJson(path.join(root, "node_modules", "0xray", "package.json"));
  if (local && local.version) return String(local.version);
  const own = readJson(path.join(root, "package.json"));
  if (own && own.name === "0xray" && own.version) return String(own.version);
  return "";
}

function seatConfig(root) {
  const role = declaredRole(root);
  const declared = normalizePlant(declaredPlant(root));
  const rolePlant = PLANT_PLANE[role] ? role : "";
  const rolePlane = CARD_PLANES.includes(role) ? role : "";
  const plant = rolePlant || declared;
  if (!plant && !rolePlane) return null;
  const plane = rolePlane || PLANT_PLANE[plant] || "";
  if (!plane) return null;
  return { role, plant, plane, version: wornVersion(root) };
}

function seatLens(root) {
  const seat = seatConfig(root);
  if (!seat) return null;
  const skills = seat.plant ? skillsForPlant(root, seat.plant) : [];
  const worn = seat.plant ? (seat.version ? `${seat.plant} ${seat.version}` : seat.plant) : "";
  return {
    card: seat.plane,
    plane: seat.plane,
    skills: skills.join(", "),
    worn,
    plant: seat.plant,
  };
}

function isGitWorkTree(root) {
  try {
    const inside = execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
    return inside === "true";
  } catch {
    return false;
  }
}

function gogglesDisabled(root) {
  const data = readJson(path.join(root, ".xray", "features.json"));
  return Boolean(data && data.goggles && data.goggles.enabled === false);
}

function suitIsWorn(root) {
  if (!fs.existsSync(path.join(root, ".xray", "features.json"))) return false;
  return fastenedPlantSkills(root).every((name) =>
    fs.existsSync(path.join(root, ".opencode", "skills", name, "SKILL.md")),
  );
}

function nonGitHooksDetail(root) {
  const file = path.join(root, ".cursor", "hooks.json");
  const git = "git hooks skipped (non-git directory)";
  if (!fs.existsSync(file)) return "Cursor hooks not installed; " + git;
  try {
    const legacy = require("./cursor-legacy-hooks.cjs");
    const text = fs.readFileSync(file, "utf8");
    const doc = JSON.parse(legacy.stripJsonComments(text));
    if (!doc || typeof doc !== "object" || Array.isArray(doc) ||
        !doc.hooks || typeof doc.hooks !== "object" || Array.isArray(doc.hooks)) {
      throw new Error("invalid Cursor hooks");
    }
    const installed = Object.values(doc.hooks).some((entries) => Array.isArray(entries) && entries.length > 0);
    if (!installed) return "Cursor hooks not installed (.cursor/hooks.json has no hooks); " + git;
    const check = legacy.checkLegacyCursorHooks(root);
    if (!check.ok) return "Cursor hooks present in .cursor/hooks.json (legacy hooks need attention); " + git;
    return "Cursor hooks installed (.cursor/hooks.json); " + git;
  } catch {
    return "Cursor hooks could not be read from .cursor/hooks.json; " + git;
  }
}

function wearLine(root) {
  if (!suitIsWorn(root)) return "not worn";
  if (!isGitWorkTree(root)) return "worn (" + nonGitHooksDetail(root) + ")";
  return "worn";
}

function packageVersion(packageRoot) {
  const pkg = readJson(path.join(packageRoot, "package.json"));
  return pkg && pkg.version ? String(pkg.version) : "";
}

function freshLine(version) {
  return `Fresh: up to date. package ${version}.`;
}

function seedNotes(root) {
  const dest = path.join(root, ".xray", "state", "NOTES.md");
  if (fs.existsSync(dest)) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, NOTES_SEED);
  return true;
}

function libraryLine(root) {
  const rel = ".agents/skills/record-map/SKILL.md";
  if (root && fs.existsSync(path.join(root, rel))) {
    return `Library: record-map — ${rel}`;
  }
  return "Library: (none yet)";
}

function repertoireLine(root) {
  const packageRoot = path.resolve(__dirname, "..", "..");
  const candidates = [
    path.join(packageRoot, "dist", "integrations", "hooks", "station-hook-runtime.cjs"),
    path.join(packageRoot, "src", "integrations", "hooks", "station-hook-runtime.cjs"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(file)) continue;
      const heat = require(file);
      if (typeof heat.buildRepertoireResume === "function") return heat.buildRepertoireResume(root);
    } catch {
      /* try the next shipped path */
    }
  }
  return "Repertoire: module unresolved";
}

function stationSeed(version, plane, root) {
  return [
    "# Station",
    "",
    "Host: unknown (guided)",
    "Intent: (none yet)",
    "Plan: (none)",
    "Git: n/a",
    freshLine(version),
    repertoireLine(root),
    libraryLine(root),
    "Catalog: node_modules/0xray/SKILLS.md",
    `Plane: ${plane}`,
    "Judgement: start",
    "Payments: off",
    "",
    "Continue this card. Compaction and host change are the same cut. Do not cold-start.",
    "Grok does not inject this file — Read it. OpenCode injects. Do not thicken the Grok exo.",
    "",
  ].join("\n");
}

function restampFresh(text, version) {
  if (!version) return text;
  if (!/^Fresh:.*\bpackage\s+\d+\.\d+\.\d+/m.test(text)) return text;
  return text.replace(/^(Fresh:.*\bpackage\s+)\d+\.\d+\.\d+/m, `$1${version}`);
}

function restampRepertoire(text, root) {
  const line = repertoireLine(root);
  if (!line) return text;
  // A seat-kept station gains a Repertoire row only when it already has one.
  if (/^Repertoire:.*$/m.test(text)) return text.replace(/^Repertoire:.*$/m, line);
  return text;
}

function restampPlane(text, plane, repairDev = false) {
  const existing = /^[ \t]*Plane:([^\r\n]*)/m.exec(text);
  if (existing) {
    const value = existing[1].trim().toLowerCase();
    if (repairDev && plane && ["", "dev", "(none)", "<plane>"].includes(value)) {
      return text.replace(/^[ \t]*Plane:[^\r\n]*/m, () => "Plane: " + plane);
    }
    return text;
  }
  if (!plane) return text;
  if (/^Library:.*$/m.test(text)) return text.replace(/^(Library:.*)$/m, `$1\nPlane: ${plane}`);
  return `${text.replace(/\s*$/, "")}\nPlane: ${plane}\n`;
}

function seedSuitPages(root, packageRoot) {
  replaceStaleDevHold(root);
  const version = packageVersion(packageRoot);
  const lens = seatLens(root);
  const fleetPlane = stationSeatPlane(root);
  const role = declaredRole(root);
  const rolePlane = CARD_PLANES.includes(role) ? role : "";
  const canonical = process.env.XRAY_WEAR_SEAT || !rolePlane ? fleetPlane : "";
  const plane = canonical || (lens && lens.plane ? lens.plane : "dev");
  seedNotes(root);
  const dest = path.join(root, ".xray", "state", "STATION.md");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (!fs.existsSync(dest)) {
    fs.writeFileSync(dest, stationSeed(version, plane, root));
    return { version, plane, seeded: true };
  }
  const held = readJson(path.join(root, ".xray", "state", "goggles-plane.json"));
  const chosenDev = role === "dev" || Boolean(held && held.chosen === true && held.plane === "dev");
  const next = restampRepertoire(
    restampPlane(restampFresh(fs.readFileSync(dest, "utf8"), version), plane, Boolean(canonical) && !chosenDev),
    root,
  );
  if (next !== fs.readFileSync(dest, "utf8")) fs.writeFileSync(dest, next);
  return { version, plane, seeded: false };
}

module.exports = {
  PLANT_PLANE,
  SEAT_PLANE,
  planeForSeat,
  NOTES_SEED,
  normalizePlant,
  fastenedPlantSkills,
  wornVersion,
  seatConfig,
  seatLens,
  isGitWorkTree,
  gogglesDisabled,
  suitIsWorn,
  wearLine,
  nonGitHooksDetail,
  seedSuitPages,
  freshLine,
};
