import { z } from 'zod';
import { patchOf } from '../patch.ts';
import { ingredientData, parseMarks, type TextRun } from './ingredient.ts';
import { formatG, formatShare } from './calc.ts';
import { calculation, checkSeverity, printedNutrition, recipeItem, type Calculation, type PrintedNutrition } from './recipe.ts';

/** Food labels: draft, checks, frozen release, print. The label itself is always German. */

/** `blocked`: goods with labelling law of their own or without a fill quantity in grams (proposal.md, FPackV § 20). */
export const PRODUCT_GROUPS = {
  bread: { label: 'Brot und Kleingebäck' },
  fine_bakery: { label: 'Feine Backwaren' },
  pasta: { label: 'Teigwaren' },
  jam: { label: 'Konfitüre, Gelee, Marmelade' },
  honey: { label: 'Honig' },
  cereals: { label: 'Müsli und Getreideerzeugnisse' },
  snacks: { label: 'Riegel, Nüsse und Knabberwaren' },
  sweets: { label: 'Süßwaren ohne Schokolade' },
  dry_mix: { label: 'Backmischungen und Gewürzmischungen' },
  deli: { label: 'Feinkost und Salate' },
  ready_meal: { label: 'Fertiggerichte' },
  other: { label: 'Anderes Lebensmittel' },
  meat: { label: 'Fleisch und Wurst', blocked: true },
  milk: { label: 'Milch, Käse und Butter', blocked: true },
  fish: { label: 'Fisch', blocked: true },
  eggs: { label: 'Eier', blocked: true },
  drinks: { label: 'Saft, Mineralwasser und andere Getränke', blocked: true },
  liquid: { label: 'Flüssige Lebensmittel', blocked: true },
  chocolate: { label: 'Kakao- und Schokoladenerzeugnisse', blocked: true },
  coffee: { label: 'Kaffee', blocked: true },
  sugar: { label: 'Zuckerarten', blocked: true },
  supplement: { label: 'Nahrungsergänzung und Lebensmittel mit Vitaminzusatz', blocked: true },
  special: { label: 'Säuglings- und Spezialnahrung', blocked: true },
  novel: { label: 'Neuartige oder gentechnisch veränderte Lebensmittel', blocked: true },
  ice_cream: { label: 'Speiseeis', blocked: true },
  sauce: { label: 'Feinkostsoßen und Senf', blocked: true },
  concentrate: { label: 'Konzentrierte Suppen und Soßen', blocked: true },
  baking_aid: { label: 'Backpulver, Backhefe, Pudding- und Püreepulver', blocked: true },
  brine: { label: 'Ware in Aufgussflüssigkeit', blocked: true },
} as const satisfies Record<string, { label: string; blocked?: boolean }>;
export type ProductGroup = keyof typeof PRODUCT_GROUPS;
const productGroups = Object.keys(PRODUCT_GROUPS) as [ProductGroup, ...ProductGroup[]];

export const OMIT_REASONS = {
  direct_sale: 'Zum unmittelbaren Verkauf vorverpackt (§ 4 Abs. 1 LMIDV)',
  small_surface: 'Größte Oberfläche unter 25 cm² (Anhang V Nr. 18 LMIV)',
  annex_v_19: 'Handwerklich, kleine Menge, direkt oder lokal verkauft (Anhang V Nr. 19 LMIV)',
  annex_v_other: 'Andere Nummer in Anhang V LMIV',
} as const;
export type OmitReason = keyof typeof OMIT_REASONS;

const text = (max: number) => z.string().trim().max(max).default('');
const size = z.number().min(10).max(500);
/** Every field is always present: an empty text or null means „not given“, and the checks say what is missing. */
export const labelDraft = z.object({
  productName: text(160),
  /** Printed right beside the name: „aufgetaut“, „mit Süßungsmittel“, the kind of fruit. */
  nameAddition: text(200),
  productGroup: z.enum(productGroups).default('other'),
  netQuantityG: z.number().positive().max(100_000).nullable().default(null),
  dateKind: z.enum(['best_before', 'use_by']).default('best_before'),
  storage: text(300),
  usage: text(300),
  origin: text(300),
  extraStatements: z.array(z.string().trim().min(1).max(300)).max(10).default([]),
  operatorName: text(200),
  operatorAddress: text(300),
  omitWater: z.boolean().default(false),
  nutrition: z.enum(['show', 'omit']).default('show'),
  omitReason: z.enum(Object.keys(OMIT_REASONS) as [OmitReason, ...OmitReason[]]).nullable().default(null),
  /** The number in Annex V, for `annex_v_other`. */
  omitNote: text(200),
  showFibre: z.boolean().default(false),
  /** Statement on traces, and the note on the assessment behind it (never printed). */
  precaution: text(300),
  precautionNote: text(1000),
  largestSurfaceCm2: z.number().positive().max(10_000).nullable().default(null),
  widthMm: size.default(80),
  heightMm: size.default(60),
});
export type LabelDraft = z.infer<typeof labelDraft>;
export const labelDraftPatch = patchOf(labelDraft);
export type LabelDraftPatch = z.input<typeof labelDraftPatch>;
export const labelCreate = z.object({ recipeId: z.uuid(), draft: labelDraftPatch.optional() });
export type LabelCreate = z.input<typeof labelCreate>;

