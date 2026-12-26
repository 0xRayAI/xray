'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const PLANT_URLS = {
  clearing: 'https://clearing.rippel.ai',
  clearingRail: 'https://clearing-production-9968.up.railway.app/',
  suitUi: 'https://website-production-c0da.up.railway.app/suit',
  registryMcp: 'https://registry-production-e2c4.up.railway.app/mcp',
};

const SKILL_DIRS = [
  ['.opencode', 'skills'],
  ['.grok', 'plugins', '0xray', 'skills'],
  ['.hermes', 'plugins', 'xray-hermes', 'skills'],
  ['.openclaw', 'skills'],
  ['src', 'skills'],
  ['skills'],
  ['scripts', 'foundry', 'plant', 'skills'],
  ['node_modules', '@0xray', 'foundry', 'plant', 'skills'],
];

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function packageIdentity(cwd) {
  const pkg = readJson(path.join(cwd, 'package.json'));
  if (!pkg || typeof pkg !== 'object') return null;
  return {
    name: typeof pkg.name === 'string' ? pkg.name : null,
    version: typeof pkg.version === 'string' ? pkg.version : null,
  };
}

function kitIdentity() {
  const pkg = readJson(path.join(__dirname, '..', 'package.json'));
  return {
    name: typeof pkg?.name === 'string' && pkg.name ? pkg.name : '@0xray/grok-bot',
    version: typeof pkg?.version === 'string' ? pkg.version : null,
  };
}

function findSkill(cwd, name) {
  for (const rel of SKILL_DIRS) {
    const file = path.join(cwd, ...rel, name, 'SKILL.md');
    if (fs.existsSync(file)) return file;
  }
  return null;
}

function loadInventory(cwd) {
  return readJson(path.join(cwd, '.xray', 'foundry-inventory.json'));
}

function loadCostume(cwd) {
  const foundry =
    readJson(path.join(cwd, 'foundry.json')) || readJson(path.join(cwd, '.xray', 'foundry.json'));
  return foundry?.costume === true;
}

function millPlantFromInventory(inventory) {
  const skills = inventory?.millPlant?.skills;
  if (!Array.isArray(skills)) return { mill: false, inspect: false };
  return {
    mill: skills.includes('mill'),
    inspect: skills.includes('inspect'),
  };
}

function xrayPackageInstalled(cwd) {
  return isFile(path.join(cwd, 'node_modules', '0xray', 'package.json'));
}

function shellTokens(command) {
  const tokens = [];
  let current = '';
  let quote = '';
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = '';
      else current += ch;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      if (current) {
        tokens.push(current);
        current = '';
      }
      continue;
    }
    current += ch;
  }
  if (current) tokens.push(current);
  return tokens;
}

// ${NAME:-fallback}rest is the path when the variable is unset. A token with no slash is a PATH name (node, npx).
function literalPathToken(token) {
  let value = token;
  const eq = value.indexOf('=');
  if (eq > 0 && value.slice(0, eq).indexOf('/') === -1) value = value.slice(eq + 1);
  const fallback = /^\$\{[A-Za-z_][A-Za-z0-9_]*:-([^}]*)\}(.*)$/.exec(value);
  if (fallback) value = `${fallback[1]}${fallback[2]}`;
  if (value.indexOf('/') === -1) return null;
  // @scope/name is an npm package on PATH, not a file under cwd.
  if (/^@[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value)) return null;
  if (value.indexOf('$') !== -1 || value.indexOf('`') !== -1) return null;
  return value;
}

function commandStrings(node, out) {
  if (Array.isArray(node)) {
    for (const item of node) commandStrings(item, out);
    return;
  }
  if (!node || typeof node !== 'object') return;
  if (typeof node.command === 'string') out.push(node.command);
  if (Array.isArray(node.args)) {
    for (const arg of node.args) {
      if (typeof arg === 'string') out.push(arg);
      else commandStrings(arg, out);
    }
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === 'command' || key === 'args') continue;
    if (value && typeof value === 'object') commandStrings(value, out);
  }
}

function deadHookPaths(cwd) {
  const dir = path.join(cwd, '.grok', 'hooks');
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  const dead = [];
  const seen = new Set();
  const files = names.filter((entry) => entry.endsWith('.json')).sort();
  for (const name of files) {
    const file = path.join(dir, name);
    const json = readJson(file);
    if (!json) continue;
    const commands = [];
    commandStrings(json, commands);
    for (const command of commands) {
      for (const token of shellTokens(command)) {
        const literal = literalPathToken(token);
        if (!literal) continue;
        const resolved = path.resolve(cwd, literal);
        if (fs.existsSync(resolved)) continue;
        const key = `${file}\n${resolved}`;
        if (seen.has(key)) continue;
        seen.add(key);
        dead.push({ file, path: resolved });
      }
    }
  }
  return dead;
}

function repertoirePackage(cwd) {
  const candidates = [
    path.join(cwd, 'node_modules', '@0xray', 'repertoire', 'package.json'),
    path.join(cwd, 'node_modules', '0xray', 'vendor', '@0xray', 'repertoire', 'package.json'),
    path.join(cwd, 'vendor', '@0xray', 'repertoire', 'package.json'),
  ];
  return candidates.find((file) => fs.existsSync(file)) || null;
}

function countRepertoireSignals(file) {
  const data = readJson(file);
  if (Array.isArray(data?.signals)) return data.signals.length;
  if (Array.isArray(data)) return data.length;
  return null;
}

// Match STATION.md: the worn project copy wins over configured and packaged signals.
function probeRepertoire(cwd) {
  const pkgPath = repertoirePackage(cwd);
  if (!pkgPath) {
    return {
      status: 'miss',
      detail: 'repertoire package not found (optional — honest miss)',
    };
  }
  const pkg = readJson(pkgPath) || {};
  const packageFile = path.join(path.dirname(pkgPath), 'data', 'curated_signals.json');
  const packaged = readJson(packageFile);
  const packagedSignals = Array.isArray(packaged?.signals) ? packaged.signals.length : null;
  const projectFile = path.join(cwd, '.xray', 'state', 'repertoire', 'curated_signals.json');
  const features = readJson(path.join(cwd, '.xray', 'features.json'));
  const configured = features?.memory_routing?.config?.signalsPath;
  let signals = packagedSignals;
  let signalsSource = 'package';
  if (fs.existsSync(projectFile)) {
    signals = countRepertoireSignals(projectFile);
    signalsSource = 'project';
  } else if (typeof configured === 'string' && configured) {
    const configuredFile = path.resolve(cwd, configured);
    signals = countRepertoireSignals(configuredFile);
    signalsSource = configuredFile === path.resolve(packageFile) ? 'package' : 'configured';
  }
  return {
    status: 'on',
    name: typeof pkg.name === 'string' ? pkg.name : '@0xray/repertoire',
    version: typeof pkg.version === 'string' ? pkg.version : null,
    signals,
    signalsSource,
    packagedSignals,
  };
}

