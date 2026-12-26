#!/usr/bin/env node
/**
 * Grok CLI PreToolUse — ironclad OS gate
 * Contract: stdin JSON → stdout {"decision":"allow"} | {"decision":"deny","reason":"..."}
 */

import { createHostPreToolGate } from '../../hooks/host-pre-tool-gate.mjs';
import { notifyBifrost, subagentMark } from '../../hooks/bifrost-send.mjs';
import {
  checkCodexPatterns,
  checkFullTestSuite,
  ensureSessionBoot,
  extractToolContext,
  isShellTool,
  isSubagentTool,
  isWriteTool,
  loadFeatures,
  normalizeWorkspaceRoot,
  readStdinJson,
  resolveSessionId,
  workspaceRoot,
} from './grok-hook-utils.js';
import { appendHookActivity } from './grok-hook-activity.js';
import { repertoireDecisionFields } from '../../hooks/pre-tool-speak.mjs';

export { repertoireDecisionFields };

export const evaluatePreToolGate = createHostPreToolGate('grok');

async function reportSeat(root, toolName, toolInput) {
  try {
    if (isSubagentTool(toolName)) {
      await notifyBifrost({
        root,
        phase: 'subagent',
        action: 'start',
        tag: subagentMark(toolName, toolInput),
        env: process.env,
      });
    }
    await notifyBifrost({ root, phase: 'work', text: '', env: process.env });
  } catch {
    /* a quiet board must not stop the hook */
  }
}

async function finish(root, decision, reason, hint, toolName, extra = {}, work) {
  if (decision === 'allow' && work) await reportSeat(work.root, toolName, work.input);
  const out = { decision, ...extra };
  if (reason) out.reason = reason;
  if (hint) out.hint = hint;
  console.log(JSON.stringify(out));
  appendHookActivity(root, 'grok-pre-tool-use', decision, decision === 'deny' ? 'error' : 'info', {
    tool: toolName,
    reason: reason || hint || null,
    gate: extra.gate || null,
    agent: extra.agent || null,
    livePath: true,
  });
  process.exit(0);
}

async function main() {
  const root = workspaceRoot();
  let toolName = 'unknown';

  try {
    const event = await readStdinJson();
    const eventRoot = normalizeWorkspaceRoot(event.workspaceRoot || event.cwd || root);
    ensureSessionBoot(eventRoot, '0xray/grok-pre-tool-use-boot');

    const ctx = extractFromEvent(event);
    toolName = ctx.toolName;
    const { cmd, toolInput } = ctx;
    const sessionId = resolveSessionId(event);

    const decision = await evaluatePreToolGate(toolName, toolInput, {
      projectRoot: eventRoot,
      sessionId,
    }, {
      extraCheck: (tool, _args, content) =>
        isWriteTool(tool) && content ? checkCodexPatterns(content, { terms: [2, 7] }) : null,
    });
    const seatWork = { root: eventRoot, input: toolInput };
    if (decision.stage === 'error') throw decision.error;
    if (decision.allow !== true) {
      await finish(
        eventRoot,
        'deny',
        decision.reason,
        decision.hint,
        toolName,
        decision.stage === 'extra' ? {} : { gate: decision.gate },
      );
    }

    if (decision.stage === 'lens') {
      await finish(eventRoot, 'allow', decision.reason, decision.reason, toolName, { gate: decision.gate }, seatWork);
    }

    const route = decision.route;
    if (isShellTool(toolName) && cmd) {
      const testHint = checkFullTestSuite(cmd, loadFeatures(eventRoot));
      if (testHint) await finish(eventRoot, 'allow', null, testHint, toolName, route || {}, seatWork);
    }

    if (decision.reason) {
      await finish(
        eventRoot,
        'allow',
        decision.reason,
        decision.hint,
        toolName,
        { gate: decision.gate, warn: true, ...(route || {}) },
        seatWork,
      );
    }

    await finish(eventRoot, 'allow', null, null, toolName, route || {}, seatWork);
  } catch (err) {
    appendHookActivity(root, 'grok-pre-tool-use', 'hook-error', 'error', {
      tool: toolName,
      error: err.message,
    });
    await finish(
      root,
      'deny',
      `PreToolUse hook error — blocked for safety: ${err.message}`,
      null,
      toolName,
      { gate: 'hook-error' },
    );
  }
}

export function extractFromEvent(event) {
  const toolInput = event.toolInput ?? event.tool_input ?? {};
  return extractToolContext({
    ...event,
    toolName: event.toolName || event.tool_name,
    toolInput,
  });
}

const launchedAsCli = Boolean(process.argv[1] && process.argv[1].endsWith('pre-tool-use.js'));
if (launchedAsCli) {
  main();
}
