import { ALLERGEN, ALLERGENS, type AllergenKey } from '../haccp/labels.ts';
import { fold, NUTRIENT_LABEL, parseMarks, plainText, stem, unmarkedAllergens, type Nutrient } from './ingredient.ts';
import type { CalcItem } from './calc.ts';
import { PRODUCT_GROUPS, type LabelCheck, type LabelDraft } from './label.ts';
import type { Calculation } from './recipe.ts';

export type Check = Omit<LabelCheck, 'key'>;
export interface CheckInput {
  draft: LabelDraft;
  items: (CalcItem & { outdated: boolean })[];
  calculation: Calculation;
  /** Height in mm that is missing at the smallest allowed size; null when everything fits. */
  missingMm: number | null;
  /** The current version of the dish the recipe belongs to. */
  dish: Record<AllergenKey, { contains: boolean }> | null;
  /** Characters of a text that neither label font can draw. */
  noGlyph?: (text: string) => string[];
}

/** Nutrition and health claims and words that promise a result, as a word or the start of one (Regulation (EC) 1924/2006; legal.md 7.4). */
const ORGANIC = /(?<!\p{L})(bio|öko)\p{L}*/iu;
const CLAIMS = /(?<!\p{L})((fett|zucker|salz|natrium|kochsalz|kalorien|energie)(arm|frei|reduziert)|ohne zucker|(protein|eiweiß|ballaststoff|vitamin|omega-3-)(quelle|reich)|(quelle|reich) (von|an) |hoher (protein|eiweiß|ballaststoff)|high protein|light|gesund|glutenfrei|la[kc]tosefrei|allergenfrei|frei von allergenen|rechtssicher|rechtskonform|lmiv-konform|geprüft|zertifiziert)\p{L}*/iu;

/** The first word of a claim or of organic origin in a text; every printed free text goes through here. */
export const claimIn = (t: string) => (ORGANIC.exec(t) ?? CLAIMS.exec(t))?.[0].trim();
/** An ingredient that counts as added sugar by its name. */
const SUGAR = /zucker(?!mais|r[uü]be|erbse|schote|melone|hut|frei)|sirup|honig|glu[ck]ose|fru[ck]tose|dextrose|maltose|sa[ck]charose|melasse|dicksaft/i;

const MAIN: Nutrient[] = ['fat', 'saturates', 'carbs', 'sugars', 'protein', 'salt'];
const SECONDARY: Nutrient[] = ['fibre', 'polyols', 'alcohol', 'acids'];

/**
 * The open points of a label (design.md §5). `block` stops the release, `confirm` wants the tick of the releasing person,
 * `info` is only shown. No text says that a label is right.
 */
