import { z } from 'zod';
import { email, levelSchema } from './auth.ts';

export const MODULE_LABEL: Record<string, string> = {
  persons: 'Personen',
  communication: 'Kommunikation',
  documents: 'Dokumente',
  settings: 'Einstellungen',
  audit: 'Protokoll',
  exports: 'Export',
  api: 'API',
  checks: 'Kontrollen',
  plan: 'Plan',
  deviations: 'Abweichungen',
  staff: 'Team',
  allergens: 'Allergene',
  suppliers: 'Lieferanten',
  haccp: 'HACCP-Konzept',
  labels: 'Etiketten',
};
export const FIELD_LABEL: Record<string, string> = { note: 'Notizen', birth_date: 'Geburtsdatum', email: 'E-Mail', phone: 'Telefon' };
export const LEVEL_LABEL = { none: 'Kein Zugriff', read: 'Lesen', write: 'Schreiben' } as const;

export const role = z.object({
  id: z.uuid(),
  name: z.string(),
  builtin: z.boolean(),
  permissions: z.record(z.string(), levelSchema),
  restrictedFields: z.array(z.string()),
});
export type Role = z.infer<typeof role>;

export const roleCreate = z.object({
  name: z.string().trim().min(2).max(80),
  permissions: z.record(z.string(), levelSchema),
  restrictedFields: z.array(z.string()).default([]),
});

export const grantInput = z.object({ roleId: z.uuid() });

export const user = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(['active', 'disabled']),
  invited: z.boolean(),
  lastLoginAt: z.string().nullable(),
  totpEnabled: z.boolean(),
  grants: z.array(z.object({ id: z.uuid(), roleId: z.uuid(), roleName: z.string() })),
});
export type User = z.infer<typeof user>;

export const userCreate = z.object({ name: z.string().trim().min(2).max(120), email, grants: z.array(grantInput).min(1, 'Mindestens eine Rolle.') });
export const userPatch = z.object({ name: z.string().trim().min(2).max(120).optional(), status: z.enum(['active', 'disabled']).optional(), grants: z.array(grantInput).min(1).optional() });
export const inviteResult = z.object({ user, inviteToken: z.string(), expiresAt: z.string(), mailed: z.boolean() });

export const effectivePermissions = z.object({
  modules: z.array(z.object({ module: z.string(), level: levelSchema })),
  restrictedFields: z.array(z.string()),
});

export const apiToken = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  roleId: z.uuid(),
  roleName: z.string(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
});
export const apiTokenCreate = z.object({
  name: z.string().trim().min(2).max(80),
  roleId: z.uuid(),
  expiresInDays: z.number().int().min(1).max(365).default(365),
});