function probeFoundry(cwd) {
  const file = path.join(cwd, '.xray', 'state', 'foundry.json');
  const data = readJson(file);
  if (!data || typeof data.id !== 'string' || data.id.length === 0) {
    return { present: false, id: null, receiver: null, file: null };
  }
  const receiver = typeof data.receiver === 'string' && data.receiver.length > 0 ? data.receiver : null;
  const listingId = typeof data.listingId === 'string' && data.listingId.length > 0 ? data.listingId : null;
  return { present: true, id: data.id, receiver, listingId, file };
}

function probeRail(cwd) {
  const file = path.join(cwd, '.xray', 'state', 'near-rail.json');
  const data = readJson(file);
  if (!data || typeof data !== 'object') return { pay: {}, cap: {}, escrow: {} };
  return {
    pay: data.pay && typeof data.pay === 'object' ? data.pay : {},
    cap: data.cap && typeof data.cap === 'object' ? data.cap : {},
    escrow: data.escrow && typeof data.escrow === 'object' ? data.escrow : {},
  };
}

function railRow(label, row) {
  if (!row || typeof row.account !== 'string' || !row.account) return `${label}: pending`;
  if (typeof row.contract !== 'string' || !row.contract) return `${label}: pending`;
  if (typeof row.lastTx !== 'string' || !row.lastTx) return `${label}: pending`;
  return `${label}: ${row.account} contract ${row.contract} tx ${row.lastTx}`;
}

function probeNear(cwd) {
  const seats = path.join(cwd, '.xray', 'state', 'seats');
  if (!fs.existsSync(seats)) return { present: false, accountId: null, file: null };
  let names = [];
  try {
    names = fs.readdirSync(seats);
  } catch {
    return { present: false, accountId: null, file: null };
  }
  for (const name of names) {
    const file = path.join(seats, name, 'near', 'account.json');
    const data = readJson(file);
    if (data && typeof data.account_id === 'string' && data.account_id.length > 0) {
      const network = data.network === 'mainnet' ? 'mainnet' : 'testnet';
      return { present: true, accountId: data.account_id, network, file };
    }
  }
  return { present: false, accountId: null, file: null };
}

function probeOws(home) {
  const owsPath = path.join(home, '.ows');
  try {
    return { present: fs.statSync(owsPath).isDirectory(), path: owsPath };
  } catch {
    return { present: false, path: owsPath };
  }
}

// A leading `(example)` marker is unfilled. A mid-line mention is not.
const HOUSE_EXAMPLE_LINE = /^\s*[-*]?\s*\(example\)/;
// Opt out of wallet nags. A mid-line mention is not an opt-out.
const WALLET_OFF_LINE = /^\s*[-*]?\s*(?:scope:\s*)?wallet\s+off\s*$/i;

function scopeFromHouseText(text) {
  const off = text.split(/\r?\n/).some((line) => WALLET_OFF_LINE.test(line));
  return { wallet: off ? 'off' : 'on' };
}

function walletStepsOff(report) {
  return Boolean(report.house && report.house.scope && report.house.scope.wallet === 'off');
}

function walkForHouse(start) {
  let dir = path.resolve(start);
  const root = path.parse(dir).root;
  while (true) {
    const candidate = path.join(dir, 'house', 'HOUSE.md');
    if (fs.existsSync(candidate)) return path.resolve(candidate);
    if (dir === root) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function fileFromHouseEnv(envValue) {
  const resolved = path.resolve(envValue);
  try {
    const st = fs.statSync(resolved);
    if (st.isFile()) return resolved;
    if (st.isDirectory()) {
      const direct = path.join(resolved, 'HOUSE.md');
      if (fs.existsSync(direct)) return path.resolve(direct);
    }
  } catch {
    return null;
  }
  return null;
}

function hasCadence(text) {
  return CADENCE_HEADING.test(text);
}

function watchersDir(houseFile) {
  return path.join(path.dirname(houseFile), 'watchers');
}

function dirExists(dir) {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
}

function newestLogMs(file) {
  if (!isFile(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  let newest = null;
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    STAMP_RE.lastIndex = 0;
    const stamps = trimmed.match(STAMP_RE);
    if (!stamps) continue;
    for (const stamp of stamps) {
      const ms = Date.parse(stamp);
      if (Number.isNaN(ms)) continue;
      if (newest === null || ms > newest) newest = ms;
    }
  }
  if (newest !== null) return newest;
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function staleLogWarning(houseFile, name, now) {
  const file = path.join(watchersDir(houseFile), name);
  if (!isFile(file)) return `${name} is missing (${file})`;
  const newest = newestLogMs(file);
  if (newest === null) return `${name} is missing (${file})`;
  if (now - newest > STALE_LOG_MS) return `${name} is older than 2h (${file})`;
  return null;
}

function activityLogFile(cwd, houseFile, env) {
  const raw = env && typeof env.BURST_ACTIVITY === 'string' ? env.BURST_ACTIVITY.trim() : '';
  if (raw) return path.resolve(cwd, raw);
  return path.join(path.dirname(houseFile), 'fleet', 'activity.jsonl');
}

function activityWarning(file) {
  if (!isFile(file)) return `activity log is missing (${file})`;
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return `activity log is missing (${file})`;
  }
  const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) return `activity log has no JSON line (${file})`;
  const last = lines[lines.length - 1];
  let parsed;
  try {
    parsed = JSON.parse(last);
  } catch {
    return `activity log last line is not JSON (${file})`;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return `activity log last line is not JSON (${file})`;
  }
  for (const key of ACTIVITY_KEYS) {
    if (typeof parsed[key] !== 'string' || parsed[key].trim() === '') {
      return `activity log last line needs t_ct, kind, action, and seat (${file})`;
    }
  }
  return null;
}

function codexFacts(json) {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const terms = json.terms;
  if (!terms || typeof terms !== 'object' || Array.isArray(terms)) return null;
  return {
    count: Object.keys(terms).length,
    lastUpdated: typeof json.lastUpdated === 'string' ? json.lastUpdated : '',
  };
}

function readCodexAt(root) {
  const suitPath = path.join(root, '.xray', 'codex.json');
  const installedPath = path.join(root, 'node_modules', '0xray', '.xray', 'codex.json');
  return {
    suit: isFile(suitPath) ? readJson(suitPath) : null,
    installed: isFile(installedPath) ? readJson(installedPath) : null,
    suitFound: isFile(suitPath),
    installedFound: isFile(installedPath),
  };
}

function codexWarning(cwd, houseFile) {
  const roots = [path.resolve(cwd)];
  const houseDir = path.dirname(houseFile);
  if (path.basename(houseDir) === 'house') {
    const parent = path.resolve(path.dirname(houseDir));
    if (!roots.includes(parent)) roots.push(parent);
  }
  let suit = null;
  let installed = null;
  let suitFound = false;
  let installedFound = false;
  for (const root of roots) {
    const found = readCodexAt(root);
    if (!suitFound && found.suitFound) {
      suitFound = true;
      suit = found.suit;
    }
    if (!installedFound && found.installedFound) {
      installedFound = true;
      installed = found.installed;
    }
  }
  if (!installedFound) return null;
  const installedFacts = codexFacts(installed);
  const installedLabel = installedFacts
    ? `${installedFacts.count} terms (${installedFacts.lastUpdated || 'no lastUpdated'})`
    : 'unreadable';
  if (!suitFound) {
    return `suit .xray/codex.json is missing; node_modules/0xray has ${installedLabel}`;
  }
  const suitFacts = codexFacts(suit);
  if (!suitFacts || !installedFacts) {
    return 'suit codex could not be compared with node_modules/0xray';
  }
  if (suitFacts.count !== installedFacts.count || suitFacts.lastUpdated !== installedFacts.lastUpdated) {
    const suitLabel = `${suitFacts.count} terms (${suitFacts.lastUpdated || 'no lastUpdated'})`;
    return `suit codex has ${suitLabel}; node_modules/0xray has ${installedLabel}`;
  }
  return null;
}

function readProfile(cwd, env) {
  const candidates = [];
  if (env && typeof env.GROK_BOT_PROFILE === 'string' && env.GROK_BOT_PROFILE.trim()) {
    candidates.push(env.GROK_BOT_PROFILE.trim());
  }
  candidates.push(path.join(cwd, 'profile.json'));
  for (const file of candidates) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (data && typeof data === 'object') return data;
    } catch {
      /* absent or unreadable */
    }
  }
  return null;
}

