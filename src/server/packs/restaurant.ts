import type { Pack, PackTemplate } from './types.ts';

/*
 * The restaurant pack, and the template builders the other six packs reuse. Every text here is written fresh from the
 * statute or EU act it cites; limits come from statute, EU regulation or a BfR publication (design.md §7, spec
 * onboarding-packs). Where the law gives no number (pest interval, thermometer tolerance, retained samples), the
 * template leaves the value to the business and says so.
 */

export const SRC = {
  vo852: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324',
  vo178: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32002R0178',
  vo37: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32005R0037',
  vo2158: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32017R2158',
  bfr: 'https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf',
  bfrHot: 'https://www.bfr.bund.de/cm/343/schutz-vor-lebensmittelbedingten-erkrankungen-beim-heisshalten-von-speisen.pdf',
  tierLmhv20a: 'https://www.gesetze-im-internet.de/tier-lmhv/__20a.html',
  tierLmhvA5: 'https://www.gesetze-im-internet.de/tier-lmhv/anlage_5.html',
  tlmv: 'https://www.gesetze-im-internet.de/tlmv/__2.html',
  trinkwv: 'https://www.gesetze-im-internet.de/trinkwv_2023/',
  jena: 'https://zvl.jena.de/system/files/2025-03/11%20sachgerechtes%20Frittieren.pdf',
} as const;

/** Links only, never content (spec: Weiterführende Quellen). */
export const READING = {
  register: { title: 'EU-Register der nationalen Leitlinien für gute Hygienepraxis', url: 'https://webgate.ec.europa.eu/dyna2/hygienelegislation/show/886/1' },
  vo852: { title: 'VO (EG) 852/2004 über Lebensmittelhygiene (konsolidierte Fassung)', url: SRC.vo852 },
  lmhv: { title: 'Lebensmittelhygiene-Verordnung § 4 mit Anlage 1 (Schulung)', url: 'https://www.gesetze-im-internet.de/lmhv_2007/__4.html' },
  ifsg: { title: 'Infektionsschutzgesetz § 43 (Belehrung)', url: 'https://www.gesetze-im-internet.de/ifsg/__43.html' },
  bfr: { title: 'BfR: Sicher verpflegt (Gemeinschaftsverpflegung)', url: SRC.bfr },
  tierLmhv: { title: 'Tier-LMHV Anlage 5 (Temperaturen im Einzelhandel)', url: SRC.tierLmhvA5 },
  lmidv: { title: 'LMIDV § 4 (Allergene bei loser Ware)', url: 'https://www.gesetze-im-internet.de/lmidv/__4.html' },
} as const;

type Over = Partial<Omit<PackTemplate, 'definition'>> & { definition?: Partial<PackTemplate['definition']> };
/** A builder's template with a few parts replaced (name, schedule, intro …). */
const make = (base: PackTemplate, o: Over = {}): PackTemplate => ({ ...base, ...o, definition: { ...base.definition, ...o.definition } });

const tempActions = [
  { key: 'adjust', label: 'Regler nachgestellt, in 30 Minuten noch einmal gemessen' },
  { key: 'move', label: 'Ware in ein anderes Gerät umgeräumt' },
  { key: 'checked_discarded', label: 'Ware geprüft, Verdorbenes entsorgt' },
  { key: 'service', label: 'Kundendienst angerufen' },
];