export const auditEvent = z.object({ id: z.number(), at: z.string(), actor: z.string(), action: z.string(), entityType: z.string(), entityId: z.string().nullable(), diff: z.unknown() });
export const auditQuery = z.object({
  entityType: z.string().max(40).optional(),
  entityId: z.string().max(60).optional(),
  action: z.string().max(60).optional(),
  cursor: z.coerce.number().int().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export const ACTION_LABEL: Record<string, string> = {
  'organization.setup': 'Organisation eingerichtet',
  'consent.granted': 'Einwilligung erfasst',
  'consent.withdrawn': 'Einwilligung widerrufen',
  'person.legal_hold': 'Löschsperre gesetzt',
  'person.legal_hold_released': 'Löschsperre aufgehoben',
  'person.anonymised': 'Anonymisiert',
  'person.exported': 'Auskunft erstellt',
  'organization.update': 'Stammdaten der Organisation geändert',
    'auth.login': 'Angemeldet',
  'auth.login_failed': 'Anmeldung fehlgeschlagen',
  'auth.login_locked': 'Anmeldung gesperrt',
  'auth.invite_accepted': 'Einladung angenommen',
  'person.updated': 'Stammdaten geändert',
  'user.created': 'Zugang angelegt',
  'user.updated': 'Zugang geändert',
  'user.invited': 'Einladung erstellt',
  'role.created': 'Rolle angelegt',
  'role.updated': 'Rolle geändert',
  'role.deleted': 'Rolle gelöscht',
  'api_token.created': 'API-Schlüssel erstellt',
  'api_token.revoked': 'API-Schlüssel widerrufen',
  // Zweiter Faktor und Anmeldewege: ohne Label zeigt das Protokoll die rohe Kennung.
  'auth.totp_enabled': 'Zweiten Faktor eingerichtet',
  'auth.totp_failed': 'Code falsch',
  'auth.totp_reset': 'Zweiten Faktor zurückgesetzt',
  'auth.passkey_registered': 'Passkey eingerichtet',
  'auth.passkey_removed': 'Passkey entfernt',
  'auth.login_recovery_code': 'Angemeldet mit Wiederherstellungscode',
  'auth.step_up': 'Kritische Aktion bestätigt',
  'auth.step_up_recovery_code': 'Kritische Aktion mit Wiederherstellungscode bestätigt',
  'auth.step_up_failed': 'Bestätigung fehlgeschlagen',
  'auth.sessions_revoked': 'Anmeldungen beendet',
  'auth.login_oidc': 'Angemeldet über das Organisations-Konto',
  'auth.login_oidc_mfa': 'Angemeldet über das Organisations-Konto, zweiter Faktor vom Anbieter',
  'auth.oidc_linked': 'Organisations-Konto verknüpft',
  'auth.oidc_refused': 'Anmeldung über das Organisations-Konto abgelehnt',
  'settings.oidc': 'Anmeldung über das Organisations-Konto geändert',
  'person.created': 'Person angelegt',
  'person.archived': 'Person archiviert',
  'person.unarchived': 'Person wiederhergestellt',
  'person.letter': 'Brief erstellt',
  // OpenHACCP
  'equipment.created': 'Gerät angelegt',
  'equipment.updated': 'Gerät geändert',
  'equipment.archived': 'Gerät archiviert',
  'limit_profile.changed': 'Grenzwert geändert',
  'template.created': 'Vorlage angelegt',
  'template.updated': 'Vorlage geändert',
  'template.archived': 'Vorlage archiviert',
  'template.version_created': 'Neue Vorlagenversion',
  'closed_day.created': 'Ruhetag eingetragen',
  'closed_day.deleted': 'Ruhetag entfernt',
  'check.recorded': 'Kontrolle erfasst',
  'check.corrected': 'Kontrolle korrigiert',
  'due.skipped': 'Kontrolle übersprungen',
  'deviation.created': 'Abweichung erfasst',
  'deviation.updated': 'Abweichung ergänzt',
  'deviation.follow_up': 'Nachkontrolle angefordert',
  'deviation.closed': 'Abweichung abgeschlossen',
  'site.created': 'Standort angelegt',
  'site.updated': 'Standort geändert',
  'site.archived': 'Standort archiviert',
  'area.created': 'Bereich angelegt',
  'area.updated': 'Bereich geändert',
  'area.archived': 'Bereich archiviert',
  'station_profile.updated': 'Station eingestellt',
  'template.copied': 'Vorlage kopiert',
  'equipment.copied': 'Gerät kopiert',
  'due.created': 'Einmalige Kontrolle geplant',
  'due.postponed': 'Kontrolle verschoben',
  'due.area_completed': 'Bereich abgeschlossen',
  'sync.discarded': 'Wartenden Eintrag verworfen',
  'finding.created': 'Mangel erfasst',
  'finding.updated': 'Mangel geändert',
  'finding.closed': 'Mangel behoben',
  'notification_pref.updated': 'Benachrichtigungen eingestellt',
  'sensor_source.created': 'Fühler angelegt',
  'sensor_source.updated': 'Fühler geändert',
  'sensor_source.archived': 'Fühler archiviert',
  'sensor_source.token_rotated': 'Fühler-Token erneuert',
  'sensor_alarm.opened': 'Fühler-Alarm',
  'sensor_alarm.closed': 'Fühler-Alarm beendet',
  'document.validity_updated': 'Gültigkeit eines Dokuments geändert',
  'staff.updated': 'Mitarbeiter:in geändert',
  'staff.pin_set': 'PIN gesetzt',
  'staff.pin_locked': 'PIN gesperrt',
  'staff.pin_reset': 'PIN entsperrt',
  'staff_record.created': 'Nachweis erfasst',
  'staff_record.updated': 'Nachweis geändert',
  'supplier.created': 'Lieferant angelegt',
  'supplier.updated': 'Lieferant geändert',
  'supplier.archived': 'Lieferant archiviert',
  'dish.created': 'Gericht angelegt',
  'dish.updated': 'Gericht geändert',
  'dish.version_created': 'Allergenangaben geändert',
  'haccp_concept.draft_saved': 'HACCP-Konzept: Entwurf gespeichert',
  'haccp_concept.released': 'HACCP-Konzept freigegeben',
  'label_ingredient.created': 'Zutat angelegt',
  'label_ingredient.version_created': 'Zutat: neue Fassung',
  'label_ingredient.archived': 'Zutat archiviert',
  'label_recipe.created': 'Rezept angelegt',
  'label_recipe.version_created': 'Rezept: neue Fassung',
  'label_recipe.updated': 'Rezept geändert',
  'label_recipe.archived': 'Rezept archiviert',
  'food_label.created': 'Etikett angelegt',
  'food_label.updated': 'Etikett geändert',
  'food_label.released': 'Etikett freigegeben',
  'food_label.withdrawn': 'Etikett-Freigabe zurückgenommen',
  'food_label.archived': 'Etikett archiviert',
  'food_label.printed': 'Etikett gedruckt',
  'export.inspector_pdf': 'Kontroll-PDF erstellt',
  'export.csv': 'CSV-Export erstellt',
  'inspector_link.created': 'Prüf-Link erstellt',
  'inspector_link.revoked': 'Prüf-Link widerrufen',
  'inspector_link.used': 'Prüf-Link aufgerufen',
  'pack.installed': 'Vorlagenpaket installiert',
  'haccp_settings.updated': 'HACCP-Einstellungen geändert',
};

/**
 * "Mitarbeiter:in" → "Mitarbeiter:in (Kopie)", then "(Kopie 2)", …: a copy of a copy does not stack suffixes.
 * `word` is the suffix word in the interface language ("Kopie", "copy"); both are stripped from the base.
 */
export function copyName(name: string, roles: { name: string }[], word = 'Kopie') {
  const base = name.replace(/ \((?:Kopie|copy)(?: \d+)?\)$/, '');
  const taken = new Set(roles.map((r) => r.name));
  for (let n = 1; ; n++) {
    const suffix = ` (${word}${n === 1 ? '' : ` ${n}`})`;
    // Role names are at most 80 characters.
    const candidate = base.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}