function ownerNameWarning(text) {
  let section = '';
  for (const part of String(text || '').split(/(?:^|\n)##\s+/)) {
    if (part.startsWith('Owner')) {
      section = part;
      break;
    }
  }
  if (/^name:\s*\S/m.test(section)) return null;
  return 'HOUSE.md has no name: under ## Owner';
}

const CT_STAMP = /(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2})/;

function chicagoMs(stamp) {
  const m = CT_STAMP.exec(stamp || '');
  if (!m) return null;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  const parts = {};
  for (const p of new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(wall))) {
    parts[p.type] = p.value;
  }
  const seen = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return wall + (wall - seen);
}

function workingWarnings(card, notesFile, now) {
  if (!/^Working:/m.test(card)) return ['STATION.md has no Working: line'];
  const working = /^Working:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/m.exec(card);
  if (!working) return [];
  const warnings = [];
  let newest = '';
  if (fs.existsSync(notesFile)) {
    for (const m of fs.readFileSync(notesFile, 'utf8').matchAll(/^##\s+(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/gm)) {
      if (m[1] > newest) newest = m[1];
    }
  }
  if (newest > working[1]) warnings.push('STATION.md Working: is older than the newest NOTES entry; run the station way-out');
  const at = chicagoMs(working[1]);
  if (at !== null && now - at > STALE_LOG_MS) {
    warnings.push('STATION.md Working: is older than 2h; a turn skipped station');
  }
  return warnings;
}

function stationBootWarnings(cwd, env, now = Date.now()) {
  const warnings = [];
  const profile = readProfile(cwd, env);
  if (profile) {
    const title = typeof profile.title === 'string' ? profile.title : '';
    const description = typeof profile.description === 'string' ? profile.description.trim() : '';
    if (!title.includes('Run the station skill first')) {
      warnings.push('profile.json title lacks the station hook');
    }
    if (!description.startsWith('BOOT:')) {
      warnings.push('profile.json description does not open with the BOOT line');
    }
  }
  const station = path.join(cwd, '.xray', 'state', 'STATION.md');
  const notes = path.join(cwd, '.xray', 'state', 'NOTES.md');
  if (!fs.existsSync(station)) return warnings;
  if (fs.existsSync(notes) && fs.statSync(station).mtimeMs < fs.statSync(notes).mtimeMs) {
    warnings.push('STATION.md is older than NOTES.md');
  }
  const card = fs.readFileSync(station, 'utf8');
  if (!/^Skills:/m.test(card)) warnings.push('STATION.md has no Skills: line');
  if (!/^Keys:/m.test(card)) warnings.push('STATION.md has no Keys: line');
  return warnings.concat(workingWarnings(card, notes, now));
}

function cadenceWarnings(houseFile, text, cwd, env, now) {
  const warnings = [];
  if (!hasCadence(text)) {
    if (dirExists(watchersDir(houseFile))) {
      warnings.push('HOUSE.md has no Cadence section; grok-bot house init --migrate');
    }
    return warnings;
  }
  for (const name of WATCHER_LOGS) {
    const warning = staleLogWarning(houseFile, name, now);
    if (warning) warnings.push(warning);
  }
  const activity = activityWarning(activityLogFile(cwd, houseFile, env));
  if (activity) warnings.push(activity);
  const codex = codexWarning(cwd, houseFile);
  if (codex) warnings.push(codex);
  return warnings;
}

const HOUSE_NOT_ENABLED = 'house is not enabled here';

function houseOffReport(extra) {
  return {
    status: 'warn',
    file: null,
    via: null,
    enabled: false,
    detail: HOUSE_NOT_ENABLED,
    warnings: [],
    ...extra,
  };
}

function housePackFileWarnings(houseFile) {
  const dir = path.dirname(houseFile);
  const warnings = [];
  for (const name of ['CADENCE.md', 'OP-PROC.md']) {
    if (!isFile(path.join(dir, name))) {
      warnings.push(`house/${name} is missing; grok-bot house init --migrate`);
    }
  }
  return warnings;
}

function inspectHouseFile(file, via, ctx = {}) {
  const cwd = ctx.cwd || path.dirname(file);
  const env = ctx.env || {};
  const now = typeof ctx.now === 'number' ? ctx.now : Date.now();
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return houseOffReport();
  }
  const warnings = cadenceWarnings(file, text, cwd, env, now).concat(stationBootWarnings(cwd, env, now)).concat(housePackFileWarnings(file));
  const ownerName = ownerNameWarning(text);
  if (ownerName) warnings.push(ownerName);
  const exampleSibling = path.join(path.dirname(file), 'EXAMPLE.md');
  const scope = scopeFromHouseText(text);
  if (fs.existsSync(exampleSibling)) {
    return {
      status: 'fail',
      file,
      via,
      enabled: true,
      detail: 'house/EXAMPLE.md exists — delete it',
      scope,
      warnings,
    };
  }
  const unfilled = text.split(/\r?\n/).filter((line) => HOUSE_EXAMPLE_LINE.test(line));
  if (unfilled.length > 0) {
    return {
      status: 'fail',
      file,
      via,
      enabled: true,
      detail: 'HOUSE.md still has unfilled example lines',
      unfilled: unfilled.length,
      scope,
      warnings,
    };
  }
  return { status: 'pass', file, via, enabled: true, detail: file, scope, warnings };
}

