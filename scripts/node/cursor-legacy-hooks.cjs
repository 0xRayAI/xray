"use strict";
/**
 * Shared recognition of legacy XRAY_AI_PATH= Cursor hooks for wear and validate.
 * Only whole commands that 0xray previously generated are eligible for migration.
 */
const fs = require("fs");
const path = require("path");
const { isDeepStrictEqual } = require("util");

const LEGACY_CURSOR_EVENTS = {
  preToolUse: ["pre-tool-use.js"],
  preCompact: ["pre-compact.js"],
  afterFileEdit: ["after-file-edit.js"],
  beforeShellExecution: ["before-shell-execution.js", "pre-tool-use.js"],
  beforeReadFile: ["before-read-file.js", "pre-tool-use.js"],
};
const CURRENT_CURSOR_SCRIPTS = {
  preToolUse: "pre-tool-use.sh",
  preCompact: "pre-compact.sh",
  afterFileEdit: "after-file-edit.sh",
  beforeShellExecution: "before-shell-execution.sh",
  beforeReadFile: "before-read-file.sh",
};
const GATES = new Set(["preToolUse", "beforeShellExecution", "beforeReadFile"]);

function isObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function stripJsonComments(text) {
  let out = "";
  let i = 0;
  let inString = false;
  let escape = false;
  while (i < text.length) {
    const c = text[i];
    const n = text[i + 1];
    if (inString) {
      out += c;
      if (escape) escape = false;
      else if (c === "\\") escape = true;
      else if (c === '"') inString = false;
      i += 1;
      continue;
    }
    if (c === '"') {
      inString = true;
      out += c;
      i += 1;
      continue;
    }
    if (c === "/" && n === "/") {
      i += 2;
      while (i < text.length && text[i] !== "\n") i += 1;
      out += " ";
      continue;
    }
    if (c === "/" && n === "*") {
      const end = text.indexOf("*/", i + 2);
      if (end < 0) break;
      i = end + 2;
      out += " ";
      continue;
    }
    out += c;
    i += 1;
  }
  return out;
}

function jsonComments(text) {
  const comments = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '"') {
      i += 1;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i += 1;
        i += 1;
      }
    } else if (text[i] === "/" && text[i + 1] === "/") {
      const end = text.indexOf("\n", i);
      const stop = end < 0 ? text.length : end;
      comments.push(text.slice(i, stop));
      i = stop;
    } else if (text[i] === "/" && text[i + 1] === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end < 0 ? text.length : end + 2;
      comments.push(text.slice(i, stop));
      i = stop - 1;
    }
  }
  return comments;
}

function hasLegacyCursorAssignment(command) {
  return typeof command === "string" && /(?:^|[^\w])XRAY_AI_PATH\s*=/.test(command);
}

function isKnownLegacyCursorCommand(event, command, allowSource = false) {
  if (typeof command !== "string" || !Object.prototype.hasOwnProperty.call(LEGACY_CURSOR_EVENTS, event)) return false;
  if (!command.startsWith("XRAY_AI_PATH=")) return false;
  const separator = command.indexOf(" node ");
  if (separator < 0) return false;
  const envValue = command.slice("XRAY_AI_PATH=".length, separator);
  const rawScript = command.slice(separator + " node ".length);
  const defaultRoot = "$" + "{XRAY_AI_PATH:-../xray}";

  let envOk = false;
  if (/^"[^"\\$\x60\r\n]*"$/.test(envValue)) envOk = true;
  else if (/^'[^'\r\n]*'$/.test(envValue)) envOk = true;
  else if (/^[A-Za-z0-9_./:@+-]+$/.test(envValue)) envOk = true;
  else if (envValue === '"' + defaultRoot + '"') envOk = true;
  if (!envOk) return false;

  let script = rawScript;
  let quote = "";
  if (rawScript.length >= 2 && (rawScript[0] === '"' || rawScript[0] === "'") && rawScript.endsWith(rawScript[0])) {
    quote = rawScript[0];
    script = rawScript.slice(1, -1);
  }
  const parts = /^(.+\/)(dist|src)\/integrations\/cursor\/hooks\/([a-z-]+\.js)$/.exec(script);
  if (!parts || !LEGACY_CURSOR_EVENTS[event].includes(parts[3])) return false;
  const prefix = parts[1];
  if (parts[2] === "src") {
    return allowSource && envValue === '"' + defaultRoot + '"' && prefix === defaultRoot + "/" && quote === '"';
  }
  if (prefix === "$" + "{XRAY_AI_PATH}/" || prefix === "$XRAY_AI_PATH/") return quote === '"';
  if (!prefix.endsWith("node_modules/0xray/")) return false;
  if (prefix !== "node_modules/0xray/" && !prefix.endsWith("/node_modules/0xray/")) return false;
  const allowed = quote ? /^[A-Za-z0-9_ .@+:/-]+$/ : /^[A-Za-z0-9_.@+:/-]+$/;
  return allowed.test(prefix);
}

