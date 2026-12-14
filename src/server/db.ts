import { Kysely, PostgresDialect, type Generated, type ColumnType, type Selectable } from 'kysely';
import type { SystemTemplateKey } from '../shared/mail.ts';
import pg from 'pg';

// DATE columns stay strings ("2026-03-01"): legal dates must never shift with time zones.
pg.types.setTypeParser(1082, (v) => v);
// TIMESTAMP WITHOUT TIME ZONE (wall-clock times) stays a string too.
pg.types.setTypeParser(1114, (v) => v);
// DATE[] as string arrays.
pg.types.setTypeParser(1182 as never, (v: string) => (v === '{}' ? [] : v.slice(1, -1).split(',')));
// BIGINT (money in cents, counts) fits a JS number for every realistic amount.
pg.types.setTypeParser(20, (v) => Number(v));

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;

export type Level = 'none' | 'read' | 'write';
export type RetentionClass = 'document' | 'voucher' | 'temporary';
export type JobKind = 'full_export';
export type CustomFieldType = 'text' | 'multiline' | 'number' | 'date' | 'checkbox' | 'select' | 'multiselect';
export type ConsentPurpose = 'newsletter' | 'photos' | 'phone_list' | 'other';
export type ConsentSource = 'form' | 'portal' | 'paper' | 'admin';

export interface OrganizationTable {
  id: Generated<string>;
  name: string;
  time_zone: Generated<string>;
  is_demo: Generated<boolean>;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  email: string | null;
  mail_from_name: string | null;
  mail_from_address: string | null;
  mail_reply_to: string | null;
  mail_per_minute: Generated<number>;
  mail_paused_reason: string | null;
  erase_after_months: Generated<number>;
  hostname: string | null;
  oidc_enabled: Generated<boolean>;
  oidc_issuer: string | null;
  oidc_client_id: string | null;
  oidc_client_secret_encrypted: string | null;
  oidc_label: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface AppUserTable {
  id: Generated<string>;
  organization_id: string;
  email: string;
  name: string;
  password_hash: string | null;
  status: Generated<'active' | 'disabled'>;
  failed_logins: Generated<number>;
  locked_until: Date | null;
  last_login_at: Date | null;
  invite_token_hash: string | null;
  invite_expires_at: Date | null;
  reset_token_hash: string | null;
  reset_expires_at: Date | null;
  password_changed_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  totp_enabled_at: Date | null;
  totp_last_step: number | null;
  passkey_count: Generated<number>;
  overview_layout: Generated<unknown>;
}

export interface WebauthnCredentialTable {
  id: Generated<string>;
  user_id: string;
  credential_id: string;
  public_key: Buffer;
  counter: Generated<number>;
  transports: string[] | null;
  device_label: string | null;
  backed_up: Generated<boolean>;
  created_at: Timestamp;
  last_used_at: Date | null;
}

export interface WebauthnChallengeTable {
  id: Generated<string>;
  user_id: string | null;
  purpose: 'register' | 'login' | 'step_up';
  challenge: string;
  created_at: Timestamp;
  expires_at: Date;
}

export interface SessionTable {
  token_hash: string;
  user_id: string;
  created_at: Timestamp;
  last_seen_at: Timestamp;
  expires_at: Date;
  user_agent: string | null;
  mfa_at: Date | null;
  mfa_oidc: Generated<boolean>;
}

export interface TotpRecoveryCodeTable {
  id: Generated<string>;
  user_id: string;
  code_hash: string;
  used_at: Date | null;
}

export interface OidcIdentityTable {
  id: Generated<string>;
  organization_id: string;
  issuer: string;
  subject: string;
  user_id: string;
  created_at: Generated<Date>;
}

export interface AuditEventTable {
  id: Generated<number>;
  organization_id: string;
  actor_user_id: string | null;
  actor_label: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  diff: unknown;
  at: Timestamp;
}

export interface NumberSequenceTable {
  organization_id: string;
  kind: string;
  year: number;
  next_value: number;
}

export interface RoleTable {
  id: Generated<string>;
  organization_id: string;
  builtin_key: string | null;
  name: string;
  permissions: Record<string, Level>;
  restricted_fields: Generated<string[]>;
  created_at: Timestamp;
}

export interface RoleGrantTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  role_id: string;
  created_at: Timestamp;
}

export interface ApiTokenTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  role_id: string;
  created_by: string | null;
  expires_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
  created_at: Timestamp;
}

export interface PersonTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'natural' | 'organisation'>;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
  birth_date: string | null;
  email: string | null;
  phone: string | null;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  country: Generated<string>;
  note: string | null;
  custom: Generated<Record<string, unknown>>;
  status: Generated<'active' | 'archived'>;
  legal_hold_reason: string | null;
  anonymised_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface ConsentTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  purpose: ConsentPurpose;
  label: string | null;
  source: ConsentSource;
  text_version: string | null;
  granted_at: Generated<Date>;
  withdrawn_at: Date | null;
  withdrawn_source: ConsentSource | null;
  created_by: string | null;
}

export interface ErasureLogTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  at: Generated<Date>;
}

export interface CustomFieldTable {
  id: Generated<string>;
  organization_id: string;
  key: string;
  label: string;
  type: CustomFieldType;
  options: Generated<string[]>;
  required: Generated<boolean>;
  position: Generated<number>;
  sensitive: Generated<boolean>;
  gdpr_relevant: Generated<boolean>;
  archived_at: Date | null;
  created_at: Generated<Date>;
}

