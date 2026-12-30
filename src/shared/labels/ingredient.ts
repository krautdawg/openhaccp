import { z } from 'zod';
import { ALLERGEN, ALLERGENS, type AllergenKey } from '../haccp/labels.ts';

/** Ingredients of food labels: label text with allergen marks, values per 100 g with their state, source and the 14 groups. */

export const NUTRIENTS = ['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt', 'fibre', 'polyols', 'alcohol', 'acids', 'water'] as const;
export type Nutrient = (typeof NUTRIENTS)[number];
export const NUTRIENT_LABEL: Record<Nutrient, string> = { fat: 'Fett', saturates: 'gesättigte Fettsäuren', carbs: 'Kohlenhydrate', sugars: 'Zucker', protein: 'Eiweiß', salt: 'Salz', fibre: 'Ballaststoffe', polyols: 'mehrwertige Alkohole', alcohol: 'Alkohol', acids: 'organische Säuren', water: 'Wasser' };

/** `trace` and `below_limit` count as 0 and stay visible; `missing` is never treated as a known 0. */
export const VALUE_STATES = ['value', 'trace', 'below_limit', 'missing'] as const;
export const INGREDIENT_KINDS = ['plain', 'water', 'volatile', 'compound', 'additive'] as const;
export type IngredientKind = (typeof INGREDIENT_KINDS)[number];
/** Annex VII Part C of Regulation (EU) 1169/2011: the 24 class names. */
export const ADDITIVE_CLASSES = ['Antioxidationsmittel', 'Backtriebmittel', 'Emulgator', 'Farbstoff', 'Festigungsmittel', 'Feuchthaltemittel', 'Füllstoff', 'Geliermittel', 'Geschmacksverstärker', 'Komplexbildner', 'Konservierungsstoff', 'Mehlbehandlungsmittel', 'modifizierte Stärke', 'Säuerungsmittel', 'Säureregulator', 'Schaummittel', 'Schaumverhüter', 'Schmelzsalz', 'Stabilisator', 'Süßungsmittel', 'Treibgas', 'Trennmittel', 'Überzugsmittel', 'Verdickungsmittel'] as const;

interface AllergenName { label: string; words: RegExp[] }
/** The cereals and nuts Annex II names. Spelt, khorasan and durum need „Weizen“ as well (2017/C 428/01 no. 8 and 9). */
const WHEAT = /(?<!buch)weizen/i;
export const ALLERGEN_NAMES = {
  gluten: {
    wheat: { label: 'Weizen', words: [WHEAT] },
    spelt: { label: 'Dinkel', words: [/dinkel/i, WHEAT] },
    khorasan: { label: 'Khorasan-Weizen', words: [/khorasan/i, WHEAT] },
    durum: { label: 'Hartweizen (Durum)', words: [/durum|hartweizen/i, WHEAT] },
    rye: { label: 'Roggen', words: [/roggen/i] },
    barley: { label: 'Gerste', words: [/gerste/i] },
    oats: { label: 'Hafer', words: [/hafer/i] },
  },
  nuts: {
    almond: { label: 'Mandeln', words: [/mandel/i] },
    hazelnut: { label: 'Haselnüsse', words: [/haseln[uü]ss/i] },
    walnut: { label: 'Walnüsse', words: [/waln[uü]ss/i] },
    cashew: { label: 'Kaschunüsse', words: [/kaschun[uü]ss/i] },
    pecan: { label: 'Pecannüsse', words: [/pe[ck]ann[uü]ss/i] },
    brazil: { label: 'Paranüsse', words: [/paran[uü]ss/i] },
    pistachio: { label: 'Pistazien', words: [/pistazie/i] },
    macadamia: { label: 'Macadamianüsse', words: [/macadamia|queenslandn[uü]ss/i] },
  },
} as const satisfies Partial<Record<AllergenKey, Record<string, AllergenName>>>;
const namesOf = (k: AllergenKey): Record<string, AllergenName> | undefined => (k === 'gluten' || k === 'nuts' ? ALLERGEN_NAMES[k] : undefined);