function standardEntryFields(event, entry) {
  return Object.keys(entry).every((key) => {
    if (key === "command") return true;
    return key === "failClosed" && entry.failClosed === true && GATES.has(event);
  });
}

function isKnownLegacyCursorEntry(event, entry, allowSource = false) {
  return isObject(entry) &&
    isKnownLegacyCursorCommand(event, entry.command, allowSource) &&
    standardEntryFields(event, entry);
}

function isCurrentManagedCursorEntry(event, entry) {
  if (!isObject(entry) || typeof entry.command !== "string") return false;
  if (!Object.prototype.hasOwnProperty.call(CURRENT_CURSOR_SCRIPTS, event)) return false;
  const script = CURRENT_CURSOR_SCRIPTS[event];
  const suffix = "node_modules/0xray/dist/integrations/cursor/hooks/" + script;
  const cmd = entry.command;
  const installed =
    cmd === suffix ||
    (cmd.endsWith("/" + suffix) && /^(?:\.\.\/)+$/.test(cmd.slice(0, cmd.length - suffix.length))) ||
    (path.isAbsolute(cmd) && cmd.endsWith("/" + suffix) && /^[A-Za-z0-9_./:@+-]+$/.test(cmd));
  return installed && standardEntryFields(event, entry);
}

function inspectLegacyCursorHooks(doc, allowSource = false) {
  const known = [];
  const modified = [];
  const stale = [];
  if (!isObject(doc) || !isObject(doc.hooks)) return { known, modified, stale };
  for (const [event, entries] of Object.entries(doc.hooks)) {
    if (!Array.isArray(entries)) continue;
    for (const entry of entries) {
      const command = typeof entry === "string" ? entry : isObject(entry) ? entry.command : null;
      if (typeof command !== "string") continue;
      const isKnown = isKnownLegacyCursorEntry(event, entry, allowSource);
      if (isKnown) known.push(event);
      const legacyAssignment = hasLegacyCursorAssignment(command);
      const referencesDist = /node_modules\/0xray\/dist\/integrations\/cursor\/hooks\//.test(command) ||
        /\$\{?XRAY_AI_PATH\}?\/dist\/integrations\/cursor\/hooks\//.test(command);
      if (!isKnown && legacyAssignment && referencesDist) modified.push(event);
      if (legacyAssignment && (isKnown || referencesDist || /integrations\/cursor\/hooks\/|\.cursor\/hooks\/|invoke-probe\.sh/.test(command))) {
        stale.push({ event, known: isKnown });
      }
    }
  }
  return { known, modified, stale };
}

function assertNoModifiedLegacyCursorHooks(doc, hooksPath, allowSource = false) {
  const info = inspectLegacyCursorHooks(doc, allowSource);
  if (info.modified.length > 0) {
    throw new Error(
      "cursor-wear: refusing to edit " + hooksPath + ": user-modified legacy XRAY_AI_PATH= Cursor hook in " +
      [...new Set(info.modified)].join(", ") + ". Wrote nothing.",
    );
  }
  return info;
}

function isSymlink(file) {
  try {
    return fs.lstatSync(file).isSymbolicLink();
  } catch (err) {
    if (err && err.code === "ENOENT") return false;
    throw err;
  }
}

function assertLegacyCursorPathsSafe(targetDir) {
  for (const rel of [".cursor", ".cursor/hooks.json", ".xray", ".xray/state", ".xray/state/cursor-hook-wear", ".xray/state/cursor-hook-wear/hooks.json.legacy-before"]) {
    const file = path.join(targetDir, rel);
    if (isSymlink(file)) {
      throw new Error("cursor-wear: refusing to migrate legacy Cursor hooks through symlink " + file + ". Wrote nothing.");
    }
  }
}

function isManaged(event, entry, allowSource, isDelegate) {
  return isKnownLegacyCursorEntry(event, entry, allowSource) ||
    isCurrentManagedCursorEntry(event, entry) ||
    Boolean(isDelegate && isObject(entry) && typeof entry.command === "string" &&
      standardEntryFields(event, entry) && isDelegate(event, entry.command));
}