export const chill = (o?: Over) =>
  make(
    {
      key: 'chill',
      name: 'Kühltemperatur',
      category: 'chill',
      scope: 'equipment',
      equipmentKinds: ['fridge', 'cold_room', 'display_cabinet'],
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Am besten gleich bei Arbeitsbeginn. Miss in der Mitte des Geräts, nicht an der Tür.',
        fields: [
          { key: 'temp', type: 'temperature', label: 'Temperatur im Gerät', required: true, limit: { fromEquipment: true, profile: 'chilled' } },
          { key: 'door_ok', type: 'yes_no', label: 'Tür schließt dicht', expected: true },
        ],
        rules: [],
        correctiveActions: tempActions,
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 5; Tier-LMHV § 7 mit Anlage 5',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const freeze = (o?: Over) =>
  make(
    {
      key: 'freeze',
      name: 'Tiefkühltemperatur',
      category: 'freeze',
      scope: 'equipment',
      equipmentKinds: ['freezer', 'freezer_cabinet'],
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Lies das Thermometer im Gerät ab. Nach dem Abtauen oder Befüllen kurz warten.',
        fields: [
          { key: 'temp', type: 'temperature', label: 'Temperatur im Gerät', required: true, limit: { fromEquipment: true, profile: 'frozen' } },
          { key: 'ice_ok', type: 'yes_no', label: 'Keine dicke Eisschicht, Ware gut verpackt', expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'move', label: 'Ware in ein anderes Tiefkühlgerät umgeräumt' },
          { key: 'thawed_used', label: 'Angetaute Ware gekühlt und heute verbraucht' },
          { key: 'checked_discarded', label: 'Aufgetaute Ware entsorgt' },
          { key: 'service', label: 'Kundendienst angerufen' },
        ],
        legalBasis: 'TLMV § 2; VO (EG) 37/2005 Art. 2 (Aufzeichnungen mindestens ein Jahr aufbewahren)',
        sourceUrl: SRC.tlmv,
      },
    },
    o,
  );

export const goodsIn = (o?: Over) =>
  make(
    {
      key: 'goods_in',
      name: 'Wareneingang',
      category: 'goods_in',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Bei jeder Lieferung mit Kühl- oder Tiefkühlware. Erst prüfen, dann einräumen.',
        fields: [
          { key: 'supplier', type: 'choice', label: 'Lieferant', required: true, source: 'suppliers' },
          { key: 'products', type: 'text', label: 'Was kam an?', required: true, maxLength: 300 },
          { key: 'temp_chilled', type: 'temperature', label: 'Temperatur Kühlware', limit: { profile: 'chilled' } },
          {
            key: 'temp_frozen',
            type: 'temperature',
            label: 'Temperatur Tiefkühlware',
            limit: { max: -15, basis: 'TLMV § 2 Abs. 4 Nr. 1: −18 °C, bei der Beförderung kurz bis 3 °C wärmer', sourceUrl: SRC.tlmv },
          },
          { key: 'packaging_ok', type: 'yes_no', label: 'Verpackung heil, sauber, keine Schädlingsspuren', expected: true },
          { key: 'dates_ok', type: 'yes_no', label: 'Haltbarkeitsdatum reicht', expected: true },
          { key: 'delivery_note', type: 'photo', label: 'Foto vom Lieferschein' },
        ],
        rules: [],
        correctiveActions: [
          { key: 'rejected', label: 'Ware nicht angenommen und zurückgegeben' },
          { key: 'partly', label: 'Nur den einwandfreien Teil angenommen' },
          { key: 'used_first', label: 'Angenommen, sofort gekühlt und zuerst verbraucht' },
        ],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 1 und 2; Art. 18 VO (EG) 178/2002 (Rückverfolgbarkeit)',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const coreTemp = (o?: Over) =>
  make(
    {
      key: 'core_temp',
      name: 'Kerntemperatur beim Garen',
      category: 'core_temp',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Für Geflügel, Hackfleisch, Rollbraten und Gerichte mit Ei: an der dicksten Stelle messen.',
        fields: [
          { key: 'dish', type: 'text', label: 'Gericht oder Charge', required: true, maxLength: 120 },
          { key: 'temp', type: 'temperature', label: 'Kerntemperatur', required: true, limit: { profile: 'core' } },
          { key: 'held', type: 'yes_no', label: 'Mindestens 2 Minuten auf dieser Temperatur gehalten', expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'cook_more', label: 'Weiter gegart und noch einmal gemessen' },
          { key: 'discarded', label: 'Gericht entsorgt' },
        ],
        legalBasis: 'VO (EG) 852/2004 Art. 5 Abs. 2; BfR „Sicher verpflegt“: 72 °C im Kern für 2 Minuten',
        sourceUrl: SRC.bfr,
      },
    },
    o,
  );

const hotBasis = 'BfR: Heißhalten höchstens 3 Stunden einschließlich Transport';
export const hotHolding = (o?: Over) =>
  make(
    {
      key: 'hot_holding',
      name: 'Heißhalten bei der Ausgabe',
      category: 'hot_holding',
      scope: 'organization',
      schedule: { kind: 'times', times: ['12:00', '18:30'], toleranceMinutes: 120 },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Miss jede warm gehaltene Speise. Ab 3 Stunden nach dem Garen nicht mehr ausgeben.',
        fields: [
          { key: 'dish', type: 'text', label: 'Speise', required: true, maxLength: 120 },
          { key: 'temp', type: 'temperature', label: 'Temperatur der Speise', required: true, limit: { profile: 'hot_holding' } },
          { key: 'ready_time', type: 'time', label: 'Fertig gegart um' },
          { key: 'check_time', type: 'time', label: 'Gemessen um' },
        ],
        rules: [{ type: 'max_duration', from: 'ready_time', to: 'check_time', minutes: 180, label: 'Warmhaltezeit', basis: hotBasis, sourceUrl: SRC.bfrHot }],
        correctiveActions: [
          { key: 'reheat', label: 'Auf mindestens 72 °C erhitzt' },
          { key: 'discarded', label: 'Speise entsorgt' },
        ],
        legalBasis: 'VO (EG) 852/2004 Art. 5 und Anhang II Kap. IX Nr. 5; BfR-Stellungnahme zum Heißhalten',
        sourceUrl: SRC.bfrHot,
      },
    },
    o,
  );

const coolingBasis = 'BfR „Sicher verpflegt“: von 60 °C auf höchstens 7 °C in höchstens 120 Minuten';
export const cooling = (o?: Over) =>
  make(
    {
      key: 'cooling',
      name: 'Abkühlen vorgegarter Speisen',
      category: 'cooling',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Von 60 °C auf höchstens 7 °C in höchstens 2 Stunden. Speichere am Ende mit beiden Zeiten.',
        fields: [
          { key: 'dish', type: 'text', label: 'Speise oder Charge', required: true, maxLength: 120 },
          { key: 'start_time', type: 'time', label: 'Abkühlen begonnen um', required: true },
          { key: 'start_temp', type: 'temperature', label: 'Temperatur am Anfang', required: true },
          { key: 'end_time', type: 'time', label: 'Fertig um', required: true },
          { key: 'end_temp', type: 'temperature', label: 'Temperatur am Ende', required: true, limit: { max: 7, basis: `${coolingBasis}; VO (EG) 852/2004 Anhang II Kap. IX Nr. 6`, sourceUrl: SRC.bfr } },
          { key: 'method', type: 'choice', label: 'Wie gekühlt?', options: [{ key: 'blast', label: 'Schnellkühler' }, { key: 'ice_bath', label: 'Eiswasserbad' }, { key: 'flat', label: 'Flach verteilt im Kühlraum' }, { key: 'other', label: 'Anders' }] },
        ],
        rules: [{ type: 'max_duration', from: 'start_time', to: 'end_time', minutes: 120, label: 'Abkühlzeit', basis: coolingBasis, sourceUrl: SRC.bfr }],
        correctiveActions: [
          { key: 'discarded', label: 'Speise entsorgt' },
          { key: 'reheat_serve', label: 'Auf mindestens 72 °C erhitzt und gleich ausgegeben' },
        ],
        legalBasis: 'VO (EG) 852/2004 Art. 5 und Anhang II Kap. IX Nr. 6',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const rawEgg = (o?: Over) =>
  make(
    {
      key: 'raw_egg',
      name: 'Speisen mit rohem Ei',
      category: 'raw_egg',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Tiramisu, Mayonnaise, Mousse: kalt in 2 Stunden auf höchstens 7 °C, ausgeben binnen 24 Stunden.',
        fields: [
          { key: 'dish', type: 'text', label: 'Speise', required: true, maxLength: 120 },
          { key: 'made_time', type: 'time', label: 'Hergestellt um', required: true },
          { key: 'cooled_time', type: 'time', label: 'Kühl gestellt und gemessen um', required: true },
          { key: 'temp', type: 'temperature', label: 'Temperatur nach dem Kühlen', required: true, limit: { max: 7, basis: 'Tier-LMHV § 20a Abs. 1 Nr. 2: höchstens 7 °C', sourceUrl: SRC.tierLmhv20a } },
          { key: 'use_by', type: 'date', label: 'Ausgeben bis spätestens' },
        ],
        rules: [{ type: 'max_duration', from: 'made_time', to: 'cooled_time', minutes: 120, label: 'Zeit bis zur Kühlung', basis: 'Tier-LMHV § 20a Abs. 1 Nr. 2: binnen 2 Stunden nach der Herstellung abkühlen', sourceUrl: SRC.tierLmhv20a }],
        correctiveActions: [{ key: 'discarded', label: 'Speise entsorgt' }],
        legalBasis: 'Tier-LMHV § 20a',
        sourceUrl: SRC.tierLmhv20a,
      },
    },
    o,
  );

const done = (key: string, label: string) => ({ key, type: 'yes_no' as const, label, expected: true });
export const cleaningDaily = (o?: Over) =>
  make(
    {
      key: 'cleaning_daily',
      name: 'Reinigung täglich',
      category: 'cleaning',
      scope: 'organization',
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Nach Feierabend abhaken, was sauber ist. Mittel und Dosierung stehen auf dem Etikett.',
        fields: [
          done('surfaces', 'Arbeitsflächen gereinigt und desinfiziert'),
          done('boards_knives', 'Schneidbretter, Messer und Kleingeräte gespült'),
          done('sink_floor', 'Spüle und Boden gewischt'),
          done('waste', 'Abfall geleert, Behälter sauber'),
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
        rules: [],
        correctiveActions: [
          { key: 'done_now', label: 'Sofort nachgeholt' },
          { key: 'first_tomorrow', label: 'Morgen vor Arbeitsbeginn erledigt' },
        ],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1 und Kap. II Nr. 1',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const cleaningWeekly = (o?: Over) =>
  make(
    {
      key: 'cleaning_weekly',
      name: 'Reinigung wöchentlich',
      category: 'cleaning',
      scope: 'organization',
      schedule: { kind: 'weekly', weekday: 1 },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Einmal pro Woche die Stellen, die täglich zu kurz kommen.',
        fields: [
          done('fridges_inside', 'Kühlgeräte innen ausgewischt'),
          done('hood_filter', 'Fettfilter der Abzugshaube gereinigt'),
          done('shelves', 'Regale und Lager ausgeräumt und gewischt'),
          done('walls_doors', 'Türgriffe, Schalter und Fliesen abgewischt'),
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
        rules: [],
        correctiveActions: [{ key: 'next_day', label: 'Am nächsten Tag nachgeholt' }],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1, Kap. II Nr. 1 und Kap. V Nr. 1',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const pests = (o?: Over) =>
  make(
    {
      key: 'pests',
      name: 'Schädlingskontrolle',
      category: 'pests',
      scope: 'organization',
      schedule: { kind: 'weekly', weekday: 1 },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Wöchentlich ist eine Vorgabe dieser App, kein Gesetz. Den Takt stellst Du im Plan ein.',
        fields: [
          { key: 'areas', type: 'text', label: 'Kontrolliert (Lager, Küche, Köderstellen)', required: true, maxLength: 300 },
          {
            key: 'finding',
            type: 'choice',
            label: 'Befund',
            required: true,
            options: [
              { key: 'none', label: 'Nichts gefunden' },
              { key: 'traces', label: 'Spuren (Kot, Fraß, Gespinste)', deviation: true },
              { key: 'pests', label: 'Tiere gesehen', deviation: true },
            ],
          },
          { key: 'report', type: 'photo', label: 'Foto vom Bericht der Fachfirma' },
        ],
        rules: [],
        correctiveActions: [
          { key: 'contractor', label: 'Fachfirma für Schädlingsbekämpfung gerufen' },
          { key: 'food_discarded', label: 'Betroffene Ware entsorgt' },
          { key: 'sealed', label: 'Öffnung abgedichtet, Bereich gereinigt' },
        ],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 4 und Kap. I Nr. 2 Buchst. c',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const fryingOil = (o?: Over) =>
  make(
    {
      key: 'frying_oil',
      name: 'Frittierfett',
      category: 'frying_oil',
      scope: 'equipment',
      equipmentKinds: ['fryer'],
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Vor dem ersten Frittieren des Tages, für jede Fritteuse.',
        fields: [
          {
            key: 'polar',
            type: 'number',
            label: 'Polare Anteile (Messgerät)',
            unit: '%',
            decimals: 0,
            max: 24,
            basis: 'Richtwert 24 % polare Anteile (DGF), zitiert von der Lebensmittelüberwachung Jena; Art. 14 VO (EG) 178/2002',
            sourceUrl: SRC.jena,
          },
          { key: 'set_temp', type: 'temperature', label: 'Eingestellte Temperatur', limit: { max: 175, basis: 'VO (EU) 2017/2158 Anhang II Teil A: nicht über 175 °C frittieren (Acrylamid)', sourceUrl: SRC.vo2158 } },
          { key: 'sensory_ok', type: 'yes_no', label: 'Riecht, schäumt und raucht nicht auffällig', expected: true },
          { key: 'oil', type: 'choice', label: 'Fett heute', options: [{ key: 'kept', label: 'Weiter benutzt' }, { key: 'topped', label: 'Nachgefüllt' }, { key: 'changed', label: 'Ganz gewechselt' }] },
        ],
        rules: [],
        correctiveActions: [
          { key: 'changed', label: 'Fett ganz gewechselt' },
          { key: 'lower_temp', label: 'Temperatur heruntergeregelt' },
        ],
        legalBasis: 'Art. 14 VO (EG) 178/2002; VO (EU) 2017/2158 Anhang II Teil A',
        sourceUrl: SRC.vo2158,
      },
    },
    o,
  );

export const calibration = (o?: Over) =>
  make(
    {
      key: 'calibration',
      name: 'Thermometer prüfen',
      category: 'calibration',
      scope: 'equipment',
      equipmentKinds: ['probe'],
      schedule: { kind: 'monthly', day: 1 },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Fühler in Eiswasser mit viel Eis stellen, eine Minute warten: es sollte 0 °C zeigen. Den Takt legst Du fest.',
        fields: [
          { key: 'method', type: 'choice', label: 'Geprüft mit', required: true, options: [{ key: 'ice_water', label: 'Eiswasser (0 °C)' }, { key: 'reference', label: 'Vergleichsthermometer' }] },
          { key: 'reading', type: 'number', label: 'Angezeigter Wert', unit: '°C', decimals: 1, required: true, help: 'Eine feste Toleranz schreibt das Recht nicht vor; lege Deine selbst fest.' },
          { key: 'within_tolerance', type: 'yes_no', label: 'Abweichung liegt in Deiner Toleranz', required: true, expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'adjusted', label: 'Thermometer justiert und noch einmal geprüft' },
          { key: 'replaced', label: 'Thermometer ausgetauscht' },
        ],
        legalBasis: 'VO (EG) 852/2004 Art. 5 Abs. 2 Buchst. f (Verifizierung); VO (EG) 37/2005 Art. 2',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const maintenance = (o?: Over) =>
  make(
    {
      key: 'maintenance',
      name: 'Wartung und Reparatur',
      category: 'maintenance',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 5,
      definition: {
        schema: 1,
        intro: 'Immer wenn ein Gerät gewartet oder repariert wurde.',
        fields: [
          { key: 'device', type: 'text', label: 'Gerät oder Raum', required: true, maxLength: 120 },
          { key: 'work', type: 'text', label: 'Was wurde gemacht?', required: true, maxLength: 500 },
          { key: 'by', type: 'text', label: 'Von wem (Firma oder Person)', maxLength: 120 },
          { key: 'next', type: 'date', label: 'Nächste Wartung' },
          { key: 'report', type: 'photo', label: 'Foto vom Bericht' },
        ],
        rules: [],
        correctiveActions: [],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1 und Kap. V Nr. 1 Buchst. b',
        sourceUrl: SRC.vo852,
      },
    },
    o,
  );

export const restaurantPack: Pack = {
  key: 'restaurant',
  version: '2026.12.1',
  label: 'Restaurant oder Café',
  description: 'Küche mit warmen Gerichten: Kühlen, Garen, Heißhalten, Abkühlen, Reinigung und Frittierfett.',
  equipmentSuggestions: [
    { kind: 'fridge', name: 'Kühlschrank Küche', limitProfileKey: 'chilled' },
    { kind: 'cold_room', name: 'Kühlraum', limitProfileKey: 'chilled' },
    { kind: 'freezer', name: 'Tiefkühler', limitProfileKey: 'frozen' },
    { kind: 'fryer', name: 'Fritteuse' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [chill(), freeze(), goodsIn(), coreTemp(), hotHolding(), cooling(), rawEgg(), cleaningDaily(), cleaningWeekly(), pests(), fryingOil(), calibration(), maintenance()],
  conceptStarter: [
    { processStep: 'Wareneingang', hazard: 'Kühlware kommt zu warm oder beschädigt an', hazardKind: 'biological', controlMeasure: 'Temperatur, Verpackung und Haltbarkeit bei jeder Lieferung prüfen', classification: 'PRP', monitoring: 'Bei jeder Lieferung', templateKey: 'goods_in' },
    { processStep: 'Kühllagerung', hazard: 'Keime vermehren sich bei zu warmer Lagerung', hazardKind: 'biological', controlMeasure: 'Kühlgeräte täglich messen', classification: 'CCP', criticalLimit: 'höchstens 7 °C, Fleisch nach Tier-LMHV Anlage 5', monitoring: 'Täglich je Gerät', correctiveAction: 'Ware umräumen, prüfen, Gerät reparieren lassen', templateKey: 'chill' },
    { processStep: 'Garen', hazard: 'Krankheitserreger überleben bei zu niedriger Kerntemperatur', hazardKind: 'biological', controlMeasure: 'Kerntemperatur bei kritischen Speisen messen', classification: 'CCP', criticalLimit: 'mindestens 72 °C für 2 Minuten', monitoring: 'Jede Charge kritischer Speisen', correctiveAction: 'Weiter garen und erneut messen', templateKey: 'core_temp' },
    { processStep: 'Heißhalten und Ausgabe', hazard: 'Sporenbildner keimen bei zu niedriger Temperatur aus', hazardKind: 'biological', controlMeasure: 'Speisen warm halten, höchstens 3 Stunden', classification: 'CCP', criticalLimit: 'mindestens 65 °C (60 °C nach BfR), höchstens 3 Stunden', monitoring: 'Zu den Ausgabezeiten', correctiveAction: 'Erhitzen oder entsorgen', templateKey: 'hot_holding' },
    { processStep: 'Abkühlen', hazard: 'Keime vermehren sich beim langsamen Abkühlen', hazardKind: 'biological', controlMeasure: 'Schnell abkühlen und Zeit festhalten', classification: 'CCP', criticalLimit: 'von 60 °C auf höchstens 7 °C in 120 Minuten', monitoring: 'Jede Charge', correctiveAction: 'Entsorgen oder sofort erhitzen und ausgeben', templateKey: 'cooling' },
    { processStep: 'Reinigung', hazard: 'Rückstände von Reinigungsmitteln, Keime auf Flächen', hazardKind: 'chemical', controlMeasure: 'Reinigungsplan mit Mitteln und Dosierung', classification: 'PRP', monitoring: 'Täglich und wöchentlich abhaken', templateKey: 'cleaning_daily' },
    { processStep: 'Allergene', hazard: 'Gast erhält eine nicht genannte allergene Zutat', hazardKind: 'allergen', controlMeasure: 'Allergene je Gericht aufschreiben, bei Rezeptänderung anpassen', classification: 'PRP', monitoring: 'Bei jeder Rezeptänderung' },
  ],
  furtherReading: [READING.register, READING.vo852, READING.lmhv, READING.ifsg, READING.lmidv],
};
