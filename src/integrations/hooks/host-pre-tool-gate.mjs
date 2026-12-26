/**
 * One fail-closed pre-tool adapter seam for every host (#1504).
 * Policy remains in nucleus/delegation-gate; hosts only translate events and responses.
 */
import { pathToFileURL } from 'node:url';

export const DEFAULT_PRE_TOOL_TIMEOUT_MS = 8000;

const HOSTS = new Map([
  ['grok', 'grok'],
  ['cursor', 'cursor'],
  ['hermes', 'hermes'],
  ['opencode', 'opencode'],
  ['openclaw', 'openclaw'],
  // Codex and Claude use the guided core profile.
  ['codex', 'generic'],
  ['claude', 'generic'],
]);

class SeamError extends Error {
  constructor(message, gate) {
    super(message);
    this.gate = gate;
  }
}

function isRecord(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function fail(message, gate = 'bad-input') {
  throw new SeamError(message, gate);
}

function denied(reason, gate, extra = {}) {
  return { allow: false, reason: reason || '0xRay pre-tool gate denied', gate: gate || 'pre-tool-denied', ...extra };
}

function normalizeSecondaryInput(host, toolName, input) {
  if (host !== 'claude' && host !== 'codex') return { tool: toolName, args: input };
  let tool = toolName;
  const args = { ...input };

  if (host === 'claude') {
    if (tool === 'Agent') tool = 'Task';
    if (tool === 'NotebookEdit') {
      if (args.notebook_path !== undefined) {
        if (typeof args.notebook_path !== 'string') fail('Invalid notebook path');
        args.path = args.notebook_path;
      }
      if (args.new_source !== undefined) {
        if (typeof args.new_source !== 'string') fail('Invalid notebook content');
        args.contents = args.new_source;
      }
    }
    if (args.edits !== undefined) {
      if (!Array.isArray(args.edits)) fail('Invalid edits');
      const additions = args.edits.map((edit) => {
        if (!isRecord(edit) || typeof edit.new_string !== 'string') fail('Invalid edit');
        return edit.new_string;
      });
      args.contents = [args.contents, ...additions].filter((v) => v != null).map(String).join('\n');
    }
  } else {
    if (['exec_command', 'shell', 'shell_command', 'local_shell', 'unified_exec'].includes(tool)) tool = 'Bash';
    if (tool === 'spawn_agent') tool = 'Task';
    if (tool === 'apply_patch' && args.command === undefined && typeof args.input === 'string') {
      args.command = args.input;
    }
    if (tool === 'apply_patch') {
      if (typeof args.command !== 'string') fail('Invalid patch');
      const paths = [];
      for (const line of args.command.split(/\r?\n/)) {
        const m = /^\*\*\* (?:Add File|Update File|Delete File|Move to): (.+)$/.exec(line);
        if (m) paths.push(m[1].trim());
      }
      if (args.paths !== undefined && !Array.isArray(args.paths)) fail('Invalid paths');
      args.paths = [...(args.paths || []), ...paths];
    }
  }

  if (args.command === undefined && args.cmd !== undefined) args.command = args.cmd;
  else if (args.cmd !== undefined && JSON.stringify(args.cmd) !== JSON.stringify(args.command)) {
    fail('Conflicting shell commands');
  }
  if (Array.isArray(args.command)) {
    const argv = args.command;
    if (!argv.length || !argv.every((v) => typeof v === 'string')) fail('Invalid command');
    const executable = argv[0].split('/').pop();
    if (
      argv.length === 3 &&
      ['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash'].includes(executable) &&
      /^-[a-z]*c$/.test(argv[1])
    ) {
      args.command = argv[2];
    } else {
      args.command = argv.map((v) => /^[A-Za-z0-9_@%+=:,./-]+$/.test(v)
        ? v
        : "'" + v.replace(/'/g, "'\\''") + "'").join(' ');
    }
  }
  if (/terminal|bash|shell|run_terminal/i.test(tool) && typeof args.command !== 'string') {
    fail('Shell command must be a string');
  }
  return { tool, args };
}

function* pipeline(host, toolName, toolInput, context, deps) {
  if (!HOSTS.has(host)) fail('Unknown pre-tool host: ' + String(host), 'unknown-host');
  if (typeof toolName !== 'string' || !toolName.trim() || toolName === 'unknown') fail('Missing or invalid tool name');
  if (!isRecord(context) || typeof context.projectRoot !== 'string' || !context.projectRoot.trim()) {
    fail('Missing project root');
  }
  const input = toolInput === undefined ? {} : toolInput;
  if (!isRecord(input)) fail('Tool input must be an object');
  const { tool, args } = normalizeSecondaryInput(host, toolName, input);
  const coreHost = HOSTS.get(host);
  const projectRoot = context.projectRoot;

  const gate = deps.gate ?? (yield () => (deps.loadGate ? deps.loadGate() : import('./delegation-gate-runtime.mjs')));
  if (!gate || typeof gate.evaluatePreToolGate !== 'function') fail('0xRay pre-tool gate failed to load', 'pre-tool-error');

  const features = context.features !== undefined
    ? context.features
    : yield () => gate.loadDelegationGateFeatures(projectRoot, coreHost);
  if (!isRecord(features)) fail('Pre-tool gate features unavailable', 'pre-tool-error');

  const core = yield () => gate.evaluatePreToolGate(tool, args, {
    projectRoot,
    sessionId: context.sessionId ?? null,
    features,
    host: coreHost,
  });
  if (!isRecord(core) || typeof core.allow !== 'boolean') fail('Invalid pre-tool gate decision', 'invalid-decision');
  if (core.allow !== true) {
    return denied(core.reason, core.gate, { stage: 'core', core, ...(core.hint ? { hint: core.hint } : {}) });
  }
  if (core.decision !== undefined && core.decision !== 'allow') fail('Contradictory pre-tool gate decision', 'invalid-decision');

  const content = host === 'grok' || host === 'cursor'
    ? [args.content, args.new_string, args.contents, args.command, args.prompt].filter(Boolean).map(String).join('')
    : '';
  const cmd = String(args.command || (host === 'cursor' ? context.command : '') || '');

  if (deps.extraCheck) {
    const extra = yield () => deps.extraCheck(tool, args, content);
    if (extra) return denied(String(extra), 'codex', { stage: 'extra', core });
  }

  const paths = [];
  for (const key of ['path', 'file_path', 'filePath', 'target_file', 'target_notebook']) {
    if (args[key]) paths.push(String(args[key]));
  }
  if (Array.isArray(args.paths)) paths.push(...args.paths.map(String));

  const detailed = host === 'grok' || host === 'cursor';
  const spoken = detailed
    ? [...(host === 'grok' ? [cmd, content] : [content, cmd]), args.pattern, args.query, args.glob, ...paths]
        .filter(Boolean).join('\n')
    : (tool + ' ' + JSON.stringify(args)).slice(0, 500);

  const speak = yield () => (deps.loadSpeak ? deps.loadSpeak() : import('./pre-tool-speak.mjs'));
  if (!speak || typeof speak.lensBeforeResearch !== 'function' || typeof speak.repertoireRoute !== 'function') {
    fail('0xRay pre-tool lens failed to load', 'pre-tool-error');
  }
  const lens = yield () => speak.lensBeforeResearch(projectRoot, tool, spoken);
  if (lens != null) {
    if (!isRecord(lens) || (lens.decision !== 'allow' && lens.decision !== 'deny')) {
      fail('Invalid pre-tool lens decision', 'invalid-decision');
    }
    if (lens.decision === 'deny') {
      return denied(lens.reason, lens.gate || 'lens', { stage: 'lens', core, lens });
    }
  }

  const lensNotice = Boolean(lens && lens.decision === 'allow' && lens.reason);
  let route = null;
  if (!lensNotice || deps.routeAfterLensNotice) {
    const operation = detailed ? [tool, cmd, content].filter(Boolean).join(' ') : spoken;
    route = yield () => speak.repertoireRoute(operation);
    if (route != null && !isRecord(route)) fail('Invalid pre-tool route', 'invalid-decision');
  }

  const result = { ...core, allow: true, stage: lensNotice ? 'lens' : 'core', core, lens: lens ?? null, route: route ?? null };
  if (lensNotice) {
    result.reason = lens.reason;
    result.gate = lens.gate || 'lens';
    if (detailed) result.hint = lens.reason;
  }
  return result;
}

function start(deps) {
  const timeoutMs = deps.timeoutMs ?? DEFAULT_PRE_TOOL_TIMEOUT_MS;
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0 || timeoutMs > 2147483647) {
    fail('Invalid pre-tool timeout', 'pre-tool-timeout');
  }
  return { deadline: performance.now() + timeoutMs, timeoutMs };
}

function timeoutError(state) {
  return new SeamError('0xRay pre-tool gate timed out after ' + state.timeoutMs + ' ms', 'pre-tool-timeout');
}

function checkTime(state) {
  if (performance.now() >= state.deadline) throw timeoutError(state);
}

async function runAsync(fn, state) {
  checkTime(state);
  let timer;
  try {
    const pending = fn();
    let value;
    if (pending && (typeof pending === 'object' || typeof pending === 'function') && typeof pending.then === 'function') {
      value = await Promise.race([
        Promise.resolve(pending),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(timeoutError(state)), Math.max(0, state.deadline - performance.now()));
        }),
      ]);
    } else {
      value = pending;
    }
    checkTime(state);
    return value;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function failure(err) {
  const message = err instanceof Error ? err.message : String(err);
  if (err instanceof SeamError && err.gate !== 'pre-tool-error') return denied(message, err.gate, { stage: 'error', error: err });
  return denied('PreToolUse hook error — blocked for safety: ' + message, 'hook-error', { stage: 'error', error: err });
}

function mergeDependencies(defaults, overrides) {
  const deps = { ...defaults, ...overrides };
  if (overrides.loadGate && !Object.hasOwn(overrides, 'gate')) delete deps.gate;
  return deps;
}

/** Create the uniform asynchronous contract for one host. */
export function createHostPreToolGate(host, defaults = {}) {
  return async function evaluatePreToolGate(toolName, toolInput, context, dependencies = {}) {
    try {
      const deps = mergeDependencies(defaults, dependencies);
      const state = start(deps);
      const it = pipeline(host, toolName, toolInput, context, deps);
      let next = it.next();
      while (!next.done) {
        next = it.next(await runAsync(next.value, state));
      }
      checkTime(state);
      return next.value;
    } catch (err) {
      return failure(err);
    }
  };
}

/** Synchronous entry for hosts whose callback API is synchronous; uses the same pipeline. */
export function createSyncHostPreToolGate(host, defaults = {}) {
  return function evaluatePreToolGate(toolName, toolInput, context, dependencies = {}) {
    try {
      const deps = mergeDependencies(defaults, dependencies);
      const state = start(deps);
      const it = pipeline(host, toolName, toolInput, context, deps);
      let next = it.next();
      while (!next.done) {
        checkTime(state);
        const value = next.value();
        if (value && typeof value.then === 'function') {
          Promise.resolve(value).catch(() => {});
          fail('Asynchronous result in synchronous pre-tool gate', 'invalid-decision');
        }
        checkTime(state);
        next = it.next(value);
      }
      checkTime(state);
      return next.value;
    } catch (err) {
      return failure(err);
    }
  };
}

export function loadSpeakFromPath(file) {
  if (!file) throw new Error('pre-tool-speak.mjs missing — build 0xray or npm install 0xray');
  return import(pathToFileURL(file).href);
}

/** Shared stdin/stdout runner for Claude Code and Codex PreToolUse hooks. */
export async function runHostPreToolHook(host, evaluate, stdin = process.stdin) {
  let decision;
  try {
    const chunks = [];
    let size = 0;
    for await (const chunk of stdin) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > 1024 * 1024) throw new Error('Pre-tool hook input is too large');
      chunks.push(buf);
    }
    const event = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!isRecord(event)) throw new Error('Pre-tool hook input must be an object');
    if (event.hook_event_name !== undefined && event.hook_event_name !== 'PreToolUse') {
      throw new Error('Unexpected hook event: ' + String(event.hook_event_name));
    }
    if (!isRecord(event.tool_input)) throw new Error('Pre-tool hook requires tool_input');
    const projectRoot = (host === 'claude' && process.env.CLAUDE_PROJECT_DIR) || event.cwd || process.cwd();
    decision = await evaluate(event.tool_name, event.tool_input, {
      projectRoot,
      sessionId: typeof event.session_id === 'string' ? event.session_id : null,
    });
  } catch (err) {
    decision = failure(err);
  }
  if (!decision || decision.allow !== true) {
    const reason = (decision && decision.reason) || '0xRay pre-tool gate denied';
    process.stdout.write(JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason: String(reason),
      },
    }) + '\n');
    process.stderr.write(String(reason) + '\n');
    return 2;
  }
  // Do not override the host's own permission prompts on an allowed call.
  const contexts = [];
  if (decision.reason) contexts.push(String(decision.reason));
  const routed = decision.route?.hookSpecificOutput?.additionalContext;
  if (routed) contexts.push(String(routed));
  const out = contexts.length
    ? { hookSpecificOutput: { hookEventName: 'PreToolUse', additionalContext: contexts.join('\n') } }
    : {};
  process.stdout.write(JSON.stringify(out) + '\n');
  return 0;
}
