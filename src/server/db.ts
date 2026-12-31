import { Kysely, PostgresDialect, type Generated, type ColumnType, type Selectable } from 'kysely';
import type { IngredientData } from '../shared/labels/ingredient.ts';
import type { LabelDraft, LabelSnapshot } from '../shared/labels/label.ts';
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
// NUMERIC (temperatures, numeric(5,1)) as a number; the chassis stores no money as numeric.
pg.types.setTypeParser(1700, (v) => Number(v));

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
  /** suite-landing-mcp-english: chosen interface language, null = none (the request decides). */
  ui_language: Generated<'de' | 'en' | null>;
  person_id: string | null;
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
  /** Whom the entry is about: the erasure empties it by this, also when its row is long gone. */
  person_id: string | null;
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
  is_staff: Generated<boolean>;
  staff_active: Generated<boolean>;
  kitchen_role: KitchenRole | null;
  initials: string | null;
  preferred_language: string | null;
  employed_from: string | null;
  employed_until: string | null;
  pin_hash: string | null;
  pin_set_at: Date | null;
  pin_failed: Generated<number>;
  pin_locked_until: Date | null;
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
  valid_until: string | null;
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

// ---------- OpenHACCP ----------

export type KitchenRole = 'owner' | 'kitchen_lead' | 'cook' | 'service' | 'helper' | 'trainee' | 'driver' | 'other';
export type BusinessTypeKey = 'restaurant' | 'imbiss' | 'food_truck' | 'bakery' | 'butcher' | 'catering' | 'farm_shop';
/** JSON columns: written as JSON strings or objects, read back parsed. */
type Json<T> = ColumnType<T, T | string, T | string>;

export interface HaccpSettingsTable {
  organization_id: string;
  business_type: BusinessTypeKey | null;
  onboarded_at: Date | null;
  late_grace_minutes: Generated<number>;
  ifsg_instruction_months: Generated<number>;
  lmhv_refresh_months: number | null;
  oral_allergen_notice: Generated<boolean>;
  default_site_id: string | null;
  daily_report_time: Generated<string>;
  reminder_minutes: Generated<number>;
  escalation_hours: Generated<number>;
  updated_at: Timestamp;
}