/** What is printed, in order. `ingredients` carries the allergen marks. */
export const labelContent = z.object({
  name: z.string(),
  nameAddition: z.string(),
  shares: z.array(z.string()),
  origin: z.string(),
  netQuantity: z.string(),
  ingredients: z.string(),
  precaution: z.string(),
  nutrition: printedNutrition.nullable(),
  extraStatements: z.array(z.string()),
  storage: z.string(),
  usage: z.string(),
  dateKind: z.enum(['best_before', 'use_by']),
  operator: z.string(),
});
export type LabelContent = z.infer<typeof labelContent>;

export const formatNet = (g: number | null) => (g === null ? '' : g >= 1000 ? `${formatG(g / 1000)} kg` : `${formatG(g)} g`);
export function buildContent(d: LabelDraft, c: Calculation, nutrition: PrintedNutrition): LabelContent {
  return {
    name: d.productName,
    nameAddition: d.nameAddition,
    shares: [...(d.productGroup === 'jam' && c.fruitPercent !== null ? [`hergestellt aus ${formatShare(c.fruitPercent)} g Früchten je 100 g`] : []), ...c.groups.map((g) => g.text)],
    origin: d.origin,
    netQuantity: formatNet(d.netQuantityG),
    ingredients: `Zutaten: ${c.list.map((l) => l.text).join(', ')}.`,
    precaution: d.precaution,
    nutrition: d.nutrition === 'show' ? nutrition : null,
    extraStatements: d.extraStatements,
    storage: d.storage,
    usage: d.usage,
    dateKind: d.dateKind,
    operator: [d.operatorName, d.operatorAddress].filter(Boolean).join(', '),
  };
}

export const NUTRITION_HEADING = 'Durchschnittliche Nährwerte je 100 g';
/** The rows of the table in the order of Annex XV. */
export const nutritionRows = (n: PrintedNutrition): { label: string; value: string; sub?: boolean }[] => [
  { label: 'Energie', value: n.energy },
  { label: 'Fett', value: n.fat },
  { label: 'davon gesättigte Fettsäuren', value: n.saturates, sub: true },
  { label: 'Kohlenhydrate', value: n.carbs },
  { label: 'davon Zucker', value: n.sugars, sub: true },
  ...(n.fibre === null ? [] : [{ label: 'Ballaststoffe', value: n.fibre }]),
  { label: 'Eiweiß', value: n.protein },
  { label: 'Salz', value: n.salt },
];

/** „mindestens haltbar bis 31.03.2027“, or without a date the place where it is stamped. */
export const dateLine = (kind: LabelDraft['dateKind'], date: string | null, place?: string | null) => `${kind === 'use_by' ? 'zu verbrauchen bis' : 'mindestens haltbar bis'} ${date ? date.split('-').reverse().join('.') : `siehe ${place}`}`;
/** The lot starts with „L“ (§ 1 LKV): „L 3“, „L-3“ and „l12“ already do, „Linz 3“ does not. */
export const lotLine = (lot: string) => (/^l[\s.:\d-]/i.test(lot) ? `L${lot.slice(1)}` : `L ${lot}`);

/** Text for an online shop (Art. 14): everything but date and lot, allergens in capitals and as `<strong>`. */
export function shopText(c: LabelContent): { text: string; html: string } {
  const lines: TextRun[][] = [
    [{ text: [c.name, c.nameAddition, ...c.shares].filter(Boolean).join(', '), bold: false }],
    [{ text: `Nettofüllmenge: ${c.netQuantity}`, bold: false }],
    parseMarks(c.ingredients),
    ...[c.precaution, c.nutrition ? `${NUTRITION_HEADING}: ${nutritionRows(c.nutrition).map((r) => `${r.label} ${r.value}`).join('; ')}` : '', ...c.extraStatements, c.origin, c.storage, c.usage, c.operator].filter(Boolean).map((t) => [{ text: t, bold: false }]),
  ];
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return {
    text: lines.map((l) => l.map((r) => (r.bold ? r.text.toLocaleUpperCase('de') : r.text)).join('')).join('\n'),
    html: lines.map((l) => `<p>${l.map((r) => (r.bold ? `<strong>${esc(r.text)}</strong>` : esc(r.text))).join('')}</p>`).join('\n'),
  };
}

