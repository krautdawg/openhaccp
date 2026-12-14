import { z } from 'zod';
import { email, levelSchema } from './auth.ts';

export const MODULE_LABEL: Record<string, string> = {
  members: 'Mitglieder',
  groups: 'Gruppen',
  fees: 'Beiträge',
  invoices: 'Rechnungen',
  sepa: 'SEPA',
  banking: 'Bank',
  ledger: 'Buchhaltung',
  donations: 'Spenden',
  communication: 'Kommunikation',
  documents: 'Dokumente',
  events: 'Termine',
  settings: 'Einstellungen',
  audit: 'Protokoll',
  imports: 'Import und Export',
  api: 'API',
  proofs: 'Führungszeugnisse',
};
export const FIELD_LABEL: Record<string, string> = { iban: 'IBAN', note: 'Notizen', birth_date: 'Geburtsdatum', email: 'E-Mail', phone: 'Telefon', gender: 'Geschlecht' };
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

export const grantInput = z.object({ roleId: z.uuid(), scopeGroupIds: z.array(z.uuid()).min(1, 'Mindestens eine Gruppe oder keine Beschränkung (null).').max(100).nullish() });

export const user = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(['active', 'disabled']),
  invited: z.boolean(),
  lastLoginAt: z.string().nullable(),
  totpEnabled: z.boolean(),
  grants: z.array(z.object({ id: z.uuid(), roleId: z.uuid(), roleName: z.string(), scopeGroupIds: z.array(z.uuid()).nullable() })),
});
export type User = z.infer<typeof user>;

export const userCreate = z.object({ name: z.string().trim().min(2).max(120), email, grants: z.array(grantInput).min(1, 'Mindestens eine Rolle.') });
export const userPatch = z.object({ name: z.string().trim().min(2).max(120).optional(), status: z.enum(['active', 'disabled']).optional(), grants: z.array(grantInput).min(1).optional() });
export const inviteResult = z.object({ user, inviteToken: z.string(), expiresAt: z.string(), mailed: z.boolean() });

export const effectivePermissions = z.object({
  modules: z.array(z.object({ module: z.string(), level: levelSchema, scope: z.array(z.string()).nullable() })),
  restrictedFields: z.array(z.string()),
});

