import type { Pack } from './types.ts';

const VO852 = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324';
const BFR = 'https://www.bfr.bund.de/cm/350/sicher-verpflegt-besonders-empfindliche-personengruppen-in-gemeinschaftseinrichtungen.pdf';
const VO178 = 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32002R0178';

/**
 * A small pack for tests and fixtures, not offered in the wizard: chill temperature per unit (daily), cooling with a
 * duration rule, goods-in with the supplier list, weekly cleaning. Texts follow the examples in design.md §3.
 */
export const testPack: Pack = {
  key: 'test',
  version: '2026.12.0',
  label: 'Testpaket',
  description: 'Vier Vorlagen für Tests: Kühlung, Abkühlen, Wareneingang, Reinigung.',
  equipmentSuggestions: [
    { kind: 'fridge', name: 'Kühlschrank 1', limitProfileKey: 'chilled' },
    { kind: 'fridge', name: 'Fleischkühlung', limitProfileKey: 'mince' },
  ],
  templates: [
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
        intro: 'Miss die Temperatur im Gerät, nicht an der Tür.',
        fields: [
          { key: 'temp', type: 'temperature', label: 'Temperatur', required: true, limit: { fromEquipment: true, profile: 'chilled' } },
          { key: 'door_seal_ok', type: 'yes_no', label: 'Tür schließt dicht', expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'adjust', label: 'Regler nachgestellt, in 30 Minuten erneut messen' },
          { key: 'move', label: 'Ware in ein anderes Kühlgerät umgelagert' },
          { key: 'discard', label: 'Ware geprüft und entsorgt' },
        ],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. IX Nr. 5; Tier-LMHV § 7 mit Anlage 5',
        sourceUrl: VO852,
      },
    },
    {
      key: 'cooling',
      name: 'Abkühlen',
      category: 'cooling',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Von 60 °C auf höchstens 7 °C in höchstens 120 Minuten.',
        fields: [
          { key: 'dish', type: 'text', label: 'Speise oder Charge', required: true, maxLength: 120 },
          { key: 'start_time', type: 'time', label: 'Beginn Abkühlen', required: true },
          { key: 'start_temp', type: 'temperature', label: 'Temperatur zu Beginn', required: true },
          { key: 'end_time', type: 'time', label: 'Ende Abkühlen', required: true },
          { key: 'end_temp', type: 'temperature', label: 'Temperatur am Ende', required: true, limit: { max: 7, basis: 'BfR „Sicher verpflegt“ (2024): Abkühlen auf höchstens 7 °C; VO (EG) 852/2004 Anhang II Kap. IX Nr. 6', sourceUrl: BFR } },
        ],
        rules: [{ type: 'max_duration', from: 'start_time', to: 'end_time', minutes: 120, label: 'Abkühlzeit', basis: 'BfR „Sicher verpflegt“ (2024): 60 °C auf höchstens 7 °C in 120 Minuten', sourceUrl: BFR }],
        correctiveActions: [
          { key: 'discard', label: 'Speise entsorgt' },
          { key: 'reheat', label: 'Auf mindestens 72 °C erhitzt und sofort ausgegeben' },
        ],
        legalBasis: 'VO (EG) 852/2004 Art. 5 und Anhang II Kap. IX Nr. 6',
        sourceUrl: VO852,
      },
    },
    {
      key: 'goods_in',
      name: 'Wareneingang',
      category: 'goods_in',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        fields: [
          { key: 'supplier', type: 'choice', label: 'Lieferant', required: true, source: 'suppliers' },
          { key: 'temp', type: 'temperature', label: 'Temperatur der Kühlware', limit: { profile: 'chilled' } },
          { key: 'packaging_ok', type: 'yes_no', label: 'Verpackung unbeschädigt', expected: true },
          { key: 'photo', type: 'photo', label: 'Lieferschein' },
        ],
        rules: [],
        correctiveActions: [{ key: 'rejected', label: 'Ware zurückgewiesen' }],
        legalBasis: 'Art. 18 VO (EG) 178/2002; VO (EG) 852/2004 Anhang II Kap. IX Nr. 1',
        sourceUrl: VO178,
      },
    },
    {
      key: 'cleaning_weekly',
      name: 'Reinigung wöchentlich',
      category: 'cleaning',
      scope: 'organization',
      schedule: { kind: 'weekly', weekday: 1 },
      retentionYears: 2,
      definition: {
        schema: 1,
        fields: [
          { key: 'done', type: 'yes_no', label: 'Kühlräume ausgewischt', required: true, expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
        rules: [],
        correctiveActions: [{ key: 'tomorrow', label: 'Auf morgen verschoben' }],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. I Nr. 1',
        sourceUrl: VO852,
      },
    },
  ],
  conceptStarter: [
    { processStep: 'Kühllagerung', hazard: 'Vermehrung von Keimen bei zu warmer Lagerung', hazardKind: 'biological', controlMeasure: 'Kühlgeräte täglich messen', classification: 'CCP', criticalLimit: 'höchstens 7 °C', monitoring: 'Tägliche Messung je Gerät', correctiveAction: 'Ware umlagern, Gerät prüfen lassen', templateKey: 'chill' },
  ],
  furtherReading: [{ title: 'EU-Register der nationalen Leitlinien für gute Hygienepraxis', url: 'https://webgate.ec.europa.eu/dyna2/hygienelegislation/show/886/1' }],
};