/** `key` names one hint with its exact content; the release sends the keys of the confirmed ones back. */
export const labelCheck = z.object({ key: z.string(), code: z.string(), severity: checkSeverity, field: z.string().nullable(), message: z.string() });
export type LabelCheck = z.infer<typeof labelCheck>;
/** `summary` is the sentence to show when nothing is left to block or confirm, otherwise null. */
export const labelChecks = z.object({ checks: z.array(labelCheck), summary: z.string().nullable(), calculation, content: labelContent, /** Fingerprint of recipe version, ingredient versions, content and checks; the release sends it back. */ contentHash: z.string() });
export type LabelChecks = z.infer<typeof labelChecks>;

export const labelStatus = z.enum(['draft', 'released', 'changed', 'outdated', 'withdrawn']);
export type LabelStatus = z.infer<typeof labelStatus>;
const withdrawal = z.object({ reason: z.string(), name: z.string(), at: z.string() });
export const releaseInfo = z.object({ id: z.uuid(), number: z.number(), sha256: z.string(), releasedName: z.string(), releasedAt: z.string(), withdrawal: withdrawal.nullable() });
export const foodLabel = z.object({ id: z.uuid(), recipeId: z.uuid(), recipeName: z.string(), productName: z.string(), status: labelStatus, currentRelease: releaseInfo.nullable(), archivedAt: z.string().nullable(), updatedAt: z.string(), etag: z.string() });
export type FoodLabel = z.infer<typeof foodLabel>;
export const foodLabelList = z.array(foodLabel);
/** `newerRules` and `newerBls`: the release was made with an older version; a hint, never a reason to stop printing. */
export const foodLabelDetail = z.object({ label: foodLabel, draft: labelDraft, releases: z.array(releaseInfo), newerRules: z.boolean(), newerBls: z.boolean() });
export type FoodLabelDetail = z.infer<typeof foodLabelDetail>;

export const labelRelease = z.object({ /** `contentHash` of the checks the releasing person has seen. */ contentHash: z.string().length(64), confirmed: z.array(z.string().max(120)).max(500).default([]) });
export const labelWithdraw = z.object({ reason: z.string().trim().min(1).max(500) });

/** Font sizes in pt; `linear`: the nutrition values stand one after the other because the table did not fit. */
export const labelSizes = z.object({ basePt: z.number(), namePt: z.number(), netPt: z.number(), linear: z.boolean() });
export type LabelSizes = z.infer<typeof labelSizes>;
export const labelSnapshot = z.object({
  draft: labelDraft,
  recipe: z.object({ id: z.uuid(), name: z.string(), version: z.number(), finalWeightG: z.number(), wasteG: z.number(), items: z.array(recipeItem.omit({ outdated: true }).extend({ data: ingredientData })) }),
  calculation,
  content: labelContent,
  /** Every hint shown at the release, in German; those with `confirm` were confirmed by the releasing person. */
  hints: z.array(labelCheck),
  sizes: labelSizes,
  rulesVersion: z.string(),
  blsVersion: z.string(),
});
export type LabelSnapshot = z.infer<typeof labelSnapshot>;

export const labelPrint = z
  .object({
    /** null: the date is stamped on the pack; then its place and the lot are required. */
    date: z.iso.date().nullable(),
    datePlace: z.string().trim().max(80).optional(),
    lot: z.string().trim().max(60).optional(),
    copies: z.number().int().min(1).max(1000),
    layout: z.enum(['single', 'a4']),
  })
  .superRefine((b, ctx) => {
    if (b.date) return;
    const problem = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
    if (!b.datePlace) problem('datePlace', 'Ohne Datum steht auf dem Etikett, wo es aufgedruckt ist. Gib die Stelle an, zum Beispiel „Deckel“.');
    if (!b.lot) problem('lot', 'Ohne Datum mit Tag und Monat ist ein Los Pflicht.');
  });
export type LabelPrint = z.input<typeof labelPrint>;
export const printInfo = z.object({ id: z.uuid(), dateText: z.string(), lot: z.string().nullable(), copies: z.number(), layout: z.enum(['single', 'a4']), printedName: z.string(), createdAt: z.string() });
export type PrintInfo = z.infer<typeof printInfo>;
/** Why a release can be printed or not: only `current` can. */
export const releaseState = z.enum(['current', 'withdrawn', 'replaced', 'outdated', 'archived']);
export type ReleaseState = z.infer<typeof releaseState>;
/** `printable`: the latest release, not withdrawn, not outdated, label not archived. `notice` belongs beside the print button. */
export const releaseDetail = z.object({ release: releaseInfo, labelId: z.uuid(), printable: z.boolean(), state: releaseState, notice: z.string(), snapshot: labelSnapshot, prints: z.array(printInfo) });
export type ReleaseDetail = z.infer<typeof releaseDetail>;
export const shopTextResult = z.object({ state: releaseState, text: z.string(), html: z.string() });
