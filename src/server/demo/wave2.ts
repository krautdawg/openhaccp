import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { addDays, orgDay } from '../haccp/due.ts';
import { recordEntry } from '../haccp/entries.ts';
import { putBlob, sha256Of } from '../files/store.ts';
import { installCommonForAll } from '../packs/install.ts';
import { loadGrants, type Actor } from '../policy.ts';
import { newToken } from '../sensors/index.ts';
import { ingestReadings } from '../sensors/process.ts';
import { seedDemoLabels } from './labels.ts';

/** Marks an organisation that holds the demo kitchen of `seedDemoContent`; nothing is added anywhere else. */
const DEMO_UNIT = 'Hackfleisch-Theke';

/**
 * Wave-2 demo content: areas Küche and Lager, an incident, a Betriebsbegehung with one finding, a fridge sensor with
 * readings of the last 48 minutes (within the late grace, so its entry is not „nachgetragen“) and a document that expires in three weeks. Every part is added only when it is
 * missing, so this is safe on an organisation seeded before; it never deletes and never backdates an entry (entries
 * are recorded now, the sensor readings carry their own measuring time like any sensor buffer).
 */
export async function seedDemoWave2(db: Db, org: string, now = new Date()): Promise<string[]> {
  const added: string[] = [];
  const eq = Object.fromEntries((await db.selectFrom('equipment').select(['id', 'name', 'area_id']).where('organization_id', '=', org).where('archived_at', 'is', null).execute()).map((e) => [e.name, e]));
  if (!eq[DEMO_UNIT]) return added;
  // The server installs incident and Betriebsbegehung at start; the seed may run before it (compose runs it first).
  await installCommonForAll(db);
  const tpl = Object.fromEntries((await db.selectFrom('check_template').select(['id', 'key', 'area_id']).where('organization_id', '=', org).where('archived_at', 'is', null).execute()).map((t) => [t.key, t]));
  const admin = await db
    .selectFrom('app_user as u')
    .innerJoin('role_grant as g', 'g.user_id', 'u.id')
    .innerJoin('role as r', 'r.id', 'g.role_id')
    .select(['u.id', 'u.name', 'u.person_id'])
    .where('u.organization_id', '=', org)
    .where('r.builtin_key', '=', 'admin')
    .where('u.person_id', 'is not', null)
    .orderBy('u.created_at')
    .executeTakeFirst();
  if (!admin) return added;
  const owner: Actor = { kind: 'user', id: admin.id, userId: admin.id, name: admin.name, organizationId: org, grants: await loadGrants(db, admin.id) };
  const today = await orgDay(db, org, now);

  // ---------- Areas Küche and Lager at the default site; units and the daily cleaning get one where they have none ----------
  const settings = await db.selectFrom('haccp_settings').select('default_site_id').where('organization_id', '=', org).executeTakeFirst();
  const siteId = settings?.default_site_id ?? (await db.selectFrom('site').select('id').where('organization_id', '=', org).where('archived_at', 'is', null).orderBy('position').executeTakeFirst())?.id;
  if (siteId) {
    await db.transaction().execute(async (tx) => {
      const areas = Object.fromEntries((await tx.selectFrom('area').select(['id', 'name']).where('site_id', '=', siteId).where('archived_at', 'is', null).execute()).map((a) => [a.name, a.id]));
      for (const [position, [name, color]] of ([['Küche', 'blue'], ['Lager', 'green']] as const).entries()) {
        if (areas[name]) continue;
        const a = await tx.insertInto('area').values({ organization_id: org, site_id: siteId, name, color, position }).returning('id').executeTakeFirstOrThrow();
        await audit(tx, org, owner, { action: 'area.created', entityType: 'area', entityId: a.id, diff: { name: [null, name], siteId: [null, siteId] } });
        areas[name] = a.id;
        added.push(`Bereich ${name}`);
      }
      const units: Record<string, string> = { 'Kühlschrank 1': 'Küche', 'Kühlschrank 2': 'Küche', Fritteuse: 'Küche', [DEMO_UNIT]: 'Küche', Tiefkühler: 'Lager' };
      for (const [unit, area] of Object.entries(units)) {
        const e = eq[unit];
        if (!e || e.area_id) continue;
        await tx.updateTable('equipment').set({ area_id: areas[area]! }).where('id', '=', e.id).execute();
        await audit(tx, org, owner, { action: 'equipment.updated', entityType: 'equipment', entityId: e.id, diff: { areaId: [null, areas[area]!] } });
      }
      for (const [key, area] of [['cleaning_daily', 'Küche'], ['cleaning_weekly', 'Küche']] as const) {
        const t = tpl[key];
        if (!t || t.area_id) continue;
        await tx.updateTable('check_template').set({ area_id: areas[area]! }).where('id', '=', t.id).execute();
        await audit(tx, org, owner, { action: 'template.updated', entityType: 'template', entityId: t.id, diff: { areaId: [null, areas[area]!] } });
      }
    });
  }

  // ---------- One incident, recorded now by the owner ----------
  const hasIncident = await db.selectFrom('check_entry as e').innerJoin('check_template as t', 't.id', 'e.template_id').select('e.id').where('e.organization_id', '=', org).where('t.category', '=', 'incident').executeTakeFirst();
  if (!hasIncident && tpl.incident) {
    await recordEntry(db, owner, {
      templateId: tpl.incident.id,
      performedAt: now.toISOString(),
      values: { kind: 'equipment_failure', description: 'Die Tür von Kühlschrank 2 schließt nicht mehr ganz, die Dichtung ist unten eingerissen. Lena hat es beim Einräumen bemerkt.' },
      correctiveAction: { key: 'out_of_service' },
    });
    added.push('Vorfall');
  }

  // ---------- One Betriebsbegehung with one „Nein“: it becomes a finding ----------
  if (!(await db.selectFrom('finding').select('id').where('organization_id', '=', org).executeTakeFirst()) && tpl.internal_audit) {
    const v = await db.selectFrom('check_template_version').select('definition').where('template_id', '=', tpl.internal_audit.id).orderBy('version', 'desc').executeTakeFirstOrThrow();
    const fields = (v.definition as { fields: { key: string; type: string }[] }).fields;
    const values = Object.fromEntries(fields.filter((f) => f.type === 'yes_no').map((f) => [f.key, f.key !== 'bins_closed']));
    await recordEntry(db, owner, { templateId: tpl.internal_audit.id, performedAt: now.toISOString(), values, note: 'Deckel der Biotonne hinten im Hof schließt nicht, Ersatz ist bestellt.' });
    added.push('Betriebsbegehung mit Mangel');
  }

  // ---------- A sensor for Kühlschrank 1 with readings every 2 minutes over the last 48 minutes ----------
  const fridge = eq['Kühlschrank 1'];
  if (fridge && tpl.chill && !(await db.selectFrom('sensor_source').select('id').where('organization_id', '=', org).executeTakeFirst())) {
    // The token is never shown: whoever wants to send real values rotates it on the Sensoren page.
    const tok = newToken();
    const source = await db.transaction().execute(async (tx) => {
      const s = await tx
        .insertInto('sensor_source')
        .values({ organization_id: org, name: 'Kühlschrank 1', equipment_id: fridge.id, template_id: tpl.chill!.id, field_key: 'temp', token_prefix: tok.prefix, token_hash: tok.hash, created_by: admin.id })
        .returningAll()
        .executeTakeFirstOrThrow();
      await audit(tx, org, owner, { action: 'sensor_source.created', entityType: 'sensor_source', entityId: s.id, diff: { name: [null, s.name], equipment: [null, fridge.id], template: [null, tpl.chill!.id], field: [null, 'temp'] } });
      return s;
    });
    const readings = Array.from({ length: 24 }, (_, i) => ({ at: new Date(now.getTime() - (24 - i) * 2 * 60_000).toISOString(), value: Math.round((3.6 + Math.sin(i / 3) * 0.6) * 10) / 10 }));
    await ingestReadings(db, source, readings, now);
    added.push('Fühler Kühlschrank 1');
  }

  // ---------- A document that expires in three weeks ----------
  if (!(await db.selectFrom('file').select('id').where('organization_id', '=', org).where('valid_until', 'is not', null).executeTakeFirst())) {
    const bytes = Buffer.from(
      [
        'Nachweis Schädlingsbekämpfung (Beispiel für die Demo)',
        '',
        'Betrieb: Demo-Imbiss, Marktplatz 3, 12345 Musterstadt',
        'Dienstleister: Beispiel-Schädlingsschutz, Musterstadt',
        'Leistung: Kontrolle der Köderstellen 1 bis 4 im Lager und in der Küche, vierteljährlich',
        `Vertrag gültig bis: ${addDays(today, 21)}`,
      ].join('\n'),
      'utf8',
    );
    const sha = await putBlob(bytes);
    await db.transaction().execute(async (tx) => {
      const f = await tx.insertInto('file').values({ organization_id: org, folder_id: null, person_id: null, sha256: sha, size_bytes: bytes.length, mime_type: 'text/plain; charset=utf-8', name: 'Vertrag Schädlingsbekämpfung.txt', retain_until: null, valid_until: addDays(today, 21), uploaded_by: admin.id }).returning('id').executeTakeFirstOrThrow();
      await audit(tx, org, owner, { action: 'file.uploaded', entityType: 'file', entityId: f.id, diff: { name: [null, 'Vertrag Schädlingsbekämpfung.txt'], sha256: [null, sha256Of(bytes)], person: [null, null] } });
      await audit(tx, org, owner, { action: 'document.validity_updated', entityType: 'file', entityId: f.id, diff: { validUntil: [null, addDays(today, 21)] } });
    });
    added.push('Dokument mit Ablaufdatum');
  }
  // ---------- Two invented products with food labels, one of them outdated ----------
  if (await seedDemoLabels(db, org, owner)) added.push('Etiketten');
  return added;
}
