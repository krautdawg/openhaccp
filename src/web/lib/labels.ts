import { ACTION_LABEL, FIELD_LABEL, MODULE_LABEL } from '../../shared/access.ts';
import type { TextKey, Tx } from '../lang/index.ts';

/**
 * Labels of ids the server sends (modules, restricted fields, audit actions, access levels) in the interface
 * language. The catalog holds both languages; an id it does not know yet shows the shared German label, else the id.
 */
const label = (tx: Tx, key: string, fallback: string | undefined, id: string) => {
  const t = tx(key as TextKey);
  return t === key ? (fallback ?? id) : t;
};
export const moduleLabel = (tx: Tx, m: string) => label(tx, `settings.module.${m}`, MODULE_LABEL[m], m);
export const fieldLabel = (tx: Tx, f: string) => label(tx, `settings.field.${f}`, FIELD_LABEL[f], f);
export const actionLabel = (tx: Tx, a: string) => label(tx, `settings.action.${a}`, ACTION_LABEL[a], a);
export const levelLabel = (tx: Tx, l: 'none' | 'read' | 'write') => tx(`settings.level.${l}`);
