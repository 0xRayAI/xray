import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

// Overlays 2 & 3 (#1465): UI/UX owner scans, static JSX-gate ban, leaf external API contract
// validators, contradiction / dead-branch scan, single warning-banner slot, internal brand-leak scan.
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const kit = path.join(repoRoot, 'grok-bot/templates/house/kits/tree-walker-kit');
const tool = path.join(kit, 'tools/check-ui-contracts.mjs');
const wrapper = path.join(repoRoot, 'scripts/check-ui-contracts.mjs');
const templates = path.join(kit, 'templates');

const dirs: string[] = [];
afterEach(() => { while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true }); });

function fixture(files: Record<string, string>, config?: unknown): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'overlays23-'));
  dirs.push(dir);
  const all = { ...files };
  if (config !== undefined) all['scripts/ui-contracts.json'] = JSON.stringify(config, null, 2);
  for (const [rel, body] of Object.entries(all)) {
    const p = path.join(dir, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, body);
  }
  return dir;
}

function run(cwd: string, script = tool, ...args: string[]) {
  if (!existsSync(script)) return { status: 127, out: 'missing scanner ' + path.relative(repoRoot, script) };
  const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, out: (r.stdout ?? '') + (r.stderr ?? '') };
}

async function loadTemplate(name: string): Promise<any> {
  const p = path.join(templates, name);
  if (!existsSync(p)) throw new Error('missing template ' + name);
  return import(pathToFileURL(p).href);
}

const comp = (name: string, body: string) => ['src/components/' + name, body] as const;