export const apiToken = z.object({
  id: z.uuid(),
  name: z.string(),
  prefix: z.string(),
  roleId: z.uuid(),
  roleName: z.string(),
  scopeGroupIds: z.array(z.uuid()).nullable(),
  expiresAt: z.string(),
  lastUsedAt: z.string().nullable(),
  revoked: z.boolean(),
});
export const apiTokenCreate = z.object({
  name: z.string().trim().min(2).max(80),
  roleId: z.uuid(),
  scopeGroupIds: z.array(z.uuid()).min(1).nullish(),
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
  'organization.setup': 'Verein eingerichtet',
  'consent.granted': 'Einwilligung erfasst',
  'consent.withdrawn': 'Einwilligung widerrufen',
  'person.legal_hold': 'Löschsperre gesetzt',
  'person.legal_hold_released': 'Löschsperre aufgehoben',
  'person.anonymised': 'Anonymisiert',
  'person.exported': 'Auskunft erstellt',
  'person.created': 'Person angelegt',
  'organization.update': 'Vereinsdaten geändert',
  'organization.logo_set': 'Vereinslogo hochgeladen',
  'organization.logo_deleted': 'Vereinslogo entfernt',
  'auth.login': 'Angemeldet',
  'auth.login_failed': 'Anmeldung fehlgeschlagen',
  'auth.login_locked': 'Anmeldung gesperrt',
  'auth.invite_accepted': 'Einladung angenommen',
  'member.created': 'Mitglied angelegt',
  'member.updated': 'Mitgliedschaft geändert',
  'person.updated': 'Stammdaten geändert',
  'member.resigned': 'Kündigung erfasst',
  'member.resignation_withdrawn': 'Kündigung zurückgenommen',
  'member.admitted': 'Aufgenommen',
  'member.rejected': 'Antrag abgelehnt',
  'member.status_changed': 'Status automatisch geändert',
  'member.group_added': 'Gruppe hinzugefügt',
  'member.group_ended': 'Gruppe beendet',
  'member.group_deleted': 'Gruppenzuordnung gelöscht',
  'member.export': 'Liste exportiert',
  'member.bulk.add_to_group': 'Sammelaktion: Gruppe hinzugefügt',
  'member.bulk.end_group': 'Sammelaktion: Gruppe beendet',
  'member.bulk.assign_fee': 'Sammelaktion: Beitrag zugeordnet',
  'group.created': 'Gruppe angelegt',
  'group.updated': 'Gruppe geändert',
  'group.archived': 'Gruppe archiviert',
  'group.unarchived': 'Gruppe wiederhergestellt',
  'user.created': 'Zugang angelegt',
  'user.updated': 'Zugang geändert',
  'user.invited': 'Einladung erstellt',
  'role.created': 'Rolle angelegt',
  'role.updated': 'Rolle geändert',
  'role.deleted': 'Rolle gelöscht',
  'api_token.created': 'API-Schlüssel erstellt',
  'api_token.revoked': 'API-Schlüssel widerrufen',
  'bank_account.created': 'Bankkonto angelegt',
  'bank_account.updated': 'Bankkonto geändert',
  'bank_import.created': 'Kontoauszug eingelesen',
  'bank_import.rolled_back': 'Kontoauszug zurückgerollt',
  'bank_transaction.allocated': 'Zahlung zugeordnet',
  'bank_transaction.ignored': 'Buchung abgehakt',
  'bank_transaction.unmatched': 'Zuordnung aufgehoben',
  'collection_item.returned': 'Rücklastschrift verbucht',
  'collection_run.downloaded': 'SEPA-Datei heruntergeladen',
  'collection_run.generated': 'SEPA-Datei erzeugt',
  'collection_run.released': 'Einzug freigegeben',
  'collection_run.submitted': 'Bei der Bank eingereicht',
  'fee_plan.created': 'Beitragsart angelegt',
  'fee_plan.deleted': 'Beitragsart gelöscht',
  'fee_plan.updated': 'Beitragsart geändert',
  'fee_plan.version_added': 'Neuer Beitragspreis',
  'fee_plan.version_changed': 'Beitragspreis geändert',
  'fee_plan.version_deleted': 'Beitragspreis gelöscht',
  'fee_plan.retired': 'Beitragsart stillgelegt',
  'fee_plan.reactivated': 'Beitragsart reaktiviert',
  'fee_run.cancelled': 'Beitragslauf aufgehoben',
  'fee_run.posted': 'Beitragslauf: Rechnungen ausgestellt',
  'fee_run.previewed': 'Beitragslauf-Vorschau erstellt',
  'invoice.cancelled': 'Rechnung storniert',
  'invoice.draft_deleted': 'Entwurf gelöscht',
  'invoice.drafted': 'Rechnungsentwurf angelegt',
  'invoice.draft_updated': 'Entwurf geändert',
  'invoice.dunning': 'Mahnstufe angewendet',
  'invoice.dunning_hold': 'Mahnpause gesetzt',
  'invoice.issued': 'Rechnung ausgestellt',
  'invoice.payment': 'Zahlung erfasst',
  'invoice.paypal_unallocated': 'PayPal-Zahlung ohne offene Rechnung (erstatten)',
  'invoice.payment_reversed': 'Zahlung zurückgenommen',
  'invoice.written_off': 'Ausgebucht',
  'mandate.created': 'SEPA-Mandat erfasst',
  'mandate.expired': 'SEPA-Mandat abgelaufen',
  'mandate.revoked': 'SEPA-Mandat widerrufen',
  'mandate.activated': 'SEPA-Mandat aktiviert',
  'mandate.requested': 'SEPA-Mandat angefordert',
  'mandate.notified': 'SEPA-Mandat mitgeteilt',
  'member.fee_assigned': 'Beitrag zugeordnet',
  'member.fee_ended': 'Beitrag beendet',
  'member.fee_paused': 'Beitrag pausiert',
  'member.fee_reduced': 'Beitrag befristet ermäßigt',
  'member.fee_adjustment_removed': 'Pause oder Ermäßigung entfernt',
  'member.fee_updated': 'Beitragszuordnung geändert',
  'member.fee_removed': 'Beitragszuordnung gelöscht',
  'member.payment_method': 'Zahlungsart geändert',
  'police_check.recorded': 'Führungszeugnis eingesehen',
  'police_check.deleted': 'Führungszeugnis-Einsicht gelöscht',
  'police_check.expired': 'Führungszeugnis-Einsichten gelöscht (Frist § 72a)',
  'police_check.settings': 'Gültigkeit Führungszeugnis geändert',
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
  'auth.login_oidc': 'Angemeldet über das Vereins-Konto',
  'auth.login_oidc_mfa': 'Angemeldet über das Vereins-Konto, zweiter Faktor vom Anbieter',
  'auth.oidc_linked': 'Vereins-Konto verknüpft',
  'auth.oidc_refused': 'Anmeldung über das Vereins-Konto abgelehnt',
  'settings.oidc': 'Anmeldung über das Vereins-Konto geändert',
  'settings.paypal': 'PayPal-Zugang geändert',
};

/** "Kassenwart" → "Kassenwart (Kopie)", then "(Kopie 2)", …: a copy of a copy does not stack suffixes. */
export function copyName(name: string, roles: { name: string }[]) {
  const base = name.replace(/ \(Kopie(?: \d+)?\)$/, '');
  const taken = new Set(roles.map((r) => r.name));
  for (let n = 1; ; n++) {
    const suffix = ` (Kopie${n === 1 ? '' : ` ${n}`})`;
    // Role names are at most 80 characters.
    const candidate = base.slice(0, 80 - suffix.length).trimEnd() + suffix;
    if (!taken.has(candidate)) return candidate;
  }
}
