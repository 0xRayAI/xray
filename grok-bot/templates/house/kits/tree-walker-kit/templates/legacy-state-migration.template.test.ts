// legacy-state-migration.template.test.ts: Overlay 5 persisted legacy-state migration template (#1466).
// Copy to src/__tests__/legacy-state-migration.test.ts and wire rehydrateAppStore to your app's
// persisted store / storage rehydration helper. Proves that stale localStorage / persisted store
// snapshots from older deploys migrate cleanly on boot without throwing, crashing hydration, or
// reviving deprecated flags.
import { describe, it, expect, beforeEach } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const STORAGE_KEY = 'app-persisted-state-v1';
export const CURRENT_VERSION = 2;

// Fields written by older releases that must never come back after migration.
export const DEPRECATED_FIELDS = ['deprecatedReviewFlag'] as const;

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface AppState {
  activeItemId: string | null;
  selectedView: string;
  [key: string]: unknown;
}

export const DEFAULT_STATE: AppState = { activeItemId: null, selectedView: 'default' };

function defaultStorage(): KeyValueStorage {
  const g = globalThis as { localStorage?: KeyValueStorage };
  if (!g.localStorage) throw new Error('no localStorage available; pass a storage adapter');
  return g.localStorage;
}

// Replace the body with your app's real migration. Keep the contract: never throw, drop deprecated
// fields, fill fields added in newer releases with defaults, and clear corrupt snapshots.
export function rehydrateAppStore(storage: KeyValueStorage = defaultStorage()): AppState {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { ...DEFAULT_STATE };
  let parsed: any;
  try {
    parsed = JSON.parse(raw);
  } catch {
    storage.removeItem(STORAGE_KEY);
    return { ...DEFAULT_STATE };
  }
  const legacy = parsed && typeof parsed === 'object' && parsed.state && typeof parsed.state === 'object' ? parsed.state : {};
  const next: AppState = { ...DEFAULT_STATE, ...legacy };
  for (const field of DEPRECATED_FIELDS) delete next[field];
  if (typeof next.selectedView !== 'string') next.selectedView = DEFAULT_STATE.selectedView;
  storage.setItem(STORAGE_KEY, JSON.stringify({ version: CURRENT_VERSION, state: next }));
  return next;
}

// Regression guard for a migrated snapshot: throws when a deprecated flag survived or a field added
// in a newer release is missing.
export function assertMigratedSnapshot(state: Record<string, unknown>): void {
  for (const field of DEPRECATED_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(state, field)) throw new Error('migrated snapshot revived deprecated field ' + field);
  }
  for (const field of Object.keys(DEFAULT_STATE)) {
    if (state[field] === undefined) throw new Error('migrated snapshot is missing required field ' + field);
  }
}

// Register the suite only when this file runs as the test file itself, so guardrail tests can import
// the migration helpers without nesting a suite inside a test.
const runAsSuite = (() => {
  const here = path.resolve(fileURLToPath(import.meta.url));
  const current = expect.getState().testPath;
  return !current || path.resolve(current) === here;
})();

if (runAsSuite) describe('Overlay 5: Persisted legacy-state migration', () => {
  beforeEach(() => {
    (globalThis as { localStorage?: KeyValueStorage }).localStorage?.removeItem(STORAGE_KEY);
  });

  it('migrates legacy schema snapshots without throwing or reviving deprecated flags', () => {
    const legacySnapshot = {
      version: 1,
      state: {
        activeItemId: 'legacy-123',
        deprecatedReviewFlag: true,
        // Missing newer required fields introduced in v2+:
        // e.g. settings, filters, selectedView
      },
    };
    const storage = memoryStorage({ [STORAGE_KEY]: JSON.stringify(legacySnapshot) });
    const next = rehydrateAppStore(storage);
    expect(next.activeItemId).toBe('legacy-123');
    expect((next as Record<string, unknown>).deprecatedReviewFlag).toBeUndefined();
    expect(next.selectedView).toBe('default');
    expect(() => assertMigratedSnapshot(next)).not.toThrow();
  });

  it('recovers cleanly from corrupt JSON in storage without crashing boot', () => {
    const storage = memoryStorage({ [STORAGE_KEY]: '{not-valid-json' });
    let next: AppState | undefined;
    expect(() => { next = rehydrateAppStore(storage); }).not.toThrow();
    expect(next).toEqual(DEFAULT_STATE);
    expect(storage.getItem(STORAGE_KEY)).toBeNull();
  });
});

// In-memory storage so the template runs in any test environment. Swap in localStorage in a browser-like env.
export function memoryStorage(initial: Record<string, string> = {}): KeyValueStorage {
  const m = new Map(Object.entries(initial));
  return {
    getItem: (k) => (m.has(k) ? (m.get(k) as string) : null),
    setItem: (k, v) => { m.set(k, v); },
    removeItem: (k) => { m.delete(k); },
  };
}