/** A mark of the group must contain one of these words: Art. 21(1) wants the name of Annex II, „Butter“ alone is not enough. */
const GROUP_WORDS: Record<Exclude<AllergenKey, 'gluten' | 'nuts'>, RegExp> = {
  crustaceans: /krebstier/i,
  eggs: /(?<!\p{L})ei(?!\p{L})|(?<!\p{L})ei(er|gelb|weiß|klar|dotter|pulver)|(voll|hühner)ei/iu,
  fish: /(?<!tinten)fisch/i,
  peanuts: /erdn[uü]ss/i,
  soy: /soja/i,
  milk: /(?<!kokos|mandel|soja|hafer|reis)milch(?!säure)|la[kc]tose/i,
  celery: /sellerie/i,
  mustard: /senf/i,
  sesame: /sesam/i,
  sulphites: /sulfit|schwefeldioxid/i,
  lupin: /lupine/i,
  molluscs: /weichtier/i,
};

/** What must stand in a highlight when an answer is „yes“: one entry per named cereal or nut, else one for the group. */
export function allergenNeeds(k: AllergenKey, a: { contains: boolean; names?: string[] }): { name: string | null; label: string; words: RegExp[] }[] {
  if (!a.contains) return [];
  const names = namesOf(k);
  if (!names) return [{ name: null, label: ALLERGEN[k], words: [GROUP_WORDS[k as keyof typeof GROUP_WORDS]] }];
  return (a.names ?? []).filter((n) => names[n]).map((n) => ({ name: n, label: names[n]!.label, words: names[n]!.words }));
}
/** Every word that names an allergen of Annex II, so that a tap on „Weizenmehl“ can highlight „Weizen“ alone. */
export const ALLERGEN_WORDS: RegExp[] = [...Object.values(ALLERGEN_NAMES.gluten), ...Object.values(ALLERGEN_NAMES.nuts)].flatMap((n) => [...n.words] as RegExp[]).concat(Object.values(GROUP_WORDS));

/** Words that name the group even where they usually mean something else: „Buchweizen“, „Kokosmilch“, „Muskatnuss“ need a deliberate exception. */
const BROAD: Partial<Record<AllergenKey, RegExp[]>> = { gluten: [/weizen/i], nuts: [/(?<!erd|ge)n[uü]ss/i], milk: [/milch(?!säure)/i], fish: [/fisch/i] };
const wordsOf = (k: AllergenKey): RegExp[] => [...(namesOf(k) ? Object.values(namesOf(k)!).flatMap((n) => n.words) : [GROUP_WORDS[k as keyof typeof GROUP_WORDS]]), ...(BROAD[k] ?? [])];

/**
 * Foods that usually come from the group without naming it: „Sahne“, „Tofu“. They only count while the group is answered
 * „no“; with „yes“ the name of Annex II has to be highlighted anyway. The list is a help and can never be complete.
 */
const TYPICAL: Partial<Record<AllergenKey, RegExp>> = {
  gluten: /gluten(?!frei)|seitan|(?<!mais|reis)grieß|couscous|bulgur|grünkern|(?<!\p{L})(emmer|einkorn)|triticale|(?<!sch)malz|paniermehl|semmelbrösel|kamut/iu,
  crustaceans: /garnele|krabbe|shrimp|hummer|scampi|languste/i,
  eggs: /eischnee|mayonnaise|majonäse|baiser|lysozym/i,
  fish: /lachs|hering|sardelle|sardine|anchovis|makrele|forelle|kabeljau|surimi/i,
  soy: /tofu|tempeh|edamame|(?<!\p{L})miso(?!\p{L})|(?<!sonnenblumen|raps)lecithin/iu,
  milk: /(?<!kakao|erdnuss|nuss|mandel|cashew|shea)butter(?!nu|säure)|sahne|(?<!\p{L})rahm|quark|käse|jogh?urt|molke|mozzarella|parmesan|mascarpone|ricotta|(?<!\p{L})feta|[ck]asein|(?<!\p{L})ghee|schmand|kefir/iu,
  nuts: /marzipan|nou?gat|krokant|cashew/i,
  sesame: /tahin|hummus/i,
  sulphites: /(?<!\p{L})E[ -]?22[0-8](?!\d)|geschwefelt/iu,
  molluscs: /muschel|tintenfisch|kalmar|auster(?!npilz|nseitling)/i,
};