function probeHouse(cwd, env) {
  const raw = env && typeof env.GROK_BOT_HOUSE === 'string' ? env.GROK_BOT_HOUSE.trim() : '';
  if (raw) {
    const file = fileFromHouseEnv(raw);
    if (!file) {
      return houseOffReport({ missing: path.resolve(raw) });
    }
    return inspectHouseFile(file, 'GROK_BOT_HOUSE', { cwd, env });
  }
  const walked = walkForHouse(cwd);
  if (!walked) {
    return houseOffReport();
  }
  return inspectHouseFile(walked, 'walk-up', { cwd, env });
}

function isFile(file) {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function houseTemplateNames(srcDir) {
  const names = [];
  const walk = (dir, prefix) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      if (entry.name === 'EXAMPLE.md') continue;
      const rel = prefix ? path.join(prefix, entry.name) : entry.name;
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), rel);
        continue;
      }
      if (entry.isFile()) names.push(rel);
    }
  };
  walk(srcDir, '');
  for (const name of Object.keys(RUNTIME_STARTERS)) {
    if (!names.includes(name)) names.push(name);
  }
  names.sort((a, b) => a.localeCompare(b));
  return names;
}

// Watcher logs are written at init time, not shipped: the repo rejects committed *.log files.
const RUNTIME_STARTERS = {
  [path.join('watchers', 'review-sent.log')]:
    '# review-sent.log — one line per routed review. Format: <UTC time> <repo>#<PR> sha=<sha> action=first-review|recheck|relook to=<seat>\n'
    + '# The reviewer appends the line. A repeat of the same PR + SHA + action does nothing.\n',
  [path.join('watchers', 'stall-sweep.log')]:
    '# stall-sweep.log — one line per nudge (item + time). Never nudge the same item twice in one day.\n'
    + '# A sweep that finds nothing writes one quiet line and sends nothing.\n'
    + '# Example quiet line: 2026-10-09T14:09:00Z quiet\n',
};

function copyMissingHouseFile(srcDir, destDir, name) {
  const dest = path.join(destDir, name);
  if (fs.existsSync(dest)) return { dest, copied: false };
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const src = path.join(srcDir, name);
  if (!fs.existsSync(src) && Object.prototype.hasOwnProperty.call(RUNTIME_STARTERS, name)) {
    fs.writeFileSync(dest, RUNTIME_STARTERS[name]);
  } else {
    fs.copyFileSync(src, dest);
  }
  return { dest, copied: true };
}

const CADENCE_HEADING = /^## Cadence\s*$/m;
const STALE_LOG_MS = 2 * 60 * 60 * 1000;
const WATCHER_LOGS = ['review-sent.log', 'stall-sweep.log'];
const ACTIVITY_KEYS = ['t_ct', 'kind', 'action', 'seat'];
const STAMP_RE = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})/g;

