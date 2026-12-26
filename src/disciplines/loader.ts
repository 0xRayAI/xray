/**
 * Disciplines sit above skills: constitution, compiled gates, receipt contract, and seat ownership.
 * Loading is read-only; this module never executes commands declared by a manifest.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';

type JsonRecord = Record<string, unknown>;
type Schema = JsonRecord;

export interface DisciplineGate {
  id: string;
  script: string;
  file: string;
  required: true;
}

export interface DisciplineManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  version: string;
  description: string;
  skills: string[];
  constitution: string;
  gates: DisciplineGate[];
  receiptSchema: string;
  ownership: { owner: string; implementers: string[]; reviewers: string[] };
  witness: {
    provider: 'dynamo';
    path: '.xray/state/witness-{pr}-{headSha}.json';
    required: false;
    mode: 'record-only';
    after: ['ci-green', 'critic-strict-pass'];
  };
}

export interface LoadedDiscipline {
  manifest: DisciplineManifest;
  constitution: string;
  skills: Array<{ path: string; content: string }>;
  receiptSchema: Schema;
  digest: string;
}

export interface DisciplineLoadOptions {
  /** Root containing disciplines/ and the referenced skills. Defaults to the installed 0xray package. */
  root?: string;
  /** Optional pinned SHA-256 digest. */
  expectedDigest?: string;
}

export interface DisciplineReceiptResult {
  valid: boolean;
  errors: string[];
  /** Witness data is returned for recording only and never affects validity. */
  witness: { mode: 'record-only'; present: boolean; record?: unknown };
}

const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX_BYTES = 1024 * 1024;
const SCHEMA_KEYS = new Set([
  '$schema', 'title', 'description', 'type', 'const', 'enum', 'required', 'properties',
  'additionalProperties', 'items', 'minItems', 'maxItems', 'uniqueItems',
  'minLength', 'maxLength', 'pattern', 'minimum', 'maximum',
]);
const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);

function isRecord(v: unknown): v is JsonRecord {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function fail(message: string): never {
  throw new Error('Discipline: ' + message);
}

function defaultRoot(): string {
  return fileURLToPath(new URL('../../', import.meta.url));
}

function resolveRoot(root?: string): string {
  const resolved = path.resolve(root ?? defaultRoot());
  try {
    const real = fs.realpathSync(resolved);
    if (!fs.statSync(real).isDirectory()) fail('root is not a directory');
    return real;
  } catch (err) {
    return fail('cannot read root: ' + (err instanceof Error ? err.message : String(err)));
  }
}

function safePath(root: string, rel: string, kind: 'file' | 'directory' = 'file'): string {
  if (typeof rel !== 'string' || !rel || rel.includes('\\') || rel.includes('\0') || path.isAbsolute(rel) || /^[A-Za-z]:/.test(rel)) {
    return fail('unsafe path: ' + String(rel));
  }
  const parts = rel.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return fail('unsafe path: ' + rel);
  let current = root;
  for (let i = 0; i < parts.length; i++) {
    current = path.join(current, parts[i]!);
    let st: fs.Stats;
    try {
      st = fs.lstatSync(current);
    } catch {
      return fail('missing path: ' + rel);
    }
    if (st.isSymbolicLink()) return fail('symbolic link is not allowed: ' + rel);
    const last = i === parts.length - 1;
    if (!last || kind === 'directory') {
      if (!st.isDirectory()) return fail('not a directory: ' + rel);
    } else if (!st.isFile()) {
      return fail('not a regular file: ' + rel);
    }
  }
  return current;
}

function readText(root: string, rel: string): string {
  const file = safePath(root, rel);
  const fd = fs.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const st = fs.fstatSync(fd);
    if (!st.isFile() || st.size > MAX_BYTES) return fail('invalid or oversized file: ' + rel);
    return fs.readFileSync(fd, 'utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function parseJson(text: string, label: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return fail('invalid JSON: ' + label);
  }
}

function checkSchema(schema: unknown, at = '$'): asserts schema is Schema {
  if (!isRecord(schema)) return fail('schema must be an object at ' + at);
  for (const key of Object.keys(schema)) {
    if (!SCHEMA_KEYS.has(key)) fail('unsupported schema keyword ' + key + ' at ' + at);
  }
  if (schema.type !== undefined && (typeof schema.type !== 'string' || !TYPES.has(schema.type))) {
    fail('invalid schema type at ' + at);
  }
  if (schema.properties !== undefined) {
    if (!isRecord(schema.properties)) return fail('invalid schema properties at ' + at);
    for (const [key, child] of Object.entries(schema.properties)) checkSchema(child, at + '.' + key);
  }
  if (schema.items !== undefined) checkSchema(schema.items, at + '[]');
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== 'boolean') {
    fail('invalid additionalProperties at ' + at);
  }
  if (schema.required !== undefined && (!Array.isArray(schema.required) || !schema.required.every((v) => typeof v === 'string'))) {
    fail('invalid required list at ' + at);
  }
  if (schema.enum !== undefined && !Array.isArray(schema.enum)) fail('invalid enum at ' + at);
  if (schema.pattern !== undefined) {
    if (typeof schema.pattern !== 'string') return fail('invalid pattern at ' + at);
    try {
      new RegExp(schema.pattern);
    } catch {
      fail('invalid pattern at ' + at);
    }
  }
  for (const key of ['minItems', 'maxItems', 'minLength', 'maxLength']) {
    const v = schema[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isInteger(v) || v < 0)) fail('invalid ' + key + ' at ' + at);
  }
  for (const key of ['minimum', 'maximum']) {
    const v = schema[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v))) fail('invalid ' + key + ' at ' + at);
  }
  if (schema.uniqueItems !== undefined && typeof schema.uniqueItems !== 'boolean') fail('invalid uniqueItems at ' + at);
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function validate(schema: Schema, value: unknown, at = '$'): string[] {
  const errors: string[] = [];
  const type = schema.type;
  const matches =
    type === undefined ||
    (type === 'object' && isRecord(value)) ||
    (type === 'array' && Array.isArray(value)) ||
    (type === 'string' && typeof value === 'string') ||
    (type === 'number' && typeof value === 'number' && Number.isFinite(value)) ||
    (type === 'integer' && typeof value === 'number' && Number.isInteger(value)) ||
    (type === 'boolean' && typeof value === 'boolean') ||
    (type === 'null' && value === null);
  if (!matches) return [at + ' must be ' + String(type)];

  if (Object.hasOwn(schema, 'const') && !equal(schema.const, value)) errors.push(at + ' must equal ' + JSON.stringify(schema.const));
  if (Array.isArray(schema.enum) && !schema.enum.some((v) => equal(v, value))) errors.push(at + ' is not an allowed value');

  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) errors.push(at + ' is too short');
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) errors.push(at + ' is too long');
    if (typeof schema.pattern === 'string' && !new RegExp(schema.pattern).test(value)) errors.push(at + ' has an invalid format');
  }
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(at + ' is below minimum');
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(at + ' is above maximum');
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) errors.push(at + ' has too few items');
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) errors.push(at + ' has too many items');
    if (schema.uniqueItems === true && new Set(value.map((v) => JSON.stringify(v))).size !== value.length) {
      errors.push(at + ' contains duplicate items');
    }
    if (isRecord(schema.items)) value.forEach((v, i) => errors.push(...validate(schema.items as Schema, v, at + '[' + i + ']')));
  }
  if (isRecord(value)) {
    const props = isRecord(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required)) {
      for (const key of schema.required as string[]) {
        if (!Object.hasOwn(value, key)) errors.push(at + '.' + key + ' is required');
      }
    }
    for (const key of Object.keys(value)) {
      if (Object.hasOwn(props, key)) errors.push(...validate(props[key] as Schema, value[key], at + '.' + key));
      else if (schema.additionalProperties === false) errors.push(at + '.' + key + ' is not allowed');
    }
  }
  return errors;
}