export interface LimitProfileTable {
  id: Generated<string>;
  organization_id: string;
  key: string;
  version: number;
  label: string;
  min_c: number | null;
  max_c: number | null;
  loosest_min_c: number | null;
  loosest_max_c: number | null;
  legal_basis: string;
  source_url: string;
  change_reason: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface EquipmentTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  kind: string;
  location: string | null;
  limit_profile_key: string | null;
  identifier: string | null;
  note: string | null;
  position: Generated<number>;
  /** Filled from the default site by a trigger when an insert names none. */
  site_id: Generated<string>;
  area_id: string | null;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CheckTemplateTable {
  id: Generated<string>;
  organization_id: string;
  key: string;
  name: string;
  category: string;
  scope: 'organization' | 'equipment';
  equipment_kinds: Generated<string[]>;
  schedule: Json<unknown>;
  current_version: Generated<number>;
  retention_years: Generated<number>;
  position: Generated<number>;
  active: Generated<boolean>;
  archived_at: Date | null;
  pack_key: string | null;
  /** null = every site */
  site_id: string | null;
  area_id: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CheckTemplateVersionTable {
  id: Generated<string>;
  organization_id: string;
  template_id: string;
  version: number;
  definition: Json<unknown>;
  change_note: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface CheckTemplateEquipmentTable {
  organization_id: string;
  template_id: string;
  equipment_id: string;
  created_at: Timestamp;
}

export interface ClosedDayTable {
  id: Generated<string>;
  organization_id: string;
  kind: 'weekly' | 'dates';
  weekday: number | null;
  date_from: string | null;
  date_to: string | null;
  reason: string | null;
  /** null = every site */
  site_id: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface PackInstallTable {
  id: Generated<string>;
  organization_id: string;
  pack_key: string;
  pack_version: string;
  result: Json<unknown>;
  installed_by: string | null;
  installed_at: Timestamp;
}

export type DueStatus = 'open' | 'done' | 'missed' | 'skipped';
export type DueOrigin = 'plan' | 'follow_up' | 'one_off' | 'sensor';
export type EntryVia = 'personal' | 'station' | 'api' | 'sensor';

export interface CheckDueTable {
  id: Generated<string>;
  organization_id: string;
  template_id: string;
  equipment_id: string | null;
  due_on: string;
  slot: string;
  window_start: Date;
  window_end: Date;
  status: Generated<DueStatus>;
  entry_id: string | null;
  skip_reason: string | null;
  resolved_at: Date | null;
  resolved_by: string | null;
  follow_up_of_deviation_id: string | null;
  /** Filled from the unit's or the default site by a trigger when an insert names none. */
  site_id: Generated<string>;
  origin: Generated<DueOrigin>;
  note: string | null;
  postponed_from: Date | null;
  postpone_reason: string | null;
  postponed_by: string | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface CheckEntryTable {
  id: Generated<string>;
  organization_id: string;
  seq: number;
  template_id: string;
  template_version_id: string;
  equipment_id: string | null;
  due_id: string | null;
  performed_at: Date;
  recorded_at: Date;
  performed_by_person_id: string | null;
  recorded_by_user_id: string | null;
  recorded_by_label: string;
  via: EntryVia;
  values: Json<Record<string, unknown>>;
  evaluation: Json<unknown>;
  outcome: 'ok' | 'deviation';
  corrective_action: Json<{ key?: string; text: string } | null>;
  late: boolean;
  corrects_entry_id: string | null;
  correction_reason: string | null;
  prev_hash: string;
  hash: string;
  canonical_version: Generated<1 | 2>;
  site_id: string | null;
  note: string | null;
  capture: Json<EntryCapture | null>;
  /** The device's client id of a queued entry (unique per organisation); not part of the hash. */
  client_entry_id: string | null;
}

/**
 * How an entry of canonical form 2 was captured (design.md D2); null = online. Absent keys are left out.
 * `agent` names the agent connection a person recorded it through (mode 'agent', or beside an offline capture).
 */
export interface EntryCapture {
  mode: 'offline' | 'sensor' | 'agent';
  agent?: string;
  deviceId?: string;
  queuedAt?: string;
  clockSkewMs?: number;
  matchedDue?: boolean;
  dueConflict?: 'done' | 'skipped';
  sourceId?: string;
  readingId?: string;
}

export interface DeviationTable {
  id: Generated<string>;
  organization_id: string;
  entry_id: string;
  template_id: string;
  equipment_id: string | null;
  detected_at: Date;
  summary: string;
  corrective_action: Json<{ key?: string; text: string }>;
  follow_up_required: Generated<boolean>;
  follow_up_due_id: string | null;
  follow_up_entry_id: string | null;
  note: string | null;
  status: Generated<'open' | 'closed'>;
  closed_at: Date | null;
  closed_by: string | null;
  close_note: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface StaffRecordTable {
  id: Generated<string>;
  organization_id: string;
  person_id: string;
  kind: 'ifsg_certificate' | 'ifsg_instruction' | 'lmhv_training' | 'other_training';
  done_on: string;
  next_due_on: string | null;
  issuer: string | null;
  topics: string | null;
  duration_minutes: number | null;
  exempt: Generated<boolean>;
  file_id: string | null;
  signature_file_id: string | null;
  note: string | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SupplierTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  products: string | null;
  approval_number: string | null;
  note: string | null;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DishTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  category: string | null;
  current_version: Generated<number>;
  position: Generated<number>;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface DishVersionTable {
  id: Generated<string>;
  organization_id: string;
  dish_id: string;
  version: number;
  allergens: Json<Record<string, { contains: boolean; source?: string }>>;
  recipe_note: string | null;
  valid_from: string;
  responsible: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface LabelIngredientTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  supplier_id: string | null;
  current_version: Generated<number>;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface LabelIngredientVersionTable {
  id: Generated<string>;
  organization_id: string;
  ingredient_id: string;
  version: number;
  data: Json<IngredientData>;
  confirmed_by: string | null;
  confirmed_name: string;
  created_at: Timestamp;
}

export interface LabelRecipeTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  dish_id: string | null;
  current_version: Generated<number>;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface LabelRecipeVersionTable {
  id: Generated<string>;
  organization_id: string;
  recipe_id: string;
  version: number;
  final_weight_g: number;
  waste_g: number;
  note: string | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface LabelRecipeItemTable {
  id: Generated<string>;
  organization_id: string;
  recipe_version_id: string;
  ingredient_version_id: string;
  position: number;
  amount_g: number;
  remaining_g: number | null;
  quid: boolean;
  quid_group: string | null;
  fruit: Generated<boolean>;
  created_at: Timestamp;
}

export interface FoodLabelTable {
  id: Generated<string>;
  organization_id: string;
  recipe_id: string;
  draft: Json<LabelDraft>;
  current_release_id: string | null;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface FoodLabelReleaseTable {
  id: Generated<string>;
  organization_id: string;
  label_id: string;
  number: number;
  recipe_version_id: string;
  snapshot: Json<LabelSnapshot>;
  sha256: string;
  released_by: string | null;
  released_name: string;
  released_at: Timestamp;
  created_at: Timestamp;
}

export interface FoodLabelWithdrawalTable {
  id: Generated<string>;
  organization_id: string;
  release_id: string;
  reason: string;
  withdrawn_by: string | null;
  withdrawn_name: string;
  created_at: Timestamp;
}

export interface FoodLabelPrintTable {
  id: Generated<string>;
  organization_id: string;
  release_id: string;
  date_text: string;
  lot: string | null;
  copies: number;
  layout: 'single' | 'a4';
  printed_by: string | null;
  printed_name: string;
  created_at: Timestamp;
}

export interface HaccpConceptVersionTable {
  id: Generated<string>;
  organization_id: string;
  version: number;
  status: Generated<'draft' | 'released'>;
  scope_note: string | null;
  change_note: string | null;
  valid_from: string | null;
  released_at: Date | null;
  released_by: string | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface HaccpConceptStepTable {
  id: Generated<string>;
  organization_id: string;
  concept_version_id: string;
  position: number;
  process_step: string;
  hazard: string;
  hazard_kind: 'biological' | 'chemical' | 'physical' | 'allergen';
  control_measure: string;
  classification: 'PRP' | 'oPRP' | 'CCP';
  critical_limit: string | null;
  monitoring: string | null;
  corrective_action: string | null;
  verification: string | null;
  responsible: string | null;
  template_id: string | null;
}

export interface InspectorLinkTable {
  id: Generated<string>;
  organization_id: string;
  token_hash: string;
  label: string;
  date_from: string;
  date_to: string;
  template_ids: string[] | null;
  include_staff: Generated<boolean>;
  /** null = every site */
  site_id: string | null;
  expires_at: Date;
  revoked_at: Date | null;
  use_count: Generated<number>;
  last_used_at: Date | null;
  created_by: string | null;
  created_at: Timestamp;
}

export interface SiteTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  street: string | null;
  postal_code: string | null;
  city: string | null;
  position: Generated<number>;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type AreaColor = 'slate' | 'blue' | 'green' | 'amber' | 'red' | 'violet';

export interface AreaTable {
  id: Generated<string>;
  organization_id: string;
  site_id: string;
  name: string;
  color: AreaColor | null;
  position: Generated<number>;
  archived_at: Date | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface StationProfileTable {
  user_id: string;
  organization_id: string;
  site_id: string;
  default_language: Generated<string>;
  languages: Generated<string[]>;
  updated_at: Timestamp;
}

export interface SyncReceiptTable {
  organization_id: string;
  client_id: string;
  device_id: string;
  user_id: string | null;
  status: 'recorded' | 'obsolete' | 'discarded';
  entry_id: string | null;
  created_at: Timestamp;
}

export interface FindingTable {
  id: Generated<string>;
  organization_id: string;
  entry_id: string;
  field_key: string;
  title: string;
  site_id: string;
  area_id: string | null;
  responsible: string | null;
  due_on: string | null;
  note: string | null;
  status: Generated<'open' | 'done'>;
  done_at: Date | null;
  done_by: string | null;
  done_note: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export type NotificationKind = 'deviation_alert' | 'due_reminder' | 'daily_report' | 'escalation' | 'sensor_alarm' | 'document_expiry';

export interface NotificationPrefTable {
  user_id: string;
  organization_id: string;
  kind: NotificationKind;
  enabled: boolean;
  updated_at: Timestamp;
}

export interface NotificationTable {
  id: Generated<string>;
  organization_id: string;
  user_id: string;
  kind: NotificationKind;
  dedupe_key: string;
  subject: string;
  body: string;
  status: Generated<'queued' | 'sending' | 'sent' | 'failed' | 'skipped'>;
  attempts: Generated<number>;
  next_attempt_at: Timestamp;
  claimed_at: Date | null;
  error: string | null;
  sent_at: Date | null;
  created_at: Timestamp;
}

export interface SensorSourceTable {
  id: Generated<string>;
  organization_id: string;
  name: string;
  equipment_id: string;
  template_id: string;
  field_key: string;
  token_prefix: string;
  token_hash: string;
  alarm_after_minutes: Generated<number>;
  silence_minutes: Generated<number>;
  last_seen_at: Date | null;
  last_value: number | null;
  archived_at: Date | null;
  created_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

export interface SensorReadingTable {
  id: Generated<string>;
  organization_id: string;
  source_id: string;
  measured_at: Date;
  received_at: Timestamp;
  value: number;
}

export interface SensorAlarmTable {
  id: Generated<string>;
  organization_id: string;
  source_id: string;
  kind: 'limit' | 'silent';
  opened_at: Timestamp;
  since: Date;
  peak_value: number | null;
  due_id: string | null;
  status: Generated<'open' | 'closed'>;
  closed_at: Date | null;
  close_reason: 'recovered' | 'acknowledged' | 'source_archived' | null;
  close_note: string | null;
  closed_by: string | null;
  created_at: Timestamp;
  updated_at: Timestamp;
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
  haccp_settings: HaccpSettingsTable;
  limit_profile: LimitProfileTable;
  equipment: EquipmentTable;
  check_template: CheckTemplateTable;
  check_template_version: CheckTemplateVersionTable;
  check_template_equipment: CheckTemplateEquipmentTable;
  closed_day: ClosedDayTable;
  pack_install: PackInstallTable;
  check_due: CheckDueTable;
  check_entry: CheckEntryTable;
  deviation: DeviationTable;
  staff_record: StaffRecordTable;
  supplier: SupplierTable;
  dish: DishTable;
  dish_version: DishVersionTable;
  label_ingredient: LabelIngredientTable;
  label_ingredient_version: LabelIngredientVersionTable;
  label_recipe: LabelRecipeTable;
  label_recipe_version: LabelRecipeVersionTable;
  label_recipe_item: LabelRecipeItemTable;
  food_label: FoodLabelTable;
  food_label_release: FoodLabelReleaseTable;
  food_label_withdrawal: FoodLabelWithdrawalTable;
  food_label_print: FoodLabelPrintTable;
  haccp_concept_version: HaccpConceptVersionTable;
  haccp_concept_step: HaccpConceptStepTable;
  inspector_link: InspectorLinkTable;
  site: SiteTable;
  area: AreaTable;
  station_profile: StationProfileTable;
  sync_receipt: SyncReceiptTable;
  finding: FindingTable;
  notification_pref: NotificationPrefTable;
  notification: NotificationTable;
  sensor_source: SensorSourceTable;
  sensor_reading: SensorReadingTable;
  sensor_alarm: SensorAlarmTable;
}

export type AppUser = Selectable<AppUserTable>;

export function createDb(connectionString: string) {
  const pool = new pg.Pool({ connectionString, max: 10 });
  // Without a listener a lost connection ends the whole process: idle ones report to the pool, those in use to their client.
  const lost = (err: Error) => console.error('database connection lost', err.message);
  pool.on('error', lost);
  pool.on('connect', (client) => void client.on('error', lost));
  return new Kysely<Database>({
    dialect: new PostgresDialect({ pool }),
  });
}

export type Db = Kysely<Database>;
