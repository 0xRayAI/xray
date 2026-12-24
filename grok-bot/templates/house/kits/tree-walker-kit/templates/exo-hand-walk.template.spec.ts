// exo-hand-walk.template.spec.ts: Overlay 5 live browser Playwright E2E hand-walk template (#1466).
// Copy to e2e/exo-hand-walk.spec.ts and run it through the zero-skip gate:
//   npm run test:exo-e2e -- e2e/exo-hand-walk.spec.ts
// Enforces zero uncaught pageerrors, the 3-layer boundary proof, no soft-pass timeout fallbacks,
// and the Entry Point x Variant x Lifecycle matrix. Every matrix cell is a requiredTier: "live-walk"
// leaf in tree.json; unit-only receipts cannot clear these leaves.
import { test, expect, type Page } from '@playwright/test';

const BASE_URL = process.env.E2E_BASE_URL || 'http://127.0.0.1:4173';

// Entry Point x Variant x Lifecycle matrix. Enumerate EVERY entry point, EVERY supported variant, and
// EVERY lifecycle stage before calling a feature domain verified. Single-screen happy paths miss
// cross-entry-point state coercion bugs (for example, picking Variant B in a start picker and then
// opening an editor modal that collapses it back to Variant A).
export const ENTRY_POINTS = ['start-picker', 'editor-modal'] as const;
export const VARIANTS = ['variant-a', 'variant-b'] as const;
export const LIFECYCLES = ['create-apply', 'upload-mismatch', 'save-reload', 'final-artifact'] as const;

export type EntryPoint = (typeof ENTRY_POINTS)[number];
export type Variant = (typeof VARIANTS)[number];
export type Lifecycle = (typeof LIFECYCLES)[number];

export interface MatrixCell { entryPoint: EntryPoint; variant: Variant; lifecycle: Lifecycle; requiredTier: 'live-walk' }

export function matrixCells(): MatrixCell[] {
  const cells: MatrixCell[] = [];
  for (const entryPoint of ENTRY_POINTS) {
    for (const variant of VARIANTS) {
      for (const lifecycle of LIFECYCLES) {
        cells.push({ entryPoint, variant, lifecycle, requiredTier: 'live-walk' });
      }
    }
  }
  return cells;
}

// No soft-pass timeout fallbacks: poll until the check returns a non-null result, or fail loudly.
// Never return PASS because a timeout elapsed while the final artifact never rendered.
export async function pollUntilComplete<T>(
  check: () => Promise<T | null | undefined>,
  opts: { timeoutMs: number; intervalMs: number; label: string },
): Promise<T> {
  const deadline = Date.now() + opts.timeoutMs;
  for (;;) {
    const result = await check();
    if (result !== null && result !== undefined) return result;
    if (Date.now() >= deadline) {
      throw new Error(opts.label + ' did not complete within ' + opts.timeoutMs + 'ms (timeout is a failure, never a pass)');
    }
    await new Promise((r) => setTimeout(r, opts.intervalMs));
  }
}

export interface FinalArtifact { status: number; bytes: number; width?: number; height?: number; content?: string }

// Layer 3 assertion: real HTTP 200, non-zero artifact bytes, and expected dimensions/content.
export function assertFinalArtifact(a: FinalArtifact, want: { width?: number; height?: number; contentIncludes?: string } = {}): void {
  if (a.status !== 200) throw new Error('final artifact endpoint returned HTTP ' + a.status + ', expected 200');
  if (!(a.bytes > 0)) throw new Error('final artifact has ' + a.bytes + ' bytes, expected non-zero bytes');
  if (want.width !== undefined && a.width !== want.width) throw new Error('final artifact width ' + a.width + ' != ' + want.width);
  if (want.height !== undefined && a.height !== want.height) throw new Error('final artifact height ' + a.height + ' != ' + want.height);
  if (want.contentIncludes !== undefined && !(a.content ?? '').includes(want.contentIncludes)) {
    throw new Error('final artifact content does not include ' + JSON.stringify(want.contentIncludes));
  }
}

function trackErrors(page: Page) {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(String(err)));
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  return { pageErrors, consoleErrors };
}

// Registered only under the Playwright runner, so unit guardrails can import the helpers above.
if (!process.env.VITEST) test.describe('Overlay 5: eXo live hand-walk template', () => {
  for (const entryPoint of ENTRY_POINTS) {
    for (const variant of VARIANTS) {
      for (const lifecycle of LIFECYCLES) {
        test('walks ' + entryPoint + ' x ' + variant + ' x ' + lifecycle + ' with the 3-layer boundary proof', async ({ page }) => {
          const { pageErrors, consoleErrors } = trackErrors(page);

          // Layer 1 - UI interaction: real clicks, inputs, tabs, reload persistence, zero pageerrors.
          await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
          await expect(page.locator('#root')).not.toBeEmpty();
          // Drive the real entry point and pick the variant (never mock the core state transition):
          // await page.getByRole('button', { name: entryPoint }).click();
          // await page.getByRole('option', { name: variant }).click();
          // The chosen variant must survive the next entry point (no cross-entry-point coercion):
          // await expect(page.getByTestId('active-variant')).toHaveText(variant);

          // Layer 2 - live API / persistence round-trip: real HTTP 200 contract response or storage reload.
          // const apiRespPromise = page.waitForResponse((r) => r.url().includes('/api/items') && r.request().method() === 'POST');
          // ... trigger the lifecycle stage ('create-apply', 'upload-mismatch', 'save-reload') ...
          // const apiResp = await apiRespPromise;
          // expect(apiResp.status()).toBe(200);
          // expect(await apiResp.json()).toMatchObject({ status: 'ready' });
          // if (lifecycle === 'save-reload') { await page.reload(); await expect(page.getByTestId('active-variant')).toHaveText(variant); }

          // Layer 3 - final generated artifact: poll to completion (no soft-pass on timeout) and assert
          // real HTTP 200, non-zero bytes, and expected dimensions/content.
          // const artifact = await pollUntilComplete(async () => {
          //   const res = await page.request.get(BASE_URL + '/api/artifacts/latest');
          //   if (res.status() !== 200) return null;
          //   const body = await res.body();
          //   return { status: res.status(), bytes: body.byteLength };
          // }, { timeoutMs: 45000, intervalMs: 1000, label: 'final artifact' });
          // assertFinalArtifact(artifact);

          // Hard Overlay 4/5 runtime cleanliness assertions.
          expect(pageErrors, 'Uncaught pageerrors: ' + pageErrors.join('; ')).toEqual([]);
          expect(consoleErrors.filter((e) => !e.includes('favicon')), 'Unexpected console errors').toEqual([]);
        });
      }
    }
  }
});