function templateCadenceBlock(srcDir) {
  const file = path.join(srcDir, 'HOUSE.md');
  if (!isFile(file)) return null;
  const text = fs.readFileSync(file, 'utf8');
  const match = text.match(/^## Cadence\r?\n[\s\S]*?(?=^## )/m);
  if (!match) return null;
  return `${match[0].replace(/\s+$/, '')}\n`;
}

function appendCadenceBlock(destHouse, block) {
  if (!block || !isFile(destHouse)) return false;
  const text = fs.readFileSync(destHouse, 'utf8');
  if (CADENCE_HEADING.test(text)) return false;
  const sep = text.endsWith('\n') ? '\n' : '\n\n';
  fs.writeFileSync(destHouse, `${text}${sep}${block}`);
  return true;
}

function startedFolderPhrase(copied, destDir, folder) {
  const rels = copied
    .map((file) => path.relative(destDir, file))
    .filter((rel) => rel === folder || rel.startsWith(`${folder}${path.sep}`) || rel.startsWith(`${folder}/`));
  if (rels.length === 0) return null;
  return `started ${rels.join(', ')}`;
}

// ISO-8601 with the box's numeric offset (activity.schema.json t_ct).
function localStamp(ms) {
  const d = new Date(ms);
  const pad = (n) => String(Math.abs(n)).padStart(2, '0');
  const off = -d.getTimezoneOffset();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
    + `${off < 0 ? '-' : '+'}${pad(Math.trunc(off / 60))}:${pad(off % 60)}`;
}

// A new house starts its activity log with one line, so doctor has a JSON line to read (#1053).
function seedActivity(file, now) {
  if (!isFile(file) || fs.readFileSync(file, 'utf8').trim() !== '') return;
  const line = { t_ct: localStamp(typeof now === 'number' ? now : Date.now()), seat: 'house', kind: 'watcher', action: 'start', tag: 'house-init' };
  fs.writeFileSync(file, `${JSON.stringify(line)}\n`);
}

// Suit v5: every initialized house gets the default CI workflow at the seat root.
// Existing workflows are never overwritten.
function installSuitWorkflow(seatRoot, destDir) {
  const src = path.join(destDir, 'exo', 'ci.yml');
  if (!isFile(src)) return null;
  const dest = path.join(seatRoot, '.github', 'workflows', 'exo-suit.yml');
  for (const p of [path.join(seatRoot, '.github'), path.dirname(dest), dest]) {
    let st = null;
    try { st = fs.lstatSync(p); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    if (st && st.isSymbolicLink()) throw new Error('refusing to install suit CI through a symlink: ' + p);
    if (p === dest && st) return null;
  }
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.copyFileSync(src, dest, fs.constants.COPYFILE_EXCL);
  return dest;
}

function legacyBoardPath(seatRoot) {
  return path.join(seatRoot, 'ops', 'WAVEBOARD.md');
}

function initHouse(opts = {}) {
  const seatRoot = path.resolve(opts.dir || opts.cwd || process.cwd());
  const kitRoot = opts.kitRoot || path.resolve(__dirname, '..');
  const srcDir = path.join(kitRoot, 'templates', 'house');
  const destDir = path.join(seatRoot, 'house');
  if (!fs.existsSync(srcDir)) {
    return { ok: false, code: 1, message: `templates/house is missing (${srcDir})` };
  }
  const names = houseTemplateNames(srcDir);
  if (opts.migrate) return migrateHouse({ seatRoot, srcDir, destDir, names, now: opts.now });
  const conflicts = [];
  for (const name of names) {
    const dest = path.join(destDir, name);
    if (fs.existsSync(dest)) conflicts.push(dest);
  }
  if (conflicts.length > 0) {
    return {
      ok: false,
      code: 1,
      message: `refusing to overwrite existing house files: ${conflicts.join(', ')}`,
    };
  }
  fs.mkdirSync(destDir, { recursive: true });
  const files = [];
  for (const name of names) {
    const result = copyMissingHouseFile(srcDir, destDir, name);
    if (result.copied) files.push(result.dest);
  }
  seedActivity(path.join(destDir, 'fleet', 'activity.jsonl'), opts.now);
  installSuitWorkflow(seatRoot, destDir);
  return {
    ok: true,
    code: 0,
    destDir,
    files,
    moved: null,
    message: `copied templates/house to ${destDir}`,
  };
}

function boardSurface(env = {}) {
  const live = String(env.LIVE_URL == null ? '' : env.LIVE_URL).trim();
  if (!live) return { board: 'waveboard', read: 'house/WAVEBOARD.md' };
  return { board: 'bifrost', read: 'GET /cards' };
}

function migrateHouse({ seatRoot, srcDir, destDir, names, now }) {
  const legacy = legacyBoardPath(seatRoot);
  const destBoard = path.join(destDir, 'WAVEBOARD.md');
  if (fs.existsSync(legacy) && !isFile(legacy)) {
    return { ok: false, code: 1, message: `refusing to migrate: ${legacy} is not a file` };
  }
  const legacyIsFile = isFile(legacy);
  if (legacyIsFile && isFile(destBoard)) {
    const templateBoard = path.join(srcDir, 'WAVEBOARD.md');
    const templateText = isFile(templateBoard) ? fs.readFileSync(templateBoard, 'utf8') : null;
    const destText = fs.readFileSync(destBoard, 'utf8');
    if (templateText === null || destText !== templateText) {
      return {
        ok: false,
        code: 1,
        message: `refusing to overwrite ${destBoard} with ${legacy}`,
      };
    }
  }
  fs.mkdirSync(destDir, { recursive: true });
  let moved = null;
  if (legacyIsFile) {
    fs.copyFileSync(legacy, destBoard);
    fs.unlinkSync(legacy);
    moved = destBoard;
  }
  const copied = [];
  const skipped = [];
  for (const name of names) {
    if (name === 'WAVEBOARD.md' && moved) continue;
    const result = copyMissingHouseFile(srcDir, destDir, name);
    if (result.copied) copied.push(result.dest);
    else skipped.push(result.dest);
  }
  const destHouse = path.join(destDir, 'HOUSE.md');
  const addedCadence = appendCadenceBlock(destHouse, templateCadenceBlock(srcDir));
  const attention = path.join(destDir, 'ATTENTION_STATE.md');
  const parts = [];
  if (moved) parts.push(`moved ${legacy} to ${destBoard}`);
  else parts.push('no ops/WAVEBOARD.md to move');
  if (copied.includes(attention)) parts.push(`started ${attention}`);
  if (addedCadence) parts.push(`added Cadence section to ${destHouse}`);
  const watchersPhrase = startedFolderPhrase(copied, destDir, 'watchers');
  if (watchersPhrase) parts.push(watchersPhrase);
  const fleetPhrase = startedFolderPhrase(copied, destDir, 'fleet');
  if (fleetPhrase) parts.push(fleetPhrase);
  seedActivity(path.join(destDir, 'fleet', 'activity.jsonl'), now);
  installSuitWorkflow(seatRoot, destDir);
  if (copied.length > 0) parts.push(`copied templates/house to ${destDir}`);
  else if (!moved && !addedCadence) parts.push(`left existing house files in ${destDir}`);
  return {
    ok: true,
    code: 0,
    destDir,
    files: moved ? [moved, ...copied] : copied,
    moved,
    skipped,
    message: parts.join('; '),
  };
}

function nextSteps(report) {
  const steps = [];
  if (report.plant.houseOnly) {
    // Before seats are suited the fleet stops short of pay, hangar shops, and Groover (#1051).
    steps.push('Seats: each seat fastens mill+inspect in its own chat (fasten-suit-per-agent); run doctor there');
    return steps;
  }
  if (report.goggles && report.goggles.status === 'off') {
    if (report.goggles.detail === 'goggles organ missing') {
      steps.push('Restore the goggles organ. The suit keeps the lens.');
    } else {
      steps.push('Turn goggles on. The suit keeps the lens.');
    }
  }
  const installStep = 'npm i 0xray && npx 0xray validate';
  if (!report.plant.installed) steps.push(installStep);
  const millReady = report.plant.mill && report.plant.inspect;
  if (!millReady) {
    steps.push('Fasten mill+inspect: npm i 0xray && npx 0xray wear');
    steps.push('Prove plant: npx 0xray validate (expect plant: mill + inspect fastened)');
  } else if (report.plant.ok) {
    steps.push('Prove again later: npx 0xray validate');
  } else if (report.plant.deadHooks.length > 0) {
    for (const dead of report.plant.deadHooks) {
      steps.push(`Repair dead hook ${dead.file}: ${dead.path} is missing`);
    }
  } else if (report.plant.installed) {
    steps.push(installStep);
  }
  if (!walletStepsOff(report)) {
    steps.push('Hangar shops: npx groover-hangar (extract / witness / pin)');
    steps.push(
      `Clearing: ${PLANT_URLS.clearing} (also ${PLANT_URLS.clearingRail}) — unpaid GET returns 402; pay USDC on Base via local Open Wallet (${report.ows.path})`,
    );
    steps.push(
      'Signer is ZigZag (approved=true). Hosted /sign may be 410. Product MCP name is clearing — never xray-clearing. Do not mill-plant Clearing into this 0xRay suit.',
    );
    if (!report.ows.present) {
      steps.push(`OWS missing: create a wallet at ${report.ows.path}, then retry a 402 shop`);
    }
  }
  steps.push(
    `Identity (optional DID): Groover register → mint → pin. Suit UI: ${PLANT_URLS.suitUi} · registry: ${PLANT_URLS.registryMcp}`,
  );
  return steps;
}


function gogglesEnabled(cwd) {
  const data = readJson(path.join(cwd, '.xray', 'features.json'));
  if (!data || !data.goggles) return true;
  return data.goggles.enabled !== false;
}

function gogglesOrganPresent(cwd) {
  const candidates = [
    path.join(cwd, 'src', 'integrations', 'hooks', 'goggles-pipeline.mjs'),
    path.join(cwd, 'node_modules', '0xray', 'dist', 'integrations', 'hooks', 'goggles-pipeline.mjs'),
    path.join(cwd, 'node_modules', '0xray', 'src', 'integrations', 'hooks', 'goggles-pipeline.mjs'),
  ];
  return candidates.some((file) => fs.existsSync(file));
}

function probeGoggles(cwd, inventoryPresent) {
  if (!inventoryPresent) return { status: 'skip', detail: 'suit off' };
  if (!gogglesEnabled(cwd)) return { status: 'off', detail: 'goggles.enabled is false' };
  if (!gogglesOrganPresent(cwd)) return { status: 'off', detail: 'goggles organ missing' };
  return { status: 'on', detail: 'goggles on' };
}

function bridgeFiles(cwd, home) {
  return [
    path.join(cwd, '.mcp.json'),
    path.join(cwd, '.grok', 'plugins', '0xray', '.mcp.json'),
    path.join(cwd, '.cursor', 'mcp.json'),
    path.join(home, '.grok', 'plugins', '0xray', '.mcp.json'),
    path.join(home, '.hermes', 'plugins', 'xray-hermes', '.mcp.json'),
  ];
}

function pinnedRoots(data) {
  const servers = data && data.mcpServers;
  if (!servers || typeof servers !== 'object') return [];
  const roots = [];
  for (const server of Object.values(servers)) {
    const pin = server && server.env && server.env.XRAY_ROOT;
    if (typeof pin === 'string' && pin.trim()) roots.push(path.resolve(pin));
  }
  return roots;
}

function probeBridges(cwd, home) {
  const here = path.resolve(cwd);
  const hits = [];
  const seen = new Set();
  for (const file of bridgeFiles(cwd, home)) {
    const data = readJson(file);
    if (!data) continue;
    for (const root of pinnedRoots(data)) {
      if (root === here) continue;
      const key = JSON.stringify([file, root]);
      if (seen.has(key)) continue;
      seen.add(key);
      hits.push({ file, root });
    }
  }
  if (hits.length === 0) return { status: 'ok', hits: [] };
  return {
    status: 'warn',
    hits,
    detail: hits.map((hit) => `${hit.file} -> ${hit.root}`).join('; '),
  };
}

function owsRoot(cwd, env, explicit) {
  if (explicit) return explicit;
  const named = String((env && env.OWS_HOME) || '').trim();
  if (named) return named;
  return cwd;
}

function diagnoseSeat(opts = {}) {
  const cwd = path.resolve(opts.cwd || process.cwd());
  const env = opts.env || process.env;
  const home = opts.home || os.homedir();
  const walletHome = owsRoot(cwd, env, opts.home);
  const seat = packageIdentity(cwd);
  const kit = kitIdentity();
  const xray = packageIdentity(path.join(cwd, 'node_modules', '0xray'));
  const millFile = findSkill(cwd, 'mill');
  const inspectFile = findSkill(cwd, 'inspect');
  const inventory = loadInventory(cwd);
  const fromInventory = millPlantFromInventory(inventory);
  const mill = Boolean(millFile) || fromInventory.mill;
  const inspect = Boolean(inspectFile) || fromInventory.inspect;
  const installed = xrayPackageInstalled(cwd);
  const deadHooks = deadHookPaths(cwd);
  const inventoryPresent = Boolean(inventory);
  const goggles = probeGoggles(cwd, inventoryPresent);
  const plantOk = Boolean(seat) && mill && inspect && installed && deadHooks.length === 0 && goggles.status !== 'off';
  const house = probeHouse(cwd, env);
  const bridges = probeBridges(cwd, home);
  // A house folder with no seat in it yet (no package.json, no 0xray, no suit) is the fleet stage, not a failed seat.
  const houseOnly = house.enabled === true && !seat && !installed && !inventoryPresent && !mill && !inspect;
  const report = {
    ok: (plantOk || houseOnly) && house.status !== 'fail',
    cwd,
    seat,
    kit,
    xray,
    plant: {
      ok: plantOk,
      houseOnly,
      installed,
      deadHooks,
      mill,
      inspect,
      millFile,
      inspectFile,
      suit: typeof inventory?.suit === 'string' ? inventory.suit : null,
      dna: typeof inventory?.dna === 'string' ? inventory.dna : null,
      costume: loadCostume(cwd),
      inventoryPresent,
    },
    goggles,
    repertoire: probeRepertoire(cwd),
    ows: probeOws(walletHome),
    near: probeNear(cwd),
    foundry: probeFoundry(cwd),
    rail: probeRail(cwd),
    house,
    bridges,
    board: boardSurface(env),
    urls: PLANT_URLS,
    next: [],
  };
  report.next = nextSteps(report);
  return report;
}

function plantLine(report) {
  if (report.plant.ok) return 'Plant: PASS — mill+inspect fastened';
  if (report.plant.houseOnly) return 'Plant: PASS — house only; no seat suited here yet';
  const parts = [];
  if (!report.plant.mill || !report.plant.inspect) parts.push('mill+inspect not fastened');
  if (!report.plant.installed) parts.push('missing node_modules/0xray/package.json');
  for (const dead of report.plant.deadHooks) {
    parts.push(`${dead.file} missing ${dead.path}`);
  }
  if (report.goggles && report.goggles.status === 'off') parts.push(report.goggles.detail);
  if (parts.length === 0) parts.push('mill+inspect not fastened');
  return `Plant: FAIL — ${parts.join('; ')}`;
}

function doctorBanner(report) {
  const kit = report.kit || {};
  const kitName = kit.name || '@0xray/grok-bot';
  const kitLabel = kit.version ? `${kitName}@${kit.version}` : kitName;
  const xray = report.xray;
  const xrayLabel = xray && xray.name && xray.version ? `${xray.name}@${xray.version}` : '0xray not installed';
  return `${kitLabel} doctor — ${xrayLabel} — seat plant check`;
}

function pushPlantDetail(lines, report) {
  lines.push(`  mill: ${report.plant.mill ? 'yes' : 'miss'}${report.plant.millFile ? ` (${report.plant.millFile})` : ''}`);
  lines.push(
    `  inspect: ${report.plant.inspect ? 'yes' : 'miss'}${report.plant.inspectFile ? ` (${report.plant.inspectFile})` : ''}`,
  );
  if (report.plant.inventoryPresent) {
    lines.push(`  inventory: ${report.plant.suit || 'present'}${report.plant.dna ? ` dna=${report.plant.dna}` : ''}`);
  } else {
    lines.push('  inventory: miss (.xray/foundry-inventory.json)');
  }
  lines.push(`  costume: ${report.plant.costume ? 'true (do not dump 45 skills)' : 'false'}`);
}

function nearStatusFromReport(report) {
  const account = report.near && report.near.present && report.near.accountId ? report.near.accountId : 'pending';
  const foundryId = report.foundry && report.foundry.present && report.foundry.id ? report.foundry.id : 'pending';
  const listing = report.foundry && report.foundry.listingId ? report.foundry.listingId : 'pending';
  const rail = report.rail || {};
  return [
    `NEAR account: ${account}`,
    `Foundry: ${foundryId}`,
    `Listing: ${listing}`,
    railRow('Pay', rail.pay),
    railRow('Cap', rail.cap),
    railRow('Escrow', rail.escrow),
    '',
  ].join('\n');
}

function nearStatusBlock(cwd) {
  const report = {
    near: probeNear(cwd),
    foundry: probeFoundry(cwd),
    rail: probeRail(cwd),
  };
  const head = nearStatusFromReport(report);
  const { applyLivePending, formatNearSummary, loadNearSummary } = require('./near-summary.cjs');
  const stored = loadNearSummary(cwd);
  if (!stored) return `${head}Receipt: pending\n`;
  return `${head}${formatNearSummary(applyLivePending(stored, report))}`;
}

function formatDoctor(report) {
  const lines = [];
  lines.push(doctorBanner(report));
  lines.push('');
  if (!report.seat) {
    lines.push(`Project: not a project (no package.json) @ ${report.cwd}`);
  } else {
    const label = [report.seat.name, report.seat.version].filter(Boolean).join('@') || 'unnamed';
    lines.push(`Project: ${label}`);
    lines.push(`Root: ${report.cwd}`);
  }
  lines.push('');
  lines.push(plantLine(report));
  if (!report.plant.houseOnly) pushPlantDetail(lines, report);
  if (report.goggles && report.goggles.status === 'on') lines.push('Goggles: on');
  else if (report.goggles && report.goggles.status === 'off') lines.push(`Goggles: FAIL — ${report.goggles.detail}`);
  lines.push('');
  if (report.repertoire.status === 'on') {
    let sig = report.repertoire.signals == null ? '' : ` — ${report.repertoire.signals} signals`;
    const source = report.repertoire.signalsSource;
    if (source === 'project' || source === 'configured') {
      const where = source === 'project' ? '.xray/state/repertoire/curated_signals.json' : 'configured signals file';
      const packaged = report.repertoire.packagedSignals;
      if (!sig) sig = ' — signals unavailable';
      sig += ' (' + where;
      if (packaged != null) sig += '; ' + packaged + ' packaged signals';
      sig += ')';
    } else if (sig && source === 'package') {
      sig += ' (packaged)';
    }
    lines.push(
      `Repertoire: on — ${report.repertoire.name}@${report.repertoire.version || '?'}${sig}`,
    );
  } else {
    lines.push(`Repertoire: miss — ${report.repertoire.detail}`);
  }
  if (report.bridges && report.bridges.status === 'warn') {
    const detail = Array.isArray(report.bridges.hits) && report.bridges.hits.length > 0
      ? [...new Set(report.bridges.hits.map((hit) => hit.file + ' -> ' + hit.root))].join('; ')
      : report.bridges.detail;
    lines.push('Bridges: WARN — points outside this folder: ' + detail);
  } else if (report.bridges) {
    lines.push('Bridges: ok');
  }
  if (report.plant.houseOnly) {
    lines.push('OWS pay: not checked — house only (pay is opt-in, per seat)');
  } else if (walletStepsOff(report)) {
    lines.push('OWS pay: skipped — house Scope wallet off');
  } else {
    lines.push(
      report.ows.present
        ? `OWS pay: yes — ${report.ows.path}`
        : `OWS pay: miss — ${report.ows.path} (hangar shops return 402 until paid)`,
    );
  }
  if (report.near) {
    lines.push(
      report.near.present
        ? `NEAR: ${report.near.accountId} (${report.near.network === 'mainnet' ? 'mainnet' : 'testnet'})`
        : 'NEAR: miss — near-seat has not recorded an account',
    );
  }
  if (report.foundry) {
    lines.push(
      report.foundry.present
        ? `Foundry: ${report.foundry.id} — receiver ${report.foundry.receiver || 'miss'}`
        : 'Foundry: miss — create has not recorded a foundry',
    );
    if (report.foundry.present && report.foundry.listingId) {
      lines.push(`Hangar: ${report.foundry.listingId}`);
    }
    lines.push((report.cwd ? nearStatusBlock(report.cwd) : nearStatusFromReport(report)).trimEnd());
  }
  if (report.house) {
    let label = 'WARN';
    if (report.house.status === 'pass') label = 'PASS';
    else if (report.house.status === 'fail') label = 'FAIL';
    const spoken = report.house.status === 'pass' ? 'house on' : report.house.detail;
    if (report.house.file && report.house.via) {
      const tail = report.house.status === 'fail' ? ` — ${report.house.detail}` : '';
      const lead = report.house.status === 'fail' ? '' : `${spoken} — `;
      lines.push(`House: ${label} — ${lead}${report.house.file} (via ${report.house.via})${tail}`);
    } else {
      lines.push(`House: ${label} — ${spoken}`);
    }
    if (Array.isArray(report.house.warnings)) {
      for (const warning of report.house.warnings) {
        lines.push(`House: WARN — ${warning}`);
      }
    }
  }
  const houseOff = !report.house || report.house.enabled !== true;
  if (!houseOff && report.board && report.board.read) lines.push(`Board: ${report.board.read}`);
  lines.push('');
  lines.push('Next');
  report.next.forEach((step, i) => {
    lines.push(`  ${i + 1}. ${step}`);
  });
  lines.push('');
  return `${lines.join('\n')}`;
}

function parseDoctorArgs(argv) {
  const out = { command: null, cwd: null, home: null, dir: null, json: false, printLlms: false, migrate: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === 'doctor' || arg === 'ready' || arg === 'help') {
      out.command = arg;
      continue;
    }
    if (arg === 'house') {
      const next = argv[i + 1];
      if (next !== 'init') {
        const err = new Error('usage: grok-bot house init');
        err.code = 'USAGE';
        throw err;
      }
      out.command = 'house-init';
      i += 1;
      continue;
    }
    if (arg === '--migrate') {
      out.migrate = true;
      continue;
    }
    if (arg === '--json') {
      out.json = true;
      continue;
    }
    if (arg === '--print-llms') {
      out.printLlms = true;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      out.command = 'help';
      continue;
    }
    if (arg === '--cwd' || arg === '--home' || arg === '--dir') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        const err = new Error(`${arg} needs a path`);
        err.code = 'USAGE';
        throw err;
      }
      if (arg === '--cwd') out.cwd = value;
      else if (arg === '--home') out.home = value;
      else out.dir = value;
      i += 1;
      continue;
    }
    if (arg.startsWith('-')) {
      const err = new Error(`unknown flag ${arg}`);
      err.code = 'USAGE';
      throw err;
    }
    const err = new Error(`unknown argument ${arg}`);
    err.code = 'USAGE';
    throw err;
  }
  return out;
}