function remainingUserContent(doc, allowSource, isDelegate) {
  const result = { ...doc };
  const hooks = Object.create(null);
  for (const [event, entries] of Object.entries(doc.hooks)) {
    if (!Array.isArray(entries)) {
      hooks[event] = entries;
      continue;
    }
    const rest = entries.filter((entry) => !isManaged(event, entry, allowSource, isDelegate));
    if (rest.length === 0 && Object.prototype.hasOwnProperty.call(CURRENT_CURSOR_SCRIPTS, event)) continue;
    hooks[event] = rest;
  }
  result.hooks = hooks;
  return result;
}

/**
 * A changed snapshot may be reused only to migrate known legacy entries.
 * Every other user entry, metadata field, and comment must still match the last wear.
 */
function canMigrateLegacyCursorSnapshot(currentText, writtenText, parse, allowSource = false, isDelegate = null) {
  try {
    const current = parse(currentText);
    const written = parse(writtenText);
    const info = inspectLegacyCursorHooks(current, allowSource);
    if (info.known.length === 0 || info.modified.length > 0) return false;
    if (!isObject(current) || !isObject(written) || !isObject(current.hooks) || !isObject(written.hooks)) return false;

    const currentRest = remainingUserContent(current, allowSource, isDelegate);
    const writtenRest = remainingUserContent(written, allowSource, isDelegate);

    // A file containing only known legacy 0xray entries is safe to replace as a whole.
    const onlyLegacy =
      Object.keys(current).every((key) => key === "hooks" || (key === "version" && current.version === 1)) &&
      Object.keys(currentRest.hooks).length === 0 &&
      jsonComments(currentText).length === 0 &&
      Object.values(current.hooks).every((entries) => Array.isArray(entries));
    if (onlyLegacy) return true;

    if (!isDeepStrictEqual(jsonComments(currentText), jsonComments(writtenText))) return false;
    if (!isDeepStrictEqual(currentRest, writtenRest)) return false;

    // Do not treat removal of a managed event as a legacy-only change.
    for (const [event, entries] of Object.entries(written.hooks)) {
      if (!Array.isArray(entries)) continue;
      if (!entries.some((entry) => isManaged(event, entry, allowSource, isDelegate))) continue;
      const now = current.hooks[event];
      if (!Array.isArray(now) || !now.some((entry) => isManaged(event, entry, allowSource, isDelegate))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

function atomicWriteCursorFile(file, body) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  let mode = 0o644;
  if (fs.existsSync(file)) mode = fs.statSync(file).mode & 0o777;
  const tempDir = fs.mkdtempSync(path.join(dir, ".xray-hook-"));
  const temp = path.join(tempDir, "write");
  try {
    const fd = fs.openSync(temp, "wx", mode);
    try {
      fs.writeFileSync(fd, body);
      fs.fchmodSync(fd, mode);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function checkLegacyCursorHooks(cwd) {
  const file = path.join(cwd, ".cursor", "hooks.json");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if (err && err.code === "ENOENT" && !isSymlink(file)) return { ok: true, detail: "no .cursor/hooks.json" };
    return { ok: false, detail: "cannot read .cursor/hooks.json: " + (err && err.message ? err.message : String(err)) };
  }
  let doc;
  try {
    doc = JSON.parse(stripJsonComments(text));
  } catch {
    if (text.includes("XRAY_AI_PATH") || text.includes("\\u")) {
      return { ok: false, detail: ".cursor/hooks.json is not valid JSON or JSONC; cannot verify Cursor hooks — fix the file and run npx 0xray wear" };
    }
    return { ok: true, detail: "no legacy XRAY_AI_PATH= Cursor hooks" };
  }
  const events = new Set();
  let custom = false;
  if (isObject(doc) && isObject(doc.hooks)) {
    for (const [event, entries] of Object.entries(doc.hooks)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        const command = typeof entry === "string" ? entry : isObject(entry) ? entry.command : null;
        if (!hasLegacyCursorAssignment(command)) continue;
        events.add(event);
        if (!isKnownLegacyCursorEntry(event, entry, true)) custom = true;
      }
    }
  }
  if (events.size === 0) return { ok: true, detail: "no legacy XRAY_AI_PATH= Cursor hooks" };
  return {
    ok: false,
    detail:
      ".cursor/hooks.json contains stale legacy XRAY_AI_PATH= Cursor hooks (" + [...events].join(", ") + ") — " +
      (custom
        ? "review the custom or modified hooks and replace them with relative Cursor hook commands"
        : "run npx 0xray wear to migrate them"),
  };
}

module.exports = {
  stripJsonComments,
  jsonComments,
  isKnownLegacyCursorEntry,
  isCurrentManagedCursorEntry,
  inspectLegacyCursorHooks,
  assertNoModifiedLegacyCursorHooks,
  assertLegacyCursorPathsSafe,
  canMigrateLegacyCursorSnapshot,
  atomicWriteCursorFile,
  checkLegacyCursorHooks,
};
