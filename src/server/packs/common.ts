import type { PackTemplate, Pack } from './types.ts';

const VO852 = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324';
const VO178 = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32002R0178';

const yes = (key: string, label: string) => ({ key, type: 'yes_no' as const, label, required: true, expected: true, allowNa: true });
const heading = (key: string, label: string) => ({ key, type: 'heading' as const, label });

/**
 * "Vorfall melden": on demand, every report is a deviation with an immediate action (design.md of haccp-wave-2, §2).
 * Wording written fresh for kitchen staff.
 */
const incident: PackTemplate = {
  key: 'incident',
  name: 'Vorfall melden',
  category: 'incident',
  scope: 'organization',
  schedule: { kind: 'on_demand' },
  retentionYears: 2,
  definition: {
    schema: 1,
    intro: 'Etwas ist passiert, das nicht im Plan steht? Halt es hier fest, mit dem, was Du sofort getan hast.',
    fields: [
      {
        key: 'kind',
        type: 'choice',
        label: 'Was ist passiert?',
        required: true,
        options: [
          { key: 'foreign_body', label: 'Fremdkörper gefunden', deviation: true },
          { key: 'pests', label: 'Schädlinge gesehen', deviation: true },
          { key: 'equipment_failure', label: 'Gerät ausgefallen', deviation: true },
          { key: 'spoiled', label: 'Ware verdorben oder verdächtig', deviation: true },
          { key: 'complaint', label: 'Beschwerde eines Gastes', deviation: true },
          { key: 'other', label: 'Sonstiges', deviation: true },
        ],
      },
      { key: 'description', type: 'text', label: 'Was genau?', required: true, maxLength: 1000, help: 'Wo, welche Ware oder welches Gerät, wer hat es bemerkt.' },
      { key: 'photo', type: 'photo', label: 'Foto' },
    ],
    rules: [],
    correctiveActions: [
      { key: 'blocked', label: 'Ware gesperrt und aussortiert' },
      { key: 'discarded', label: 'Ware entsorgt' },
      { key: 'out_of_service', label: 'Gerät außer Betrieb genommen, Technik gerufen' },
      { key: 'pest_control', label: 'Schädlingsbekämpfung verständigt' },
      { key: 'lead_informed', label: 'Leitung informiert' },
      { key: 'guest_informed', label: 'Gast informiert, Gericht ersetzt' },
    ],
    legalBasis: 'VO (EG) 852/2004 Art. 5 Abs. 2 Buchst. e; VO (EG) 178/2002 Art. 19',
    sourceUrl: VO852,
  },
};

/**
 * "Betriebsbegehung": monthly walk through the business; failed items become findings with a due date. Items written
 * fresh from Annex II of Regulation (EC) 852/2004 (chapters I, II, V, VI, VIII, IX).
 */
const internalAudit: PackTemplate = {
  key: 'internal_audit',
  name: 'Betriebsbegehung',
  category: 'audit',
  scope: 'organization',
  schedule: { kind: 'monthly', day: 1 },
  retentionYears: 2,
  definition: {
    schema: 1,
    intro: 'Geh einmal im Monat durch den ganzen Betrieb. Was nicht passt, kommt mit Frist auf die Mängelliste.',
    findings: true,
    fields: [
      heading('rooms', 'Räume und Einrichtung'),
      yes('floors_walls', 'Böden, Wände und Decken sind heil und gut zu reinigen'),
      yes('work_surfaces', 'Arbeitsflächen sind glatt, heil und sauber'),
      yes('hand_basins', 'Handwaschbecken haben warmes Wasser, Seife und Einmalhandtücher'),
      yes('light_air', 'Licht und Lüftung reichen, nirgends tropft Kondenswasser'),
      yes('insect_screens', 'Fenster, die offen stehen, haben Insektengitter'),
      heading('cleaning', 'Reinigung'),
      yes('cleaning_plan', 'Der Reinigungsplan wird eingehalten'),
      yes('cleaning_agents', 'Reinigungsmittel stehen getrennt von Lebensmitteln'),
      yes('tools_clean', 'Geräte, Bretter und Messer sind sauber'),
      yes('dishwasher', 'Die Spülmaschine spült sauber und heiß genug'),
      heading('hygiene', 'Personalhygiene'),
      yes('work_clothes', 'Alle tragen saubere Arbeitskleidung'),
      yes('jewellery_wounds', 'Kein Schmuck an Händen und Unterarmen, Wunden sind abgedeckt'),
      yes('hand_washing', 'Hände werden nach Pause, Toilette und roher Ware gewaschen'),
      yes('ifsg_instruction', 'Alle im Team haben eine gültige Belehrung nach IfSG § 43'),
      heading('storage', 'Lagerung'),
      yes('raw_separate', 'Rohe und verzehrfertige Ware lagern getrennt'),
      yes('covered', 'Lebensmittel sind abgedeckt und stehen nicht auf dem Boden'),
      yes('first_in_first_out', 'Ältere Ware wird zuerst verbraucht'),
      yes('use_by', 'Nirgends liegt Ware mit abgelaufenem Verbrauchsdatum'),
      heading('labels', 'Kennzeichnung'),
      yes('dated', 'Angebrochene und selbst gemachte Ware ist mit Datum beschriftet'),
      yes('allergen_info', 'Die Allergenangaben passen zur aktuellen Karte'),
      heading('waste', 'Abfall'),
      yes('bins_closed', 'Abfallbehälter sind geschlossen und werden oft genug geleert'),
      yes('waste_area', 'Der Abfallplatz ist sauber und für Tiere nicht zugänglich'),
      heading('pests', 'Schädlinge'),
      yes('no_pest_signs', 'Keine Spuren von Schädlingen (Kot, Fraß, tote Tiere)'),
      yes('bait_stations', 'Köder und Fallen sind an ihrem Platz und kontrolliert'),
      yes('doors_sealed', 'Türen und Durchbrüche schließen dicht'),
      heading('records', 'Aufzeichnungen'),
      yes('records_complete', 'Die Kontrollen der letzten Wochen sind lückenlos erfasst'),
      yes('deviations_handled', 'Offene Abweichungen sind bearbeitet'),
    ],
    rules: [],
    correctiveActions: [],
    legalBasis: 'VO (EG) 852/2004 Art. 4 Abs. 2 mit Anhang II Kap. I, II, V, VI, VIII und IX; Art. 5 Abs. 4',
    sourceUrl: VO852,
  },
};

/** Templates every organisation gets, whatever its trade (installed by installPack and at server start). */
export const commonPack: Pack = {
  key: 'common',
  version: '2026.12.1',
  label: 'Für jeden Betrieb',
  description: 'Vorfall melden und monatliche Betriebsbegehung mit Mängelliste.',
  equipmentSuggestions: [],
  templates: [incident, internalAudit],
  conceptStarter: [],
  furtherReading: [{ title: 'VO (EG) 178/2002 (Basisverordnung)', url: VO178 }],
};

export const COMMON_TEMPLATE_KEYS = commonPack.templates.map((t) => t.key);