function usageText(kitRoot) {
  return `@0xray/grok-bot — complete setup path for Grok Bot agents

Commands:
  doctor | ready   Prove mill+inspect. Say house on, or house is not enabled here. Fail if example lines remain
  house init       Copy templates/house into ./house, including watchers/, fleet/, CADENCE.md, and OP-PROC.md. Refuses if a target file exists. Writes a file only when it is missing
  house init --migrate
                   Move ops/WAVEBOARD.md to house/WAVEBOARD.md when that old board is a file. That file is the board when LIVE_URL is unset. Bifrost (GET /cards) is the board only when LIVE_URL is set. Start ATTENTION_STATE.md from the template when it is missing. Append the template ## Cadence block when HOUSE.md has none. Start missing CADENCE.md, OP-PROC.md, watchers/ and fleet/ files. Seed an empty fleet/activity.jsonl with one house-init line; leave a log that already has lines. Never overwrite a ledger or any other house file you already changed. Refuse when both boards exist and the house board is not the untouched template
  live-inbox <seat> ...
                   The board inbox tool (packed as lib/live-inbox.py): --prompt, --ack, --handoff, --turn. Needs python3, LIVE_URL and SEAT_KEYS_DIR
  seat-wake <seat> Print the inbox wake for a canonical seat (forge, critic, blinky, nibbler, herald, arch1). Board URL is --board, else BOARD, else LIVE_URL. Does not print a key
  exit-gate <NOTES.md>
                   The wake's step 7 gate: a named bug or ask with no repo#n fails the turn
  hotpack <cut|wear|status|doctor|graduate>
                   Cut, wear, inspect, or graduate a verified hotpack
  bifrost init     Write the board's seat routes (collector/routing/inbox-roles.json in a bifrost clone; BIFROST_FEED overrides). --check validates and writes nothing. Needs python3
  near-status          Print the NEAR account, foundry id, listing, Pay, Cap, and Escrow. Then the owner summary (transactions, amounts, keys, verified, pending). Absent is pending. Never prints a private key or a seed phrase
  near-pay             Testnet USDC ft_transfer. Payee and amount come from the quote. A replay returns the stored result
  near-cap             Init the spend vault, set_allow, set_deny, or add the pay,ping agent key. Owner calls use the cold key
  near-escrow          Escrow on its own account: init, open, fund, deliver, accept, refund
  foundry-create --id <id> --seat <seat> --account <account>
                   Record the foundry and its NEAR receiver. The same id and receiver keeps the record. --force replaces a different one
  hangar-list --agent-id <id> --url <https-shop>
                   Read .xray/state/foundry.json and check GET /v1/listings. A stored listing id skips the call. Pin payment is not signed here.
  (default)        Point at AGENTS.md / SKILLS.md / llms.txt

Flags:
  --cwd <dir>      Seat root for doctor (default: cwd)
  --dir <path>     Seat root for house init (default: cwd)
  --home <dir>     Home for ~/.ows check (tests)
  --json           Machine-readable doctor report
  --print-llms     Print kit llms.txt

Kit files:
  ${path.join(kitRoot, 'AGENTS.md')}
  ${path.join(kitRoot, 'SKILLS.md')}
  ${path.join(kitRoot, 'llms.txt')}

Per key agent: fasten suit → (optional) Groover identity → OWS pay → hangar shops.
`;
}

function runDoctorCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  const kitRoot = io.kitRoot || path.resolve(__dirname, '..');
  let parsed;
  try {
    parsed = parseDoctorArgs(argv);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    stderr.write(`${message}\n`);
    stdout.write(usageText(kitRoot));
    return 2;
  }
  if (!parsed.command || parsed.command === 'help') {
    stdout.write(usageText(kitRoot));
    const llms = path.join(kitRoot, 'llms.txt');
    if (parsed.printLlms && fs.existsSync(llms)) {
      stdout.write(fs.readFileSync(llms, 'utf8'));
    }
    return 0;
  }
  if (parsed.migrate && parsed.command !== 'house-init') {
    stderr.write('--migrate is only valid with house init\n');
    stdout.write(usageText(kitRoot));
    return 2;
  }
  if (parsed.command === 'house-init') {
    const result = initHouse({ dir: parsed.dir || parsed.cwd, kitRoot, migrate: parsed.migrate });
    stdout.write(`${result.message}\n`);
    return result.code;
  }
  const report = diagnoseSeat({ cwd: parsed.cwd, home: parsed.home });
  const seatRoot = path.resolve(parsed.cwd || process.cwd());
  const hasHotpackState = ['.xray/state/hotpack.json', '.xray/state/hotpack-graduated.json'].some((rel) => {
    try { fs.lstatSync(path.join(seatRoot, rel)); return true; }
    catch (err) { return err.code !== 'ENOENT'; }
  });
  let hotpackLine = '';
  if (hasHotpackState) {
    const { resolveHotpack } = require('./hotpack-cli.cjs');
    const engine = resolveHotpack(kitRoot);
    if (!engine) {
      report.ok = false;
      hotpackLine = 'hotpack FAIL: shared hotpack engine is missing';
      report.hotpack = { ok: false, kind: 'invalid', error: hotpackLine };
    } else {
      const hotpack = require(engine);
      report.hotpack = hotpack.status({ dir: seatRoot });
      hotpackLine = hotpack.formatStatus(report.hotpack);
      if (!report.hotpack.ok) report.ok = false;
    }
  }
  if (parsed.json) {
    stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    stdout.write(formatDoctor(report));
    if (hotpackLine) stdout.write(hotpackLine + '\n');
  }
  return report.ok ? 0 : 1;
}

function runNearStatusCli(argv, io = {}) {
  const stdout = io.stdout || process.stdout;
  const stderr = io.stderr || process.stderr;
  let cwd = io.cwd || process.cwd();
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      stdout.write('grok-bot near-status [--cwd <dir>]\n');
      return 0;
    }
    if (arg === '--cwd') {
      const value = argv[i + 1];
      if (!value || value.startsWith('-')) {
        stderr.write('--cwd needs a path\n');
        return 2;
      }
      cwd = value;
      i += 1;
      continue;
    }
    stderr.write(`unknown argument ${arg}\n`);
    return 2;
  }
  stdout.write(nearStatusBlock(cwd));
  return 0;
}

module.exports = {
  PLANT_URLS,
  boardSurface,
  diagnoseSeat,
  formatDoctor,
  initHouse,
  nearStatusBlock,
  parseDoctorArgs,
  runNearStatusCli,
  runDoctorCli,
  usageText,
};