export function runChecks({ draft: d, items, calculation: c, missingMm, dish, noGlyph }: CheckInput): Check[] {
  const out: Check[] = [];
  const block = (code: string, field: string | null, o: { message: string }) => out.push({ code, severity: 'block', field, message: o.message });
  const confirm = (code: string, field: string | null, o: { message: string }) => out.push({ code, severity: 'confirm', field, message: o.message });
  const info = (code: string, field: string | null, o: { message: string }) => out.push({ code, severity: 'info', field, message: o.message });

  // Stops the release
  for (const p of c.problems) block(p.code, 'recipe', { message: p.message });
  if (!d.productName) block('name-missing', 'productName', { message: 'Die Bezeichnung des Lebensmittels fehlt.' });
  if (d.netQuantityG === null) block('net-missing', 'netQuantityG', { message: 'Die Nettofüllmenge fehlt.' });
  if (!d.operatorName) block('operator-missing', 'operatorName', { message: 'Der Name des Betriebs fehlt.' });
  if (!d.operatorAddress) block('address-missing', 'operatorAddress', { message: 'Die Anschrift des Betriebs fehlt.' });
  if (d.dateKind === 'use_by' && !d.storage) block('storage-missing', 'storage', { message: 'Zum Verbrauchsdatum gehören die Aufbewahrungsbedingungen (Anhang X Nr. 2 LMIV).' });
  if (d.productGroup === 'honey' && !d.origin) block('origin-missing', 'origin', { message: 'Bei Honig fehlen die Ursprungsländer.' });
  const group = PRODUCT_GROUPS[d.productGroup];
  const groupName = group.label;
  if ('blocked' in group) block('group-blocked', 'productGroup', { message: `Die Warengruppe „${groupName}“ hat eigene Regeln, die OpenHACCP nicht abdeckt. Dafür gibt es hier kein Etikett.` });
  if (d.productGroup === 'jam' && c.fruitPercent === null) block('fruit-missing', 'recipe', { message: 'Konfitüre, Gelee und Marmelade brauchen die Fruchtmenge. Kennzeichne im Rezept jede Zutat, die als Frucht zählt.' });
  if (d.largestSurfaceCm2 === null) block('surface-missing', 'largestSurfaceCm2', { message: 'Die größte Oberfläche der Packung fehlt. Von ihr hängt die Mindestschrift ab.' });
  else if (d.largestSurfaceCm2 < 10) block('surface-tiny', 'largestSurfaceCm2', { message: 'Packungen unter 10 cm² größter Oberfläche kann OpenHACCP nicht kennzeichnen.' });
  if (d.nutrition === 'omit') {
    if (!d.omitReason) block('omit-reason-missing', 'omitReason', { message: 'Der Grund fehlt, warum keine Nährwerte auf dem Etikett stehen.' });
    if (d.omitReason === 'annex_v_other' && !d.omitNote) block('omit-note-missing', 'omitNote', { message: 'Gib die Nummer in Anhang V LMIV an.' });
    if (d.omitReason === 'small_surface' && d.largestSurfaceCm2 !== null && d.largestSurfaceCm2 >= 25) block('surface-not-small', 'omitReason', { message: 'Die größte Oberfläche ist nicht kleiner als 25 cm². Dieser Grund passt nicht.' });
  }
  if (d.precaution && !d.precautionNote) block('precaution-note', 'precautionNote', { message: 'Zum Spurenhinweis fehlt die Notiz, wie Du das Risiko beurteilt hast.' });
  if (missingMm !== null) {
    const mm = missingMm.toFixed(1).replace('.', ',');
    block('too-small', 'heightMm', { message: `Das Etikett ist zu klein: In der Mindestschrift fehlen ${mm} mm Höhe.` });
  }
  for (const name of new Set(items.filter((i) => i.outdated).map((i) => i.name))) block('ingredient-outdated', 'recipe', { message: `Für die Zutat „${name}“ gibt es eine neuere Fassung. Übernimm sie zuerst ins Rezept.` });
  const texts: [string, string][] = [['productName', d.productName], ['nameAddition', d.nameAddition], ...d.extraStatements.map((s): [string, string] => ['extraStatements', s]), ['precaution', d.precaution], ['storage', d.storage], ['usage', d.usage], ['origin', d.origin], ...c.groups.map((g): [string, string] => ['recipe', g.name])];
  for (const [field, t] of texts) {
    const word = claimIn(t);
    if (word) block('claim', field, { message: `„${word}“ ist eine Angabe mit eigenen Regeln, die OpenHACCP nicht prüft. Nimm sie heraus.` });
  }
  if (noGlyph) for (const [field, t] of [...texts, ['operatorName', d.operatorName], ['operatorAddress', d.operatorAddress], ...c.list.map((l): [string, string] => ['recipe', plainText(l.text)])] as [string, string][]) {
    const signs = noGlyph(t).join(' ');
    if (signs) block('no-glyph', field, { message: `Diese Zeichen kann das Etikett nicht drucken: ${signs}` });
  }
  for (const i of items) for (const { word, allergen, typical, excepted } of unmarkedAllergens(i.data)) {
    const group = ALLERGEN[allergen];
    if (excepted) confirm('allergen-exception', 'recipe', { message: `Zutat „${i.name}“: „${word}“ ist mit Absicht nicht als Allergen (${group}) hervorgehoben, weil hier keins gemeint ist.` });
    else if (typical) block('allergen-unmarked', 'recipe', { message: `Zutat „${i.name}“: „${word}“ stammt meist aus einem Allergen (${group}), beantwortet ist es mit „nein“. Leg eine neue Fassung der Zutat an und übernimm sie ins Rezept.` });
    else block('allergen-unmarked', 'recipe', { message: `Zutat „${i.name}“: „${word}“ nennt ein Allergen (${group}) und ist nicht hervorgehoben. Leg eine neue Fassung der Zutat an und übernimm sie ins Rezept.` });
  }
  for (const i of items) {
    const word = ORGANIC.exec(plainText(`${i.data.labelText} ${i.data.subText ?? ''}`))?.[0];
    if (word) block('claim-ingredient', 'recipe', { message: `Die Zutat „${i.name}“ trägt „${word}“. Angaben zur Bio-Herkunft deckt OpenHACCP nicht ab.` });
  }

  // Values
  if (d.nutrition === 'show') {
    const names = [...new Set(c.gaps.map((g) => g.name))];
    for (const name of names) {
      const of = (state: string[], keys: Nutrient[]) => [...new Set(c.gaps.filter((g) => g.name === name && state.includes(g.state) && keys.includes(g.nutrient)).map((g) => g.nutrient))];
      const list = (keys: Nutrient[]) => keys.map((k) => NUTRIENT_LABEL[k]).join(', ');
      const main = list(of(['missing'], MAIN));
      if (main) block('value-missing', 'recipe', { message: `Bei „${name}“ fehlen Werte: ${main}. Trag sie mit Herkunft ein.` });
      for (const k of of(['missing'], SECONDARY)) {
        const nutrient = NUTRIENT_LABEL[k];
        if (k === 'polyols') confirm('secondary-missing', 'recipe', { message: `Bei „${name}“ ist der Wert für ${nutrient} unbekannt. Enthält die Zutat welche, ist der berechnete Brennwert zu hoch.` });
        else confirm('secondary-missing', 'recipe', { message: `Bei „${name}“ ist der Wert für ${nutrient} unbekannt. Enthält die Zutat welche, ist der berechnete Brennwert zu niedrig.` });
      }
      const small = list(of(['trace', 'below_limit'], [...MAIN, ...SECONDARY]));
      if (small) info('value-trace', 'recipe', { message: `Bei „${name}“ rechnen Spuren und Werte unter der Nachweisgrenze als 0: ${small}.` });
    }
    if (d.showFibre && c.gaps.some((g) => g.nutrient === 'fibre' && g.state === 'missing')) info('fibre-hidden', 'showFibre', { message: 'Ballaststoffe stehen nicht auf dem Etikett, weil bei einer Zutat der Wert fehlt.' });
  } else if (d.omitReason === 'annex_v_19') confirm('nutrition-omitted', 'nutrition', { message: 'Anhaltspunkte für die Ausnahme. Mit der Behörde klären. Es kommt darauf an, dass Du handwerklich und in kleiner Menge herstellst und direkt an Verbraucher oder an lokale Geschäfte verkaufst (Anhang V Nr. 19 LMIV).' });
  else confirm('nutrition-omitted', 'nutrition', { message: 'Auf dem Etikett stehen keine Nährwerte. Der angegebene Grund trifft auf dieses Produkt zu.' });

  // Wants a tick
  if (d.productGroup === 'honey') confirm('honey', 'origin', { message: 'Honig: Alle Ursprungsländer sind genannt, bei mehreren absteigend mit ihrem Anteil in Prozent (§ 3 Abs. 4 HonigV).' });
  if (d.productGroup === 'jam') confirm('jam', 'nameAddition', { message: 'Konfitüre, Gelee, Marmelade: Die Fruchtart steht bei der Bezeichnung, Fruchtmenge und Trockenmasse erreichen die Mindestwerte (Anlage 1 KonfV).' });
  const title = fold(`${d.productName} ${d.nameAddition}`);
  const named = c.list
    .filter((l) => !l.quid && [...l.name.split(/[^\p{L}]+/u), ...parseMarks(l.text).filter((r) => r.bold).map((r) => r.text)].some((w) => w.length > 3 && title.includes(stem(w))))
    .map((l) => l.name).join(', ');
  if (named) confirm('quid', 'recipe', { message: `Im Namen vorkommende Zutaten ohne Mengenangabe: ${named}. Eine Mengenangabe ist Pflicht für Zutaten, die im Namen stehen, hervorgehoben oder wesentlich sind (Art. 22 LMIV). Es fehlt keine.` });
  else confirm('quid', 'recipe', { message: 'Die Mengenangaben sind vollständig: für jede Zutat, die im Namen steht oder damit verbunden wird, durch Wort oder Bild hervorgehoben oder für das Produkt wesentlich ist (Art. 22 LMIV).' });
  confirm('extra-statements', 'extraStatements', { message: 'Weitere Pflichtangaben sind vollständig, falls sie zutreffen: Schutzatmosphäre, Süßholz, Koffein, Phytosterine, über 10 % zugesetzte mehrwertige Alkohole, Aspartam (enthält eine Phenylalaninquelle), aufgetaut (Anhang III und VI LMIV).' });
  const textOf = (i: CalcItem) => plainText(`${i.data.labelText} ${i.data.subText ?? ''}`);
  const has = (cls: string) => items.some((i) => i.data.additiveClass === cls || i.data.subText?.toLowerCase().includes(cls.toLowerCase()));
  if (items.some((i) => /aspartam|(?<!\p{L})E[\s-]?(951|962)(?!\d)/iu.test(textOf(i))) && !d.extraStatements.some((s) => /phenylalaninquelle/i.test(s))) confirm('phenylalanine', 'extraStatements', { message: 'Das Rezept enthält Aspartam oder ein Aspartamsalz. „enthält eine Phenylalaninquelle“ ist dann Pflicht und fehlt in den weiteren Angaben (Anhang III Nr. 2.3 LMIV).' });
  if (has('Süßungsmittel')) {
    // Annex III no. 2.1 and 2.2: with added sugar the wording names both.
    const both = /mit zuckern? und süßungsmitteln?/i.test(d.nameAddition);
    const only = /mit süßungsmitteln?/i.test(d.nameAddition);
    if (items.some((i) => SUGAR.test(textOf(i)))) {
      if (!both) confirm('sweetener', 'nameAddition', { message: 'Das Rezept enthält Zucker und ein Süßungsmittel. Beim Namen steht dann „mit Zucker und Süßungsmittel“, bei mehreren in der Mehrzahl (Anhang III Nr. 2.2 LMIV).' });
    } else if (items.some((i) => (i.data.values.sugars.amount ?? 0) >= 10)) {
      if (!both) confirm('sweetener', 'nameAddition', { message: 'Das Rezept enthält ein Süßungsmittel und eine zuckerreiche Zutat. Zählt sie als zugesetzter Zucker, steht beim Namen „mit Zucker und Süßungsmittel“, sonst „mit Süßungsmittel“ (Anhang III Nr. 2.1 und 2.2 LMIV).' });
    } else if (!only) confirm('sweetener', 'nameAddition', { message: 'Das Rezept enthält ein Süßungsmittel, aber keine Zutat, die als Zucker erkennbar ist. Beim Namen steht dann „mit Süßungsmittel“ (Anhang III Nr. 2.1 LMIV).' });
  }
  if (has('Farbstoff')) confirm('colour', 'extraStatements', { message: 'Das Rezept enthält einen Farbstoff. Für E 102, E 104, E 110, E 122, E 124 und E 129 ist ein Warnhinweis Pflicht (Anhang V VO (EG) Nr. 1333/2008).' });
  if (d.origin && d.productGroup !== 'honey') confirm('origin', 'origin', { message: 'Du nennst eine Herkunft. Kommt die Hauptzutat von woanders, muss das dabeistehen (DVO (EU) 2018/775).' });
  if (d.dateKind === 'best_before' && !d.storage) confirm('storage-empty', 'storage', { message: 'Es stehen keine Aufbewahrungsbedingungen auf dem Etikett. Das Lebensmittel braucht keine besonderen (Art. 25 Abs. 1 LMIV).' });
  if (d.precaution) confirm('precaution', 'precaution', { message: 'Der Spurenhinweis beruht auf Deiner Beurteilung und ersetzt keine Maßnahmen gegen Vermischung.' });
  if (['bread', 'fine_bakery', 'pasta', 'deli'].includes(d.productGroup)) confirm('guidelines', 'productName', { message: `Für „${groupName}“ gibt es Leitsätze des Deutschen Lebensmittelbuchs. Die Bezeichnung passt zu ihnen.` });
  if (d.productGroup !== 'jam' && d.productGroup !== 'honey') confirm('frying-oil', 'recipe', { message: 'Öl oder Fett, das beim Frittieren, Braten oder Einfetten am Produkt bleibt, steht als Zutat im Rezept.' });
  const operatorWord = claimIn(`${d.operatorName} ${d.operatorAddress}`);
  if (operatorWord) confirm('operator-claim', 'operatorName', { message: `Im Betriebsnamen oder in der Anschrift steht „${operatorWord}“. Das darf nicht wie eine Angabe über das Produkt wirken.` });

  // Read-only comparison with the allergen sheet
  if (dish) {
    const inRecipe = (k: AllergenKey) => items.some((i) => i.data.allergens[k].contains);
    const recipeOnly = ALLERGENS.filter((k) => inRecipe(k) && !dish[k].contains).map((k) => ALLERGEN[k]).join(', ');
    const dishOnly = ALLERGENS.filter((k) => !inRecipe(k) && dish[k].contains).map((k) => ALLERGEN[k]).join(', ');
    if (recipeOnly) confirm('dish-recipe-only', 'recipe', { message: `Im Rezept, aber nicht im Allergenblatt des Gerichts: ${recipeOnly}.` });
    if (dishOnly) confirm('dish-only', 'recipe', { message: `Im Allergenblatt des Gerichts, aber nicht im Rezept: ${dishOnly}.` });
  }
  const seen = new Set<string>();
  return out.filter((x) => !seen.has(x.code + x.message) && seen.add(x.code + x.message));
}
export const NO_OPEN_POINTS = 'Keine offenen Punkte gefunden. Bitte vor dem Druck prüfen.';
export const PRINT_NOTICE = 'Entwurf nach Deinen Angaben. Verantwortlich für das Etikett ist das Unternehmen, unter dessen Namen das Lebensmittel verkauft wird. Bitte Rezept, Allergene und Lieferantenangaben vor dem Druck prüfen.';