describe('Overlay 2: <= 1 useState owner per shared flag', () => {
  const config = { stateOwners: [{ flag: 'reviewFlag', roots: ['src/components', 'src/hooks'] }] };

  it('fails RED when 2+ files declare useState for a guarded shared flag', () => {
    const dir = fixture(Object.fromEntries([
      comp('ReviewSheet.tsx', "import { useState } from 'react';\nexport function ReviewSheet() { const [reviewFlag, setReviewFlag] = useState(false);\n  return <div>{String(reviewFlag)}</div>; }\n"),
      comp('ReviewModal.tsx', "import { useState } from 'react';\nexport function ReviewModal() { const [reviewFlag, setReviewFlag] = useState(false);\n  return <div>{String(reviewFlag)}</div>; }\n"),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/STATE OWNERS: reviewFlag has 2 useState owners/);
    expect(r.out).toMatch(/RESULT FAIL/);
  });

  it('passes when <= 1 owner declares the shared flag', () => {
    const dir = fixture(Object.fromEntries([
      comp('ReviewSheet.tsx', "import { useState } from 'react';\nexport function ReviewSheet() { const [reviewFlag, setReviewFlag] = useState(false);\n  return <div>{String(reviewFlag)}</div>; }\n"),
      comp('ReviewModal.tsx', 'export function ReviewModal({ reviewFlag }: { reviewFlag: boolean }) { return <div>{String(reviewFlag)}</div>; }\n'),
      comp('Commented.tsx', "// const [reviewFlag, setReviewFlag] = useState(false);\nexport const c = 1;\n"),
    ]), config);
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});

describe('Overlay 2: static JSX-gate ban', () => {
  const config = {
    jsxGates: [{ roots: ['src/components'], forbidden: ['recipientFlag', 'senderFlag', 'qualityCode'], predicate: 'getReviewRowActions' }],
  };

  it('fails RED when a component writes an inline forbidden JSX condition', () => {
    const dir = fixture(Object.fromEntries([
      comp('ReviewRow.tsx', 'export function ReviewRow({ row }: { row: any }) {\n  return (\n    <div>\n      {row.recipientFlag && <button>Approve</button>}\n      {!row.senderFlag ? <button>Override</button> : null}\n    </div>\n  );\n}\n'),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/ReviewRow\.tsx/);
    expect(r.out).toMatch(/recipientFlag/);
  });

  it('passes when the component renders from the pure predicate result', () => {
    const dir = fixture(Object.fromEntries([
      comp('ReviewRow.tsx', "import { getReviewRowActions } from '../lib/review-row-actions';\nexport function ReviewRow({ row, opts }: { row: any; opts: any }) {\n  const actions = getReviewRowActions(row, opts);\n  return (\n    <div>\n      {actions.showApproveButton && <button>Approve</button>}\n    </div>\n  );\n}\n"),
    ]), config);
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  it('passes a clean component with TS prop types, object literals, and a predicate call on an object argument', () => {
    const dir = fixture(Object.fromEntries([
      comp('CleanRow.tsx', "import { getReviewRowActions } from '../lib/review-row-actions';\ninterface Props { row: { recipientFlag?: boolean }; opts: any; }\nexport function CleanRow({ row, opts }: Props) {\n  const empty = { recipientFlag: false };\n  const actions = getReviewRowActions({ recipientFlag: row.recipientFlag }, opts);\n  void empty;\n  return <RowActionBar actions={actions} />;\n}\n"),
    ]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/JSX GATE/);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  it.each([
    ['&&', 'export const A = ({ row }: any) => <div>{row.recipientFlag && <button />}</div>;\n'],
    ['negated &&', 'export const B = ({ row }: any) => <div>{!row.recipientFlag && <span />}</div>;\n'],
    ['ternary', 'export const C = ({ row }: any) => <div>{row.recipientFlag ? <button /> : null}</div>;\n'],
    ['nested depth-2 callback body', 'export const D = ({ row, items }: any) => <div>{row.recipientFlag && items.map((x: any) => { if (x) { return <span>ok</span>; } })}</div>;\n'],
  ])('still fails RED on a real inline JSX conditional branch (%s)', (_name, body) => {
    const dir = fixture(Object.fromEntries([comp('Branch.tsx', body)]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/Branch\.tsx/);
  });

  it('fails RED on an inline JSX branch returned without parentheses (return <div>...)', () => {
    const dir = fixture(Object.fromEntries([
      comp('ReturnRow.tsx', 'export function A({ row }: any) { return <div>{row.recipientFlag && <button />}</div>; }\n'),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/ReturnRow\.tsx/);
  });

// Critic review 6499595888 (#1470): sibling and nested child elements must not hide later or inner {...} expressions.
  it.each([
    ['sibling <header> child before the branch', 'export const Row = ({ row }: any) => (<div><header>Title</header>{row.recipientFlag && <button>Reject</button>}</div>);\n'],
    ['sibling <span> child before the branch', 'export const Row = ({ row }: any) => (<div><span>Title</span>{row.recipientFlag && <button>Reject</button>}</div>);\n'],
    ['sibling <span> child with its own expression before the branch', 'export const Row = ({ row }: any) => (<div><span>{row.id}</span>{row.recipientFlag && <Btn/>}</div>);\n'],
    ['nested <section> child after {x}', 'export const Row = ({ row, x }: any) => <div>{x}<section>{row.recipientFlag && <button>Reject</button>}</section></div>;\n'],
    ['nested fragment <><div><p>{...}</p></div></>', 'export const Row = ({ row }: any) => <><div><p>{row.recipientFlag && <button />}</p></div></>;\n'],
    ['branch inside a nested child prop expression', 'export const Row = ({ row }: any) => <div><header>T</header><Item show={row.recipientFlag ? 1 : 0} /></div>;\n'],
    ['branch inside JSX produced by .map in a child', 'export const Row = ({ row }: any) => (<ul><li>head</li>{[row].map((r: any) => <li>{r.recipientFlag && <button />}</li>)}</ul>);\n'],
    ['branch inside a nested child without parens after return', 'export function Row({ row }: any) { return <main><nav>n</nav><div><p>{row.recipientFlag && <button />}</p></div></main>; }\n'],
  ])('fails RED on an inline JSX branch hidden by child elements (%s)', (_name, body) => {
    const dir = fixture(Object.fromEntries([comp('Hidden.tsx', body)]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/Hidden\.tsx/);
  });

  it('passes clean sibling and nested children that render from the pure predicate', () => {
    const dir = fixture(Object.fromEntries([
      comp('CleanSiblings.tsx', "import { getReviewRowActions } from '../lib/review-row-actions';\nexport function CleanSiblings({ row, opts }: any) {\n  const actions = getReviewRowActions({ recipientFlag: row.recipientFlag }, opts);\n  return (\n    <div>\n      <header>Title</header>\n      <span>{row.id}</span>\n      <section>{actions.showReject && <button>Reject</button>}</section>\n      <>{actions.showApprove && <button>Approve</button>}</>\n    </div>\n  );\n}\n"),
    ]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/JSX GATE/);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  // #1471: a TSX generic arrow `<T extends ...>(...) =>` is not a JSX opening tag, so a later
  // non-JSX branch on a forbidden field must not be reported as a JSX GATE.
  it.each([
    ['extends constraint (issue repro)', 'export const helper = <T extends { recipientFlag: boolean }>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['multi-param with extends', 'export const helper = <T extends string, U>(x: T, u: U) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['default type argument', 'export const helper = <T = { recipientFlag: boolean }>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['bare single type parameter', 'export const helper = <T>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['const modifier', 'export const helper = <const T extends Foo>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['explicit return type before =>', 'export const helper = <T extends Foo>(x: T): number => {\n  if (x.recipientFlag && true) return 1;\n  return 0;\n};\n'],
    ['generic arrow assigned in a component body', 'export function Row({ row }: any) {\n  const pick = <T extends { recipientFlag: boolean }>(x: T) => { if (x.recipientFlag && true) return 1; return 0; };\n  return <div>{String(pick(row))}</div>;\n}\n'],
  ])('passes GREEN when a TSX generic arrow (%s) only branches outside JSX', (_n, body) => {
    const dir = fixture(Object.fromEntries([comp('Generic.tsx', body)]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/JSX GATE/);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  it.each([
    ['generic arrow returning JSX', 'export const helper = <T extends Foo>(row: T) => <div>{row.recipientFlag && <button />}</div>;\n'],
    ['generic arrow with block returning JSX', 'export const helper = <T extends Foo, U>(row: T) => {\n  return <div>{row.recipientFlag ? <button /> : null}</div>;\n};\n'],
    ['generic arrow with return type returning parenthesized JSX', 'export const helper = <T extends Foo>(row: T): any => (<div><span>x</span>{row.recipientFlag && <button />}</div>);\n'],
    ['JSX children starting with (', 'export const A = ({ row }: any) => <Foo>(x){row.recipientFlag && <button />}</Foo>;\n'],
    ['JSX attribute named extends', 'export const A = ({ row }: any) => <Foo extends={1}>{row.recipientFlag && <button />}</Foo>;\n'],
  ])('still fails RED on a real inline JSX branch after/inside %s', (_n, body) => {
    const dir = fixture(Object.fromEntries([comp('GenericJsx.tsx', body)]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/GenericJsx\.tsx/);
  });

  // Critic review 6501241655: ';' inside an inline object type literal in a constraint or
  // default, or inside an object return type, must not disqualify a TSX generic arrow.
  it.each([
    ['multi-field extends constraint', 'export const helper = <T extends { recipientFlag: boolean; id: string }>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['multi-field default type argument', 'export const helper = <T = { recipientFlag: boolean; id: string }>(x: T) => {\n  if (x.recipientFlag && true) return null;\n  return <div>ok</div>;\n};\n'],
    ['multi-field constraint with non-JSX branch', 'export const helper = <T extends { recipientFlag: boolean; id: string }>(x: T) => {\n  if (x.recipientFlag && ok) return 1;\n  return 0;\n};\n'],
    ['multi-field object return type', 'export const helper = <T extends { id: string }>(x: T): { ok: boolean; flag: boolean } => {\n  if (x.recipientFlag && true) return { ok: true, flag: false };\n  return { ok: false, flag: false };\n};\n'],
    ['function-type constraint', 'export const helper = <T extends (a: string) => boolean>(x: T) => {\n  if (x.recipientFlag && true) return 1;\n  return 0;\n};\n'],
  ])('passes GREEN when a TSX generic arrow with %s only branches outside JSX (review 6501241655)', (_n, body) => {
    const dir = fixture(Object.fromEntries([comp('GenericSemi.tsx', body)]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/JSX GATE/);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  // Critic review 6501241655: JSX whose child text contains ':' and is followed by a later
  // '=>' (array element, call argument, or closing tag) must not be read as a generic arrow.
  it.each([
    ['array element followed by an arrow', 'export const xs = ({ row }: any) => [\n  <Foo>(x): label {row.recipientFlag && <button />}</Foo>,\n  () => 1,\n];\n'],
    ['call argument followed by an arrow', 'export const xs = ({ row }: any) => pick(<Foo>(x): label {row.recipientFlag && <button />}</Foo>, () => 1);\n'],
    ['element followed by another element', 'export const xs = ({ row }: any) => [\n  <Foo>(x): label {row.recipientFlag && <button />}</Foo>,\n  <Bar />,\n];\n'],
    ['single element with colon in child text', 'export const A = ({ row }: any) => <Foo>(x): label {row.recipientFlag && <button />}</Foo>;\n'],
  ])('still fails RED on a JSX branch after a colon in child text (%s) (review 6501241655)', (_n, body) => {
    const dir = fixture(Object.fromEntries([comp('ColonJsx.tsx', body)]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/JSX GATE: src\/components\/ColonJsx\.tsx/);
  });

  it.each([
    ['comparison between identifiers', 'export function C(a: number, b: number) { const lt = a < b; return <i>{String(lt)}</i>; }\n'],
    ['generic call', 'declare function identity<T>(x: T): T;\nexport function G() { const xs = identity<Row>({ recipientFlag: true } && []); return <i>{String(xs)}</i>; }\n'],
  ])('does not treat a %s as JSX', (_n, body) => {
    const dir = fixture(Object.fromEntries([comp('Cmp.tsx', body)]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/JSX GATE/);
    expect(r.status).toBe(0);
  });

  it('ships a pure truth-table template and a single shared action-bar view (flex-nowrap, notices above buttons)', async () => {
    const t = await loadTemplate('review-row-actions.template.ts');
    const row = { recipientFlag: true };
    const opts = { isReadyTab: false, isAcknowledged: false, overrideAllowed: true, tab: 'review', hasApproveHandler: true };
    expect(t.getReviewRowActions(row, opts)).toEqual({ showWarningNotice: true, showApproveButton: true, showOverrideButton: false });
    expect(t.getReviewRowActions({ qualityCode: 1 }, opts).showOverrideButton).toBe(true);
    expect(t.getReviewRowActions({ qualityCode: 1 }, { ...opts, tab: 'missing' }).showOverrideButton).toBe(false);
    const fs = await import('node:fs');
    const view = fs.readFileSync(path.join(templates, 'RowActionBar.template.tsx'), 'utf8');
    expect(view).toContain('flex-nowrap');
    expect(view.indexOf('showWarningNotice')).toBeLessThan(view.indexOf('flex-nowrap'));
  });
});

describe('Overlay 3: zero-dependency leaf external-api-contracts template', () => {
  it('passes on valid payloads', async () => {
    const c = await loadTemplate('external-api-contracts.template.ts');
    expect(c.validateExternalContract({ sourceMode: 'STATIC', staticValue: 'x' })).toEqual({ ok: true, errors: [] });
    expect(c.validateExternalContract({ sourceMode: 'EXTRACTED', extractedZone: 'z' }).ok).toBe(true);
  });

  it('fails RED on contract drift: missing field, wrong field type, unknown status', async () => {
    const c = await loadTemplate('external-api-contracts.template.ts');
    expect(c.validateExternalContract({ staticValue: 'x' }).ok).toBe(false);
    expect(c.validateExternalContract({ sourceMode: 'STATIC', staticValue: 42 }).ok).toBe(false);
    const unknown = c.validateExternalContract({ sourceMode: 'LEGACY' });
    expect(unknown.ok).toBe(false);
    expect(unknown.errors.join(' ')).toMatch(/unknown status/);
    expect(c.validateExternalContract(null).ok).toBe(false);
  });

  it('fails RED when the contract module imports a non-leaf module', () => {
    const dir = fixture({
      'src/lib/external-api-contracts.ts': "import { useStore } from '../stores/app';\nexport const MODES = ['A'];\nexport const ok = useStore;\n",
      'src/stores/app.ts': 'export const useStore = 1;\n',
    }, { contracts: [{ module: 'src/lib/external-api-contracts.ts' }] });
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/CONTRACT NOT LEAF: src\/lib\/external-api-contracts\.ts imports \.\.\/stores\/app/);
  });

  it('passes when the contract module is a leaf with zero runtime imports', async () => {
    const fs = await import('node:fs');
    const tpl = path.join(templates, 'external-api-contracts.template.ts');
    if (!existsSync(tpl)) throw new Error('missing template external-api-contracts.template.ts');
    const dir = fixture({ 'src/lib/external-api-contracts.ts': fs.readFileSync(tpl, 'utf8') }, { contracts: [{ module: 'src/lib/external-api-contracts.ts' }] });
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});

describe('Overlay 3: contradiction / dead-branch scan', () => {
  const config = { contradictions: [{ id: 'dead-field-write', pattern: "updateItemField\\s*\\([^)]*['\"](?:qualityCode|senderFlag)['\"]" }] };

  it('fails RED on a handler branch that contradicts the live contract', () => {
    const dir = fixture({ 'src/lib/handler.ts': "declare function updateItemField(a: string, b: string): void;\nexport function h() { updateItemField('item', 'qualityCode'); }\n" }, config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/CONTRADICTION dead-field-write: src\/lib\/handler\.ts/);
  });

  it('passes GREEN when no contradicting branch remains', () => {
    const dir = fixture({ 'src/lib/handler.ts': "// updateItemField('item', 'qualityCode') removed after the live probe\nexport function h() { return 1; }\n" }, config);
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});

describe('Overlay 3: single warning-banner slot', () => {
  const config = { warningBanner: { marker: 'data-warning-banner', slotAttr: 'data-warning-slot', allowedSlot: 'footer', roots: ['src/components'] } };

  it('fails RED when the warning banner is duplicated in the preview area', () => {
    const dir = fixture(Object.fromEntries([
      comp('Footer.tsx', 'export const Footer = () => <div data-warning-banner data-warning-slot="footer" />;\n'),
      comp('Preview.tsx', 'export const Preview = () => <div data-warning-banner data-warning-slot="preview" />;\n'),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/WARNING BANNER/);
    expect(r.out).toMatch(/src\/components\/Preview\.tsx/);
  });

  it('reads the slot after an arrow-function prop that contains =>', () => {
    const dir = fixture(Object.fromEntries([
      comp('Footer.tsx', 'export const Footer = ({ dismiss }: any) => <div data-warning-banner onClick={() => dismiss()} data-warning-slot="footer" />;\n'),
    ]), config);
    const r = run(dir);
    expect(r.out).not.toMatch(/WARNING BANNER/);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });

  it('still fails RED when an arrow-function prop precedes a banner in the wrong slot', () => {
    const dir = fixture(Object.fromEntries([
      comp('Preview.tsx', 'export const Preview = ({ dismiss }: any) => <div data-warning-banner onClick={() => dismiss()} data-warning-slot="preview" />;\n'),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/slot preview, allowed slot is footer/);
  });

  it('passes GREEN with exactly one banner in the footer slot', () => {
    const dir = fixture(Object.fromEntries([
      comp('Footer.tsx', 'export const Footer = () => <div data-warning-banner data-warning-slot="footer" />;\n'),
      comp('Preview.tsx', 'export const Preview = () => <div />;\n'),
    ]), config);
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});

describe('Overlay 3: internal brand-leak scan', () => {
  const config = { brandLeaks: { roots: ['src/components'], patterns: ['InternalVendor', 'LegacyBrandName'] } };

  it('fails RED on an internal brand string in a user-facing component', () => {
    const dir = fixture(Object.fromEntries([
      comp('Banner.tsx', 'export const Banner = () => <p>Synced by InternalVendor</p>;\n'),
    ]), config);
    const r = run(dir);
    expect(r.status).toBe(1);
    expect(r.out).toMatch(/BRAND LEAK: src\/components\/Banner\.tsx/);
  });

  it('passes GREEN on clean user-facing copy', () => {
    const dir = fixture(Object.fromEntries([
      comp('Banner.tsx', 'export const Banner = () => <p>Synced</p>;\n'),
    ]), config);
    const r = run(dir);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});

describe('Overlays 2 & 3: this repo', () => {
  it('passes through the repo wrapper with RESULT PASS', () => {
    const r = run(repoRoot, wrapper);
    expect(r.out).toMatch(/RESULT PASS/);
    expect(r.status).toBe(0);
  });
});