export interface TextRun { text: string; bold: boolean }
/** `[[Weizen]]mehl` → bold „Weizen“, plain „mehl“. */
export function parseMarks(s: string): TextRun[] {
  return s.split(/(\[\[[^[\]]+\]\])/).filter(Boolean).map((p) => (p.startsWith('[[') && p.endsWith(']]') ? { text: p.slice(2, -2), bold: true } : { text: p, bold: false }));
}
export const plainText = (s: string) => parseMarks(s).map((r) => r.text).join('');

/** Lower case, umlauts and ß folded, plural endings cut: „Haselnüsse“ and „Haselnussbrot“ share „haselnuss“. */
export const fold = (s: string) => s.toLowerCase().replace(/ß/g, 'ss').normalize('NFD').replace(/\p{M}/gu, '');
export const stem = (word: string) => fold(word).replace(/(?<=\w{4})(en|e|n)$/, '');

/** A word that names an allergen but does not mean one in this ingredient: „Kokosmilch“ for milk. */
const allergenException = z.object({ allergen: z.enum(ALLERGENS), word: z.string().trim().min(1).max(100) });
export interface UnmarkedAllergen { field: 'labelText' | 'subText'; allergen: AllergenKey; /** The whole word of the text. */ word: string; /** Names a food that usually comes from the group, not the group itself. */ typical: boolean; excepted: boolean }
/**
 * Every word of the label text that names an allergen of Annex II and is not highlighted, each word once per group;
 * for a group answered „no“ also the foods that usually come from it.
 * The form, the schema and the checks of a release all use this function.
 */
export function unmarkedAllergens(d: { labelText: string; subText?: string; allergens?: Partial<Record<AllergenKey, { contains: boolean | null }>>; exceptions?: { allergen: AllergenKey; word: string }[] }): UnmarkedAllergen[] {
  const out: UnmarkedAllergen[] = [];
  for (const field of ['labelText', 'subText'] as const) {
    const runs = parseMarks(d[field] ?? '');
    const plain = runs.map((r) => r.text).join('');
    let at = 0;
    const bold = runs.map((r) => ({ ...r, from: at, to: (at += r.text.length) })).filter((r) => r.bold);
    for (const allergen of ALLERGENS) {
      const words = wordsOf(allergen);
      const typical = d.allergens?.[allergen]?.contains === false ? TYPICAL[allergen] : undefined;
      for (const re of typical ? [...words, typical] : words) for (const m of plain.matchAll(new RegExp(re.source, `${re.flags}g`))) {
        const to = m.index + m[0].length;
        if (bold.some((b) => b.from < to && b.to > m.index && words.some((w) => w.test(b.text)))) continue;
        const word = /[\p{L}\p{N}-]*$/u.exec(plain.slice(0, m.index))![0] + m[0] + /^[\p{L}\p{N}-]*/u.exec(plain.slice(to))![0];
        const same = (w: string) => w.toLowerCase() === word.toLowerCase();
        if (!out.some((o) => o.allergen === allergen && same(o.word))) out.push({ field, allergen, word, typical: re === typical, excepted: (d.exceptions ?? []).some((e) => e.allergen === allergen && same(e.word)) });
      }
    }
  }
  return out;
}

const text = (max: number) => z.string().trim().max(max);
const amount = z.number().min(0).max(100);
const reading = z.object({ state: z.enum(VALUE_STATES), amount: amount.optional() });
export type Reading = z.infer<typeof reading>;
export const nutrientValue = reading.extend({ /** Where an entered value comes from. */ note: z.string().optional(), /** The BLS value a person replaced. */ blsValue: reading.optional() });
export type NutrientValue = z.infer<typeof nutrientValue>;
const byNutrient = <T extends z.ZodType>(t: T) => z.object(Object.fromEntries(NUTRIENTS.map((k) => [k, t])) as Record<Nutrient, T>);

const allergenEntry = z.object({ contains: z.boolean(), /** Keys of ALLERGEN_NAMES, for cereals and nuts. */ names: z.array(z.string().max(20)).max(8).optional() });
const allergenAnswer = (k: AllergenKey) => z.object(allergenEntry.shape, { error: (iss) => (iss.input === undefined ? `${ALLERGEN[k]}: Ja oder Nein fehlt.` : undefined) });
export const ingredientAllergens = z.object(Object.fromEntries(ALLERGENS.map((k) => [k, allergenAnswer(k)])) as Record<AllergenKey, ReturnType<typeof allergenAnswer>>);
export type IngredientAllergens = z.infer<typeof ingredientAllergens>;

