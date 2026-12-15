import { isNa } from '../../../../shared/haccp/fields.ts';
import type { Field } from '../../../../shared/haccp/fields.ts';
import type { Lang } from '../../../../shared/haccp/i18n.ts';
import type { Raw } from './FieldInput.tsx';

/** Languages whose number pads and habits use a point as decimal mark; the others type a comma. */
const POINT = new Set<Lang>(['en', 'ar']);

/** The form state of a correction: the values of the entry being corrected, so the person changes only what was wrong. */
export function rawFromEntry(fields: Field[], values: Record<string, unknown>, lang: Lang): Record<string, Raw> {
  const out: Record<string, Raw> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (v === undefined || v === null) continue;
    if (isNa(v)) out[f.key] = { na: true, reason: v.reason };
    else if (typeof v === 'number') out[f.key] = POINT.has(lang) ? String(v) : String(v).replace('.', ',');
    else if (typeof v === 'boolean' || typeof v === 'string') out[f.key] = v;
    else if (typeof v === 'object' && 'id' in v && 'name' in v) out[f.key] = { id: String(v.id), name: String(v.name) };
  }
  return out;
}