export interface FolderTable {
  id: Generated<string>;
  organization_id: string;
  parent_id: string | null;
  name: string;
  created_at: Generated<Date>;
}

export interface FileTable {
  id: Generated<string>;
  organization_id: string;
  folder_id: string | null;
  person_id: string | null;
  sha256: string;
  size_bytes: number;
  mime_type: string;
  name: string;
  purpose: Generated<'document' | 'export' | 'signature'>;
  retention_class: Generated<RetentionClass>;
  retain_until: string | null;
  legal_hold: Generated<boolean>;
  previous_id: string | null;
  superseded_at: Date | null;
  temporary_since: Generated<Date | null>;
  uploaded_by: string | null;
  created_at: Generated<Date>;
}

export interface MailTemplateTable {
  id: Generated<string>;
  organization_id: string;
  key: SystemTemplateKey | null;
  name: string;
  subject: string;
  body: string;
  category: Generated<'notice' | 'newsletter'>;
  updated_at: Generated<Date>;
}

export interface MessageTable {
  id: Generated<string>;
  organization_id: string;
  kind: Generated<'free'>;
  category: Generated<'notice' | 'newsletter'>;
  subject: string;
  body: string;
  recipient_filter: unknown;
  status: Generated<'sending' | 'sent'>;
  created_by: string | null;
  created_by_label: string;
  created_at: Timestamp;
  finished_at: Date | null;
}

export interface DeliveryTable {
  id: Generated<string>;
  organization_id: string;
  message_id: string;
  person_id: string;
  email: string;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'bounced' | 'skipped'>;
  attempts: Generated<number>;
  claimed_at: Date | null;
  next_attempt_at: Generated<Date>;
  error: string | null;
  provider_id: string | null;
  sent_at: Date | null;
  created_at: Timestamp;
}

export interface SuppressionTable {
  id: Generated<string>;
  organization_id: string;
  email_hash: string;
  reason: 'unsubscribe' | 'bounce' | 'manual';
  created_at: Timestamp;
}

export interface TaskTable {
  id: Generated<string>;
  organization_id: string;
  title: string;
  note: string | null;
  due_on: string | null;
  assignee_user_id: string | null;
  person_id: string | null;
  done_at: Date | null;
  done_by: string | null;
  created_by: string;
  created_at: Generated<Date>;
}

export interface SavedViewTable {
  id: Generated<string>;
  organization_id: string;
  owner_id: string;
  name: string;
  params: string;
  shared_role_id: string | null;
  created_at: Generated<Date>;
}

export interface JobTable {
  id: Generated<string>;
  organization_id: string;
  kind: JobKind;
  status: Generated<'queued' | 'running' | 'done' | 'failed'>;
  progress: Generated<number>;
  detail: string | null;
  error: string | null;
  params: Generated<unknown>;
  result: unknown;
  result_file_id: string | null;
  attempts: Generated<number>;
  created_by: string | null;
  created_at: Generated<Date>;
  claimed_at: Date | null;
  finished_at: Date | null;
}

export interface WebhookTable {
  id: Generated<string>;
  organization_id: string;
  url: string;
  secret_encrypted: string;
  topics: string[];
  active: Generated<boolean>;
  created_at: Generated<Date>;
}

export interface WebhookDeliveryTable {
  id: Generated<string>;
  organization_id: string;
  webhook_id: string;
  event: string;
  entity_type: string;
  entity_id: string | null;
  occurred_at: Date;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed'>;
  attempts: Generated<number>;
  next_attempt_at: Generated<Date>;
  claimed_at: Date | null;
  response_status: number | null;
  error: string | null;
  sent_at: Date | null;
}

export interface IdempotencyKeyTable {
  organization_id: string;
  actor: string;
  key: string;
  route: string;
  request_hash: string;
  grants_hash: string | null;
  status_code: number | null;
  response: string | null;
  content_type: string | null;
  created_at: Generated<Date>;
}

export interface InstanceSettingTable {
  key: string;
  value: string;
  updated_at: Generated<Date>;
}

export interface OperatorEventTable {
  id: Generated<string>;
  at: Generated<Date>;
  action: 'tenant.exported' | 'tenant.purged';
  organization_id: string;
  hostname: string | null;
  detail: unknown;
}

export interface Database {
  organization: OrganizationTable;
  app_user: AppUserTable;
  session: SessionTable;
  totp_recovery_code: TotpRecoveryCodeTable;
  webauthn_credential: WebauthnCredentialTable;
  webauthn_challenge: WebauthnChallengeTable;
  oidc_identity: OidcIdentityTable;
  audit_event: AuditEventTable;
  number_sequence: NumberSequenceTable;
  role: RoleTable;
  role_grant: RoleGrantTable;
  api_token: ApiTokenTable;
  person: PersonTable;
  consent: ConsentTable;
  erasure_log: ErasureLogTable;
  custom_field: CustomFieldTable;
  folder: FolderTable;
  file: FileTable;
  mail_template: MailTemplateTable;
  message: MessageTable;
  delivery: DeliveryTable;
  suppression: SuppressionTable;
  task: TaskTable;
  saved_view: SavedViewTable;
  job: JobTable;
  webhook: WebhookTable;
  webhook_delivery: WebhookDeliveryTable;
  idempotency_key: IdempotencyKeyTable;
  instance_setting: InstanceSettingTable;
  operator_event: OperatorEventTable;
}

export type AppUser = Selectable<AppUserTable>;

export function createDb(connectionString: string) {
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool: new pg.Pool({ connectionString, max: 10 }) }),
  });
}

export type Db = Kysely<Database>;
