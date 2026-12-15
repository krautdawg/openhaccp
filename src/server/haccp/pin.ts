import { audit } from '../audit.ts';
import { hashPassword, verifyPassword } from '../auth/password.ts';
import type { Db } from '../db.ts';
import { Problem } from '../http/problem.ts';

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MINUTES = 15;

/** Why a PIN is refused, or null: exactly 4 digits, not four equal digits, not a straight run up or down. */
export function pinProblem(pin: string): string | null {
  if (!/^\d{4}$/.test(pin)) return 'Die PIN hat genau 4 Ziffern.';
  const d = [...pin].map(Number);
  if (d.every((x) => x === d[0])) return 'Vier gleiche Ziffern sind zu leicht zu erraten.';
  const step = d[1]! - d[0]!;
  if ((step === 1 || step === -1) && d.every((x, i) => i === 0 || x - d[i - 1]! === step)) return 'Eine Zahlenfolge wie 1234 ist zu leicht zu erraten.';
  return null;
}

/** Argon2 like passwords. */
export function hashPin(pin: string) {
  const p = pinProblem(pin);
  if (p) throw new Problem(400, 'validation', 'Die PIN ist nicht erlaubt.', p, { errors: [{ field: 'pin', message: p }] });
  return hashPassword(pin);
}

// Verified against when the person is unknown, so a wrong person id costs as long as a wrong PIN.
let dummy: Promise<string> | undefined;

const invalid = () => new Problem(403, 'pin-invalid', 'Name oder PIN stimmt nicht.', 'Tipp Deinen Namen an und gib Deine PIN noch einmal ein.');

/**
 * Checks a staff member's PIN in its own transaction, so a failed try is counted even though the request fails.
 * Five wrong tries in a row lock the PIN for 15 minutes (`staff.pin_locked`); a right one resets the counter.
 * A wrong PIN and an unknown person get the same answer.
 */
export async function verifyPin(db: Db, organizationId: string, personId: string, pin: string, now = new Date()) {
  const outcome = await db.transaction().execute(async (tx) => {
    const p = await tx
      .selectFrom('person')
      .select(['id', 'pin_hash', 'pin_failed', 'pin_locked_until', 'is_staff', 'staff_active', 'status', 'anonymised_at'])
      .where('id', '=', personId)
      .where('organization_id', '=', organizationId)
      .forUpdate()
      .executeTakeFirst();
    const usable = p && p.is_staff && p.staff_active && p.status === 'active' && !p.anonymised_at;
    if (!usable) {
      await verifyPassword(await (dummy ??= hashPassword('0000-not-a-pin')), pin);
      return 'invalid' as const;
    }
    if (p.pin_locked_until && p.pin_locked_until > now) return { locked: p.pin_locked_until };
    if (!p.pin_hash) return 'missing' as const;
    if (await verifyPassword(p.pin_hash, pin)) {
      if (p.pin_failed) await tx.updateTable('person').set({ pin_failed: 0, pin_locked_until: null }).where('id', '=', p.id).execute();
      return 'ok' as const;
    }
    const fails = Math.min(p.pin_failed + 1, PIN_MAX_FAILS);
    if (fails >= PIN_MAX_FAILS) {
      const until = new Date(now.getTime() + PIN_LOCK_MINUTES * 60_000);
      await tx.updateTable('person').set({ pin_failed: 0, pin_locked_until: until }).where('id', '=', p.id).execute();
      await audit(tx, organizationId, null, { action: 'staff.pin_locked', entityType: 'person', entityId: p.id, diff: { lockedUntil: [null, until.toISOString()] } });
      return { locked: until };
    }
    await tx.updateTable('person').set({ pin_failed: fails }).where('id', '=', p.id).execute();
    return 'invalid' as const;
  });
  if (outcome === 'ok') return;
  if (outcome === 'invalid') throw invalid();
  if (outcome === 'missing') throw new Problem(403, 'pin-missing', 'Für Dich ist noch keine PIN gesetzt.', 'Frag die Küchenleitung.');
  const until = outcome.locked.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
  throw new Problem(423, 'pin-locked', 'Die PIN ist gesperrt.', `Fünfmal falsch eingegeben. Versuch es ab ${until} Uhr wieder, oder die Küchenleitung entsperrt sie.`, { lockedUntil: outcome.locked.toISOString() });
}

/** Lifts a lock and the failure count (`staff.pin_reset` is audited by the caller's route). */
export async function unlockPin(tx: Db, personId: string) {
  await tx.updateTable('person').set({ pin_failed: 0, pin_locked_until: null }).where('id', '=', personId).execute();
}
