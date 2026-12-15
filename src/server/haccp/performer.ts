import type { Db } from '../db.ts';
import { Problem } from '../http/problem.ts';
import { isStation, type Actor } from '../policy.ts';
import { verifyPin } from './pin.ts';

export interface Performer {
  personId: string;
  via: 'personal' | 'station' | 'api';
  /** recorded_by_label: who saved it (the account or key), not who measured. */
  label: string;
}

/**
 * Who performed a check. A personal sign-in records as the person linked to the account (no PIN). A station account
 * or an API key must name the person and give their PIN; the PIN check commits its failure count on its own.
 */
export async function resolvePerformer(db: Db, actor: Actor, performer?: { personId: string; pin: string } | null): Promise<Performer> {
  if (actor.kind === 'user' && !isStation(actor)) {
    const u = await db.selectFrom('app_user').select('person_id').where('id', '=', actor.id).executeTakeFirstOrThrow();
    if (!u.person_id) throw new Problem(409, 'no-staff-person', 'Dein Zugang ist mit keiner Person im Team verknüpft.', 'Verknüpfe ihn unter Team, dann kannst Du Kontrollen erfassen.', { link: '/team' });
    const p = await db.selectFrom('person').select(['id', 'is_staff', 'staff_active', 'status', 'anonymised_at']).where('id', '=', u.person_id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
    if (!p || !p.is_staff || !p.staff_active || p.status !== 'active' || p.anonymised_at) throw new Problem(409, 'no-staff-person', 'Die mit Deinem Zugang verknüpfte Person ist nicht aktiv im Team.', 'Prüf die Verknüpfung unter Team.', { link: '/team' });
    return { personId: p.id, via: 'personal', label: actor.name };
  }
  if (!performer) throw new Problem(422, 'performer-required', 'Wer hat gemessen?', 'Tipp Deinen Namen an und gib Deine PIN ein.');
  await verifyPin(db, actor.organizationId, performer.personId, performer.pin);
  return { personId: performer.personId, via: actor.kind === 'token' ? 'api' : 'station', label: actor.kind === 'token' ? `API: ${actor.name}` : actor.name };
}