/** What a version stores (jsonb): the server adds the BLS values and names, the client only sends its own values. */
export const ingredientData = z.object({
  labelText: z.string(),
  kind: z.enum(INGREDIENT_KINDS),
  subText: z.string().optional(),
  additiveClass: z.enum(ADDITIVE_CLASSES).optional(),
  source: z.discriminatedUnion('type', [
    z.object({ type: z.literal('bls'), code: z.string(), blsVersion: z.string(), name: z.string(), /** Energy as the BLS states it, for comparison only. */ energyKj: z.number().nullable() }),
    z.object({ type: z.literal('spec'), note: z.string(), date: z.string() }),
  ]),
  values: byNutrient(nutrientValue),
  allergens: ingredientAllergens,
  exceptions: z.array(allergenException).optional(),
});
export type IngredientData = z.infer<typeof ingredientData>;

const enteredValue = z
  .object({ state: z.enum(VALUE_STATES), amount: amount.optional(), note: text(200).optional() })
  .refine((v) => (v.state === 'value') === (v.amount !== undefined), { path: ['amount'], message: 'Gib eine Menge in g je 100 g an oder wähle „fehlt“, „Spuren“ oder „unter der Grenze“.' });

export const ingredientVersionCreate = z
  .object({
    labelText: text(300).min(1),
    kind: z.enum(INGREDIENT_KINDS),
    subText: text(1500).optional(),
    additiveClass: z.enum(ADDITIVE_CLASSES).optional(),
    source: z.discriminatedUnion('type', [z.object({ type: z.literal('bls'), code: z.string().trim().min(1).max(12) }), z.object({ type: z.literal('spec'), note: text(300).min(1), date: z.iso.date() })]),
    /** With a BLS source only the values that replace BLS values (each with a note); otherwise the values of the data sheet. */
    values: z.object(Object.fromEntries(NUTRIENTS.map((k) => [k, enteredValue.optional()])) as Record<Nutrient, z.ZodOptional<typeof enteredValue>>).default({}),
    allergens: ingredientAllergens,
    /** Words that name an allergen and are left without a mark on purpose; the release shows each of them. */
    exceptions: z.array(allergenException).max(30).optional(),
    supplierId: z.uuid().nullish(),
  })
  .superRefine((b, ctx) => {
    const problem = (path: (string | number)[], message: string) => ctx.addIssue({ code: 'custom', path, message });
    if (b.kind === 'compound' && !b.subText) problem(['subText'], 'Eine zusammengesetzte Zutat braucht ihre Unterzutaten.');
    if (b.kind !== 'compound' && b.subText) problem(['subText'], 'Unterzutaten gehören nur zu einer zusammengesetzten Zutat.');
    if (b.kind === 'additive' && !b.additiveClass) problem(['additiveClass'], 'Ein Zusatzstoff braucht seinen Klassennamen.');
    if (b.kind !== 'additive' && b.additiveClass) problem(['additiveClass'], 'Ein Klassenname gehört nur zu einem Zusatzstoff.');
    if (b.source.type === 'bls') for (const k of NUTRIENTS) if (b.values[k] && !b.values[k].note) problem(['values', k, 'note'], 'Woher kommt der Wert, der den BLS-Wert ersetzt?');

    const texts = [['labelText', b.labelText], ['subText', b.subText ?? '']] as const;
    for (const [field, t] of texts) if (/\[\[|\]\]/.test(plainText(t))) problem([field], 'Eine Hervorhebung ist nicht richtig geschlossen. Schreib zum Beispiel [[Weizen]]mehl.');
    const marks = texts.flatMap(([field, t]) => parseMarks(t).filter((r) => r.bold).map((r) => ({ field, text: r.text })));
    const wanted: RegExp[] = [];
    const need = (k: AllergenKey, a: { contains: boolean; names?: string[] }) => allergenNeeds(k, a).forEach(({ label, words }) => {
      wanted.push(...words);
      if (!words.every((w) => marks.some((m) => w.test(m.text)))) problem(['allergens', k], `${label}: Der Name fehlt in einer Hervorhebung, zum Beispiel [[Weizen]]mehl oder Butter ([[Milch]]).`);
    });
    for (const k of ALLERGENS) {
      const a = b.allergens[k];
      const names = namesOf(k);
      if (!a.contains) {
        if (a.names?.length) problem(['allergens', k], `${ALLERGEN[k]}: Namen gehören nur zu „ja“.`);
      } else if (!names) need(k, a);
      else if (!a.names?.length) problem(['allergens', k], `${ALLERGEN[k]}: Wähle, welche es sind.`);
      else {
        need(k, a);
        if (a.names.some((n) => !names[n])) problem(['allergens', k], `${ALLERGEN[k]}: Diesen Namen gibt es nicht.`);
      }
    }
    const hits = unmarkedAllergens(b);
    for (const { field, allergen, word, typical, excepted } of hits) {
      if (excepted) continue;
      const group = ALLERGEN[allergen];
      if (typical) problem([field], `„${word}“ stammt meist aus einem Allergen (${group}), beantwortet ist es mit „nein“. Antworte „ja“ oder halte fest, dass hier keins gemeint ist.`);
      else if (b.allergens[allergen].contains) problem([field], `„${word}“ nennt ein Allergen (${group}) und ist nicht hervorgehoben. Heb es hervor oder halte fest, dass hier keins gemeint ist.`);
      else problem([field], `„${word}“ nennt ein Allergen (${group}), beantwortet ist es mit „nein“. Antworte „ja“ und heb das Wort hervor, oder halte fest, dass hier keins gemeint ist.`);
    }
    (b.exceptions ?? []).forEach((e, i) => {
      if (!hits.some((h) => h.allergen === e.allergen && h.word.toLowerCase() === e.word.toLowerCase())) problem(['exceptions', i], `Die Ausnahme „${e.word}“ passt zu keinem Wort ohne Hervorhebung.`);
    });
    for (const m of marks) if (!wanted.some((w) => w.test(m.text))) problem([m.field], `„${m.text}“ ist hervorgehoben, aber dazu gibt es kein Allergen mit „ja“.`);
  });
