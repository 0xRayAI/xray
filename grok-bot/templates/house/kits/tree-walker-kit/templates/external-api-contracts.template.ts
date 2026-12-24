// external-api-contracts.template.ts: Overlay 3 zero-dependency leaf external API contract (#1465).
// Copy to src/lib/external-api-contracts.ts. ZERO runtime imports: this module is a leaf.
// When a live API probe disproves an assumption, update this contract, delete the contradicting
// handler branches, and add a contradiction pattern to scripts/ui-contracts.json in the same PR.

export const EXTERNAL_SOURCE_MODES = ['ACCOUNT', 'STATIC', 'EXTRACTED', 'DESIGN'] as const;
export type ExternalSourceMode = (typeof EXTERNAL_SOURCE_MODES)[number];

export const EXTERNAL_FIELD_PATHS = {
  SOURCE_MODE: 'profile.sourceMode',
  EXTRACTED_ZONE: 'profile.extractedZone',
  STATIC_VALUE: 'staticValue',
} as const;

export interface ExternalContractPayload {
  sourceMode: ExternalSourceMode;
  extractedZone?: string;
  staticValue?: string;
}

export interface ContractCheck {
  ok: boolean;
  errors: string[];
}

const KNOWN_KEYS = new Set(['sourceMode', 'extractedZone', 'staticValue']);

function isMode(v: unknown): v is ExternalSourceMode {
  return typeof v === 'string' && (EXTERNAL_SOURCE_MODES as readonly string[]).includes(v);
}

// Runtime drift validator: missing required field, wrong field type, unknown status, unknown key.
export function validateExternalContract(payload: unknown): ContractCheck {
  const errors: string[] = [];
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, errors: ['payload must be an object'] };
  }
  const p = payload as Record<string, unknown>;
  if (!('sourceMode' in p)) errors.push('missing field sourceMode');
  else if (!isMode(p.sourceMode)) errors.push('unknown status sourceMode=' + String(p.sourceMode));
  for (const k of ['extractedZone', 'staticValue']) {
    if (k in p && typeof p[k] !== 'string') errors.push(k + ' must be a string');
  }
  for (const k of Object.keys(p)) {
    if (!KNOWN_KEYS.has(k)) errors.push('unknown field ' + k);
  }
  return { ok: errors.length === 0, errors };
}
