import { sql } from 'kysely';
import type { Db, LimitProfileTable } from '../db.ts';
import type { Selectable } from 'kysely';

const BFR_SICHER = 'https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf';
const TIER_LMHV = 'https://www.gesetze-im-internet.de/tier-lmhv/anlage_5.html';
const TLMV = 'https://www.gesetze-im-internet.de/tlmv/__2.html';

export interface DefaultProfile {
  key: string;
  label: string;
  min: number | null;
  max: number | null;
  /** Statutory profiles only get stricter: the API refuses a value beyond these. */
  loosestMin: number | null;
  loosestMax: number | null;
  basis: string;
  sourceUrl: string;
}

/** Default limit profiles of every organisation (design.md §7), each with its legal basis and an https source. */
export const DEFAULT_PROFILES: DefaultProfile[] = [
  { key: 'chilled', label: 'Kühlware allgemein', min: null, max: 7, loosestMin: null, loosestMax: null, basis: 'BfR „Sicher verpflegt“ Tab. 2; VO (EG) 852/2004 Anhang II Kap. IX Nr. 5', sourceUrl: BFR_SICHER },
  { key: 'meat', label: 'Fleisch', min: null, max: 7, loosestMin: null, loosestMax: 7, basis: 'Tier-LMHV Anlage 5', sourceUrl: TIER_LMHV },
  { key: 'poultry', label: 'Geflügelfleisch', min: null, max: 4, loosestMin: null, loosestMax: 4, basis: 'Tier-LMHV Anlage 5', sourceUrl: TIER_LMHV },
  { key: 'meat_preparation', label: 'Fleischzubereitungen', min: null, max: 4, loosestMin: null, loosestMax: 4, basis: 'Tier-LMHV Anlage 5', sourceUrl: TIER_LMHV },
  { key: 'offal', label: 'Innereien', min: null, max: 3, loosestMin: null, loosestMax: 3, basis: 'Tier-LMHV Anlage 5', sourceUrl: TIER_LMHV },
  { key: 'mince', label: 'Hackfleisch', min: null, max: 2, loosestMin: null, loosestMax: 2, basis: 'Tier-LMHV Anlage 5', sourceUrl: TIER_LMHV },
  { key: 'frozen', label: 'Tiefkühlware', min: null, max: -18, loosestMin: null, loosestMax: -18, basis: 'TLMV § 2; VO (EG) 37/2005', sourceUrl: TLMV },
  { key: 'frozen_cabinet', label: 'Tiefkühltruhe im Verkauf', min: null, max: -15, loosestMin: null, loosestMax: -15, basis: 'TLMV § 2 Abs. 4 (kurzzeitig bis 3 °C wärmer)', sourceUrl: TLMV },
  { key: 'hot_holding', label: 'Heißhalten', min: 65, max: null, loosestMin: 60, loosestMax: null, basis: 'BfR-Stellungnahme zum Heißhalten (mindestens 60 °C); 65 °C als verbreitete Vorgabe der Länder', sourceUrl: 'https://www.bfr.bund.de/cm/343/schutz-vor-lebensmittelbedingten-erkrankungen-beim-heisshalten-von-speisen.pdf' },
  { key: 'core', label: 'Kerntemperatur', min: 72, max: null, loosestMin: null, loosestMax: null, basis: 'BfR „Sicher verpflegt“ (72 °C, 2 Minuten)', sourceUrl: BFR_SICHER },
  { key: 'cook_chill', label: 'Cook & Chill', min: null, max: 4, loosestMin: null, loosestMax: null, basis: 'BfR „Sicher verpflegt“ (unter 4 °C in 90 Minuten)', sourceUrl: BFR_SICHER },
];

export type LimitProfile = Selectable<LimitProfileTable>;

/** Inserts version 1 of every default profile the organisation lacks. Idempotent; returns how many were added. */
export async function ensureDefaultProfiles(tx: Db, organizationId: string, createdBy: string | null = null) {
  const r = await tx
    .insertInto('limit_profile')
    .values(DEFAULT_PROFILES.map((p) => ({ organization_id: organizationId, key: p.key, version: 1, label: p.label, min_c: p.min, max_c: p.max, loosest_min_c: p.loosestMin, loosest_max_c: p.loosestMax, legal_basis: p.basis, source_url: p.sourceUrl, created_by: createdBy })))
    .onConflict((oc) => oc.doNothing())
    .executeTakeFirst();
  return Number(r.numInsertedOrUpdatedRows ?? 0);
}

/** The current (highest) version of every profile of the organisation, by key. */
export async function currentProfiles(db: Db, organizationId: string): Promise<Map<string, LimitProfile>> {
  const rows = await db
    .selectFrom('limit_profile')
    .selectAll()
    .where('organization_id', '=', organizationId)
    .where(({ eb, selectFrom }) => eb('version', '=', selectFrom('limit_profile as l2').select(sql<number>`max(l2.version)`.as('v')).whereRef('l2.organization_id', '=', 'limit_profile.organization_id').whereRef('l2.key', '=', 'limit_profile.key')))
    .execute();
  return new Map(rows.map((r) => [r.key, r]));
}

/** Why a new value for a statutory profile is refused, or null when it is allowed. */
export function looserThanAllowed(p: Pick<LimitProfile, 'loosest_min_c' | 'loosest_max_c' | 'legal_basis'>, min: number | null, max: number | null): string | null {
  if (p.loosest_max_c !== null && (max === null || max > p.loosest_max_c)) return `Höchstens ${p.loosest_max_c} °C nach ${p.legal_basis}; der Wert darf nur strenger werden.`;
  if (p.loosest_min_c !== null && (min === null || min < p.loosest_min_c)) return `Mindestens ${p.loosest_min_c} °C nach ${p.legal_basis}; der Wert darf nur strenger werden.`;
  return null;
}
