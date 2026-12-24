#!/usr/bin/env node
/**
 * OpenClaw host PreToolUse runtime — stdin JSON → stdout { action: block|allow }.
 * Installed to ~/.openclaw/hooks/xray-pre-tool.mjs by `0xray openclaw install`.
 */
import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { stdin } from 'node:process';

const __dirname = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

function pushRoot(roots, root) {
  if (root && !roots.includes(root)) roots.push(root);
}

function markerRoot(file) {
  if (!file || !existsSync(file)) return '';
  try {
    return readFileSync(file, 'utf8').trim();
  } catch {
    return '';
  }
}

function resolveSharedHelper(localRel, repoRels) {
  const candidates = [join(__dirname, localRel), ...repoRels.map((r) => join(__dirname, r))];
  for (const envRoot of [process.env.XRAY_AI_PATH, process.env.XRAY_ROOT]) {
    if (envRoot) {
      candidates.push(join(envRoot, localRel));
      for (const r of repoRels) candidates.push(join(envRoot, r.replace(/^(\.\.\/)+/, '')));
    }
  }
  const marked = markerRoot(join(homedir(), '.openclaw', 'xray-consumer-root.txt'));
  if (marked) {
    for (const base of [join(marked, 'node_modules', '0xray'), marked]) {
      candidates.push(join(base, localRel));
      for (const r of repoRels) candidates.push(join(base, r.replace(/^(\.\.\/)+/, '')));
    }
  }
  for (const candidate of candidates) {
    const abs = resolve(candidate);
    if (existsSync(abs)) return abs;
  }
  throw new Error(`${localRel} not found — re-run: npx 0xray wear`);
}

const { xrayPackageRoot } = await import(
  pathToFileURL(
    resolveSharedHelper('scripts/helpers/find-project-root.mjs', [
      '../../../../scripts/helpers/find-project-root.mjs',
    ]),
  ).href
);

const { moduleInvokedDirectly } = await import(
  pathToFileURL(
    resolveSharedHelper('runtime-helpers.mjs', [
      '../../../utils/runtime-helpers.mjs',
      'dist/utils/runtime-helpers.mjs',
      'src/utils/runtime-helpers.mjs',
    ]),
  ).href
);

export function xrayRoots() {
  const roots = [];
  pushRoot(roots, process.env.XRAY_AI_PATH || '');
  pushRoot(roots, process.env.XRAY_ROOT || '');
  const marked = markerRoot(join(homedir(), '.openclaw', 'xray-consumer-root.txt'));
  pushRoot(roots, marked);
  if (marked) pushRoot(roots, join(marked, 'node_modules', '0xray'));
  pushRoot(roots, xrayPackageRoot(__dirname));
  pushRoot(roots, xrayPackageRoot(process.cwd()));
  return roots;
}

function firstExisting(rels) {
  for (const root of xrayRoots()) {
    for (const rel of rels) {
      const candidate = join(root, rel);
      if (existsSync(candidate)) return candidate;
    }
  }
  return '';
}

function resolveGate() {
  const found = firstExisting(['dist/nucleus/delegation-gate.js']);
  if (!found) {
    throw Object.assign(new Error('delegation-gate.js missing — build 0xray or npm install 0xray'), { code: 'ERR_MODULE_NOT_FOUND' });
  }
  return require(found);
}

export function resolveSpeakPath() {
  return firstExisting([
    'dist/integrations/hooks/pre-tool-speak.mjs',
    'src/integrations/hooks/pre-tool-speak.mjs',
  ]);
}

function readStdin() {
  return new Promise((resolve, reject) => {
    const chunks = [];
    stdin.setEncoding('utf8');
    stdin.on('data', (c) => chunks.push(c));
    stdin.on('end', () => {
      const raw = chunks.join('').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    stdin.on('error', reject);
  });
}

async function decide(event, gate) {
  const projectRoot =
    event.cwd || event.workspaceRoot || event.projectRoot || process.cwd();
  const sessionId = event.sessionId || event.session_id || 'openclaw';
  const toolName = event.tool || event.toolName || event.name || 'unknown';
  const args = event.args || event.toolInput || event.input || {};
  const features = gate.loadDelegationGateFeatures(projectRoot, 'openclaw');
  const outcome = gate.evaluatePreToolGate(toolName, args, {
    projectRoot,
    sessionId,
    features,
    host: 'openclaw',
  });
  if (!outcome.allow) {
    return {
      action: 'block',
      allow: false,
      reason: outcome.reason,
      gate: outcome.gate,
    };
  }

  const spoken = `${toolName} ${JSON.stringify(args)}`.slice(0, 500);
  const speakPath = resolveSpeakPath();
  if (!speakPath) {
    throw Object.assign(new Error('pre-tool-speak.mjs missing — build 0xray or npm install 0xray'), { code: 'ERR_MODULE_NOT_FOUND' });
  }
  const { lensDecision, repertoireRoute } = await import(pathToFileURL(speakPath).href);
  const lens = lensDecision(projectRoot, toolName, spoken);
  if (lens?.decision === 'deny') {
    return {
      action: 'block',
      allow: false,
      reason: lens.reason,
      gate: lens.gate || 'lens',
    };
  }
  const route = repertoireRoute(spoken);
  const allowed = {
    action: 'allow',
    allow: true,
    reason: lens?.reason || outcome.reason,
    gate: lens?.reason ? 'lens' : outcome.gate,
    warn: Boolean(lens?.reason || outcome.reason),
  };
  if (route?.hookSpecificOutput) {
    allowed.hookSpecificOutput = route.hookSpecificOutput;
  }
  return allowed;
}

async function main() {
  try {
    const event = await readStdin();
    const gate = resolveGate();
    const decision = await decide(event, gate);
    console.log(JSON.stringify(decision));
    process.exit(decision.action === 'block' ? 2 : 0);
  } catch (err) {
    console.log(
      JSON.stringify({
        action: 'block',
        allow: false,
        gate: 'openclaw-pre-tool-error',
        reason: err instanceof Error ? err.message : String(err),
      }),
    );
    process.exit(2);
  }
}

export { moduleInvokedDirectly };

const invokedDirectly = moduleInvokedDirectly(process.argv[1], import.meta.url);

if (invokedDirectly) {
  main();
}