function manifestSchema(root: string): { schema: Schema; text: string } {
  const rel = 'disciplines/discipline.schema.json';
  const text = readText(root, rel);
  const schema = parseJson(text, rel);
  checkSchema(schema, rel);
  return { schema, text };
}

function assertManifest(root: string, value: unknown): asserts value is DisciplineManifest {
  const errors = validate(manifestSchema(root).schema, value);
  if (errors.length) fail('invalid manifest: ' + errors.join('; '));

  // These invariants cannot be relaxed by changing the on-disk schema.
  const m = value as DisciplineManifest;
  if (!m || m.schemaVersion !== 1 || typeof m.id !== 'string' || !ID.test(m.id)) fail('invalid manifest identity');
  if (!Array.isArray(m.skills) || m.skills.length === 0 || !Array.isArray(m.gates) || m.gates.length === 0) {
    fail('manifest requires skills and compiled gates');
  }
  if (!m.ownership || typeof m.ownership.owner !== 'string' || !m.ownership.owner) fail('manifest requires seat ownership');
  if (
    !m.witness || m.witness.required !== false || m.witness.mode !== 'record-only' ||
    m.witness.provider !== 'dynamo' ||
    !equal(m.witness.after, ['ci-green', 'critic-strict-pass'])
  ) {
    fail('witness receipts must remain optional and record-only after green CI and Critic review');
  }
  const ids = m.gates.map((g) => g.id);
  if (new Set(ids).size !== ids.length) fail('duplicate gate id');
}

/** Validate a discipline manifest against the shared schema. Throws on invalid input. */
export function validateDisciplineManifest(value: unknown, options: Pick<DisciplineLoadOptions, 'root'> = {}): DisciplineManifest {
  const root = resolveRoot(options.root);
  assertManifest(root, value);
  return value;
}

