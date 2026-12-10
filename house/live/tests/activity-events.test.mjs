// Hotfix: seat activity (POST /activity, server wake/ack) becomes a board event, so seat-to-seat traffic is drawn live.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src = fs.readFileSync(new URL('../app/server.mjs', import.meta.url), 'utf8');
test('activity lines are upserted as seat events', () => {
  assert.match(src, /function activityEvent\(line, opts\)/);
  assert.match(src, /appendArchive\('activity', line\);\n    activityEvent\(line\);/);
  assert.match(src, /appendArchive\('activity', line\); activityEvent\(line, opts\);/);
  const activity = src.slice(src.indexOf('function activityEvent'), src.indexOf('function serverActivity'));
  const health = src.slice(src.indexOf('function feedHealthLine'), src.indexOf('function watchFeed'));
  assert.ok(activity.indexOf('seq++') < activity.indexOf('upsert(ev)'));
  assert.ok(health.indexOf('seq++') < health.indexOf('upsert('));
  assert.match(activity, /if \(!\(opts && opts\.replay\)\) seq\+\+/);
});