export type IngredientVersionCreate = z.input<typeof ingredientVersionCreate>;
export const ingredientCreate = z.intersection(z.object({ name: text(120).min(1) }), ingredientVersionCreate);
export type IngredientCreate = z.input<typeof ingredientCreate>;

export const labelListQuery = z.object({ archived: z.enum(['true', 'false']).transform((v) => v === 'true').optional(), q: z.string().trim().max(100).optional() });

export const ingredientVersion = z.object({ id: z.uuid(), version: z.number(), data: ingredientData, confirmedName: z.string(), createdAt: z.string() });
export const labelIngredient = z.object({ id: z.uuid(), name: z.string(), supplierId: z.uuid().nullable(), supplierName: z.string().nullable(), current: ingredientVersion, archivedAt: z.string().nullable(), updatedAt: z.string(), etag: z.string() });
export type LabelIngredient = z.infer<typeof labelIngredient>;
export const labelIngredientList = z.array(labelIngredient);
/** `usedIn`: recipes whose current version uses any version of this ingredient; `outdated` when it is not the newest one. */
export const labelIngredientDetail = z.object({ ingredient: labelIngredient, versions: z.array(ingredientVersion), usedIn: z.array(z.object({ id: z.uuid(), name: z.string(), outdated: z.boolean() })) });
export type LabelIngredientDetail = z.infer<typeof labelIngredientDetail>;

/** One hit of the BLS search. `cooked`: losses of cooking are already contained in the values. */
export const blsHit = z.object({ code: z.string(), name: z.string(), nameEn: z.string(), cooked: z.boolean(), /** Contains added salt. */ salted: z.boolean(), energyKj: z.number().nullable(), values: byNutrient(reading) });
export type BlsHit = z.infer<typeof blsHit>;
export const blsSearch = z.object({ version: z.string(), attribution: z.string(), hits: z.array(blsHit) });
export const blsQuery = z.object({ q: z.string().trim().min(2).max(100) });

export const BLS_VERSION = '4.0';
export const BLS_SOURCE = {
  attribution: 'Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 - Deutsche Nährstoffdatenbank. Karlsruhe. DOI: 10.25826/Data20251217-134202-0',
  doi: 'https://doi.org/10.25826/Data20251217-134202-0',
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode.de',
  download: 'https://blsdb.de/download',
  change: 'Für OpenHACCP in ein anderes Dateiformat gebracht und auf die benötigten Nährstoffe gekürzt; die Werte sind unverändert.',
} as const;
