import { calibration, chill, cleaningDaily, cleaningWeekly, freeze, goodsIn, pests, READING, SRC } from './restaurant.ts';
import type { Pack } from './types.ts';

export const farmShopPack: Pack = {
  key: 'farm_shop',
  version: '2026.12.1',
  label: 'Hofladen',
  description: 'Direktvermarktung: Kühlung, Zukauf, Rückverfolgbarkeit und, wenn nötig, das eigene Trinkwasser.',
  equipmentSuggestions: [
    { kind: 'display_cabinet', name: 'Kühltheke', limitProfileKey: 'chilled' },
    { kind: 'fridge', name: 'Kühlschrank Lager', limitProfileKey: 'chilled' },
    { kind: 'freezer_cabinet', name: 'Tiefkühltruhe im Laden', limitProfileKey: 'frozen_cabinet' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [
    chill(),
    freeze(),
    goodsIn({ name: 'Wareneingang Zukauf', definition: { intro: 'Für alles, was Du von anderen Betrieben zukaufst. Den Lieferanten brauchst Du für die Rückverfolgbarkeit.' } }),
    cleaningDaily({
      definition: {
        fields: [
          { key: 'counter', type: 'yes_no', label: 'Theke und Waage gereinigt', expected: true },
          { key: 'tools', type: 'yes_no', label: 'Messer, Bretter und Schöpfer gespült', expected: true },
          { key: 'floor', type: 'yes_no', label: 'Boden gefegt und gewischt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    cleaningWeekly({
      definition: {
        fields: [
          { key: 'fridges_inside', type: 'yes_no', label: 'Kühlgeräte und Truhe innen ausgewischt', expected: true },
          { key: 'shelves', type: 'yes_no', label: 'Regale und Kisten gereinigt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    pests(),
    calibration(),
    {
      key: 'water_supply',
      name: 'Trinkwasser eigene Versorgung',
      category: 'water',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Nur bei eigenem Brunnen: Probenahme und Befund. Wie oft, legt das Gesundheitsamt fest.',
        fields: [
          { key: 'action', type: 'choice', label: 'Was ist passiert?', required: true, options: [{ key: 'sampled', label: 'Probe genommen' }, { key: 'result', label: 'Befund erhalten' }, { key: 'cleaned', label: 'Anlage gereinigt oder gewartet' }] },
          { key: 'lab', type: 'text', label: 'Labor oder Firma', maxLength: 120 },
          { key: 'result_ok', type: 'yes_no', label: 'Befund ohne Beanstandung', expected: true },
          { key: 'report', type: 'photo', label: 'Foto vom Befund' },
        ],
        rules: [],
        correctiveActions: [
          { key: 'boiled', label: 'Wasser bis zur Klärung nur abgekocht oder abgefüllt verwendet' },
          { key: 'authority', label: 'Gesundheitsamt informiert' },
        ],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. VII; Trinkwasserverordnung (TrinkwV)',
        sourceUrl: SRC.trinkwv,
      },
    },
  ],
  conceptStarter: [
    { processStep: 'Zukauf', hazard: 'Ware ohne Herkunft, Kühlware zu warm', hazardKind: 'biological', controlMeasure: 'Lieferant und Temperatur bei jeder Lieferung festhalten', classification: 'PRP', monitoring: 'Bei jeder Lieferung', templateKey: 'goods_in' },
    { processStep: 'Kühlung im Laden', hazard: 'Keime vermehren sich bei zu warmer Lagerung', hazardKind: 'biological', controlMeasure: 'Kühltheke und Truhe täglich messen', classification: 'CCP', criticalLimit: 'höchstens 7 °C; Tiefkühltruhe höchstens −15 °C (TLMV § 2 Abs. 4)', monitoring: 'Täglich je Gerät', correctiveAction: 'Ware umräumen, prüfen, Gerät reparieren lassen', templateKey: 'chill' },
    { processStep: 'Reinigung', hazard: 'Keime auf Theke und Werkzeug', hazardKind: 'biological', controlMeasure: 'Täglich reinigen und abhaken', classification: 'PRP', monitoring: 'Täglich', templateKey: 'cleaning_daily' },
  ],
  furtherReading: [READING.register, READING.vo852, { title: 'Trinkwasserverordnung (TrinkwV)', url: SRC.trinkwv }, READING.lmhv],
};