/** Load one discipline and resolve all of its referenced files. */
export function loadDiscipline(id: string, options: DisciplineLoadOptions = {}): LoadedDiscipline {
  if (typeof id !== 'string' || !ID.test(id)) return fail('invalid discipline id: ' + String(id));
  const root = resolveRoot(options.root);
  const manifestPath = 'disciplines/' + id + '/discipline.json';
  const manifestText = readText(root, manifestPath);
  const manifest = parseJson(manifestText, manifestPath);
  assertManifest(root, manifest);
  if (manifest.id !== id) return fail('manifest id does not match directory: ' + id);

  const hash = createHash('sha256');
  const add = (name: string, content: string) => {
    hash.update(JSON.stringify([name, content]));
  };
  add('disciplines/discipline.schema.json', manifestSchema(root).text);
  add(manifestPath, manifestText);
  const readReferenced = (rel: string): string => {
    const content = readText(root, rel);
    add(rel, content);
    return content;
  };

  if (!manifest.constitution.endsWith('.md')) fail('constitution must be a Markdown file');
  const constitution = readReferenced(manifest.constitution);
  if (!constitution.trim()) fail('constitution is empty');

  const skills = manifest.skills.map((skill) => {
    if (!/^(?:src|grok-bot)\/skills\/.+\/SKILL\.md$/.test(skill)) fail('invalid skill path: ' + skill);
    const content = readReferenced(skill);
    if (!content.trim()) fail('skill is empty: ' + skill);
    return { path: skill, content };
  });

  const pkg = parseJson(readText(root, 'package.json'), 'package.json');
  if (!isRecord(pkg) || !isRecord(pkg.scripts)) return fail('package.json scripts are missing');
  for (const gate of manifest.gates) {
    const command = Object.hasOwn(pkg.scripts, gate.script) ? pkg.scripts[gate.script] : undefined;
    const prefix = 'node ' + gate.file;
    if (typeof command !== 'string' || (command !== prefix && !command.startsWith(prefix + ' '))) {
      fail('gate ' + gate.id + ' does not match package script ' + gate.script);
    }
    safePath(root, gate.file);
    add(gate.id, command);
  }

  const receiptSchema = parseJson(readReferenced(manifest.receiptSchema), manifest.receiptSchema);
  checkSchema(receiptSchema, manifest.receiptSchema);
  if (receiptSchema.type !== 'object') fail('receipt schema must describe an object');
  if (Array.isArray(receiptSchema.required) && receiptSchema.required.includes('witness')) {
    fail('receipt schema cannot require a witness receipt');
  }

  const digest = hash.digest('hex');
  if (options.expectedDigest !== undefined && options.expectedDigest !== digest) {
    fail('digest mismatch for ' + id);
  }
  return { manifest, constitution, skills, receiptSchema, digest };
}

/** Load every registered discipline in stable directory order. Any invalid entry fails the load. */
export function loadDisciplines(options: Pick<DisciplineLoadOptions, 'root'> = {}): LoadedDiscipline[] {
  const root = resolveRoot(options.root);
  const dir = safePath(root, 'disciplines', 'directory');
  const result: LoadedDiscipline[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isSymbolicLink()) fail('symbolic link is not allowed: disciplines/' + entry.name);
    if (entry.isFile() && (entry.name === 'discipline.schema.json' || entry.name === 'README.md')) continue;
    if (!entry.isDirectory()) fail('unexpected entry: disciplines/' + entry.name);
    result.push(loadDiscipline(entry.name, { root }));
  }
  if (result.length === 0) fail('no disciplines registered');
  return result;
}

/**
 * Validate a local discipline receipt. A valid receipt is still only a record:
 * callers that unpack or ship must re-run the compiled gates.
 */
export function validateDisciplineReceipt(
  discipline: LoadedDiscipline,
  receipt: unknown,
  expected: { headSha?: string } = {},
): DisciplineReceiptResult {
  const present = isRecord(receipt) && Object.hasOwn(receipt, 'witness');
  const witness: DisciplineReceiptResult['witness'] = present
    ? { mode: 'record-only', present: true, record: (receipt as JsonRecord).witness }
    : { mode: 'record-only', present: false };

  let body = receipt;
  if (isRecord(receipt)) {
    const copy = { ...receipt };
    delete copy.witness;
    body = copy;
  }
  const errors = validate(discipline.receiptSchema, body);
  if (isRecord(body)) {
    if (body.discipline !== discipline.manifest.id) errors.push('receipt discipline does not match');
    if (body.discipline_digest !== discipline.digest) errors.push('receipt discipline digest does not match');
    if (expected.headSha !== undefined && body.head_sha !== expected.headSha) errors.push('receipt head_sha does not match');
    if (isRecord(body.review)) {
      if (body.review.head_sha !== body.head_sha) errors.push('review does not match receipt head_sha');
      if (!discipline.manifest.ownership.reviewers.includes(String(body.review.seat))) {
        errors.push('review seat is not a reviewer for this discipline');
      }
    }
    if (Array.isArray(body.gates)) {
      const entries = body.gates.filter(isRecord);
      for (const gate of discipline.manifest.gates) {
        const found = entries.filter((g) => g.id === gate.id);
        if (found.length !== 1 || found[0]!.status !== 'PASS') errors.push('receipt missing passing gate: ' + gate.id);
      }
      for (const entry of entries) {
        if (!discipline.manifest.gates.some((g) => g.id === entry.id)) errors.push('receipt contains unknown gate: ' + String(entry.id));
      }
    }
  }
  return { valid: errors.length === 0, errors, witness };
}
