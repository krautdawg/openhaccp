import { calibration, chill, cleaningDaily, cooling, coreTemp, freeze, goodsIn, maintenance, pests, READING, SRC } from './restaurant.ts';
import type { Pack } from './types.ts';

export const butcherPack: Pack = {
  key: 'butcher',
  version: '2026.12.1',
  label: 'Fleischerei',
  description: 'Fleischerei mit Ladenverkauf: Kühlung je Fleischart, Hackfleisch, Herkunft und Charge, Wurst garen.',
  equipmentSuggestions: [
    { kind: 'cold_room', name: 'Kühlraum Fleisch', limitProfileKey: 'meat' },
    { kind: 'display_cabinet', name: 'Theke Geflügel', limitProfileKey: 'poultry' },
    { kind: 'display_cabinet', name: 'Theke Fleischzubereitungen', limitProfileKey: 'meat_preparation' },
    { kind: 'display_cabinet', name: 'Theke Hackfleisch', limitProfileKey: 'mince' },
    { kind: 'fridge', name: 'Kühlschrank Innereien', limitProfileKey: 'offal' },
    { kind: 'freezer', name: 'Tiefkühler', limitProfileKey: 'frozen' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [
    chill({ name: 'Kühltemperatur je Fleischart', definition: { intro: 'Jedes Gerät hat den Grenzwert seiner Fleischart (Tier-LMHV Anlage 5). Den stellst Du beim Gerät ein.' } }),
    freeze(),
    goodsIn({
      name: 'Wareneingang mit Herkunft und Charge',
      definition: {
        intro: 'Bei jeder Fleischlieferung: Temperatur, Kennzeichen und Charge festhalten.',
        fields: [
          { key: 'supplier', type: 'choice', label: 'Lieferant', required: true, source: 'suppliers' },
          { key: 'products', type: 'text', label: 'Was kam an (Tierart, Teilstück)?', required: true, maxLength: 300 },
          { key: 'lot', type: 'text', label: 'Charge oder Lieferscheinnummer', required: true, maxLength: 120 },
          { key: 'origin', type: 'text', label: 'Herkunft oder Identitätskennzeichen', maxLength: 120 },
          { key: 'temp', type: 'temperature', label: 'Temperatur der Ware', required: true, limit: { profile: 'meat' } },
          { key: 'packaging_ok', type: 'yes_no', label: 'Verpackung und Transportbehälter sauber und heil', expected: true },
          { key: 'delivery_note', type: 'photo', label: 'Foto vom Lieferschein' },
        ],
      },
    }),
    {
      key: 'mince_production',
      name: 'Hackfleisch Herstellung und Abverkauf',
      category: 'chill',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Bei jeder Charge Hackfleisch: Temperatur nach dem Wolfen, und was am Abend übrig war.',
        fields: [
          { key: 'batch', type: 'text', label: 'Sorte und Menge', required: true, maxLength: 120 },
          { key: 'made_time', type: 'time', label: 'Hergestellt um', required: true },
          { key: 'temp', type: 'temperature', label: 'Temperatur nach dem Wolfen', required: true, limit: { profile: 'mince' } },
          { key: 'leftover', type: 'choice', label: 'Rest am Abend', options: [{ key: 'none', label: 'Alles verkauft' }, { key: 'cooked', label: 'Rest durchgegart verarbeitet' }, { key: 'discarded', label: 'Rest entsorgt' }] },
        ],
        rules: [],
        correctiveActions: [
          { key: 'chilled', label: 'Sofort heruntergekühlt und noch einmal gemessen' },
          { key: 'cooked', label: 'Durchgegart verarbeitet' },
          { key: 'discarded', label: 'Charge entsorgt' },
        ],
        legalBasis: 'Tier-LMHV § 7 mit Anlage 5: Hackfleisch höchstens 2 °C',
        sourceUrl: SRC.tierLmhvA5,
      },
    },
    {
      key: 'cleaning_slicer',
      name: 'Reinigung Wolf und Aufschnittmaschine',
      category: 'cleaning',
      scope: 'organization',
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Nach Arbeitsende und bei jedem Wechsel von roh zu gegart.',
        fields: [
          { key: 'mincer', type: 'yes_no', label: 'Wolf zerlegt, gereinigt und desinfiziert', expected: true },
          { key: 'slicer', type: 'yes_no', label: 'Aufschnittmaschine zerlegt, gereinigt und desinfiziert', expected: true },
          { key: 'saw_cutter', type: 'yes_no', label: 'Säge und Kutter gereinigt' },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
        rules: [],
        correctiveActions: [{ key: 'done_now', label: 'Sofort nachgeholt, Maschine bis dahin nicht benutzt' }],
        legalBasis: 'VO (EG) 852/2004 Anhang II Kap. V Nr. 1',
        sourceUrl: SRC.vo852,
      },
    },
    cleaningDaily({
      definition: {
        fields: [
          { key: 'counter', type: 'yes_no', label: 'Theke und Auslage gereinigt', expected: true },
          { key: 'blocks_boards', type: 'yes_no', label: 'Hackklotz, Bretter und Messer gereinigt', expected: true },
          { key: 'hooks', type: 'yes_no', label: 'Haken und Wannen gespült', expected: true },
          { key: 'floor_drain', type: 'yes_no', label: 'Boden und Abläufe gereinigt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    coreTemp({
      key: 'sausage_cooking',
      name: 'Brühen und Garen von Wurst',
      definition: {
        intro: 'Je Kessel oder Charge: Kerntemperatur der dicksten Wurst.',
        fields: [
          { key: 'dish', type: 'text', label: 'Sorte und Charge', required: true, maxLength: 120 },
          { key: 'temp', type: 'temperature', label: 'Kerntemperatur', required: true, limit: { profile: 'core' } },
          { key: 'minutes', type: 'number', label: 'Garzeit', unit: 'Min.', decimals: 0 },
          { key: 'held', type: 'yes_no', label: 'Mindestens 2 Minuten auf dieser Temperatur gehalten', expected: true },
        ],
        correctiveActions: [
          { key: 'cook_more', label: 'Weiter gegart und noch einmal gemessen' },
          { key: 'discarded', label: 'Charge entsorgt' },
        ],
      },
    }),
    cooling({ name: 'Abkühlen' }),
    pests(),
    calibration(),
    maintenance(),
  ],
  conceptStarter: [
    { processStep: 'Wareneingang', hazard: 'Fleisch zu warm oder ohne Herkunftsangabe', hazardKind: 'biological', controlMeasure: 'Temperatur messen, Charge und Herkunft festhalten', classification: 'PRP', monitoring: 'Bei jeder Lieferung', templateKey: 'goods_in' },
    { processStep: 'Kühllagerung', hazard: 'Keime vermehren sich bei zu warmer Lagerung', hazardKind: 'biological', controlMeasure: 'Jede Fleischart im passenden Gerät, täglich messen', classification: 'CCP', criticalLimit: 'Tier-LMHV Anlage 5: Fleisch 7 °C, Geflügel 4 °C, Zubereitungen 4 °C, Innereien 3 °C, Hackfleisch 2 °C', monitoring: 'Täglich je Gerät', correctiveAction: 'Ware umräumen, prüfen, Gerät reparieren lassen', templateKey: 'chill' },
    { processStep: 'Hackfleisch herstellen', hazard: 'Keime vermehren sich in zerkleinertem Fleisch besonders schnell', hazardKind: 'biological', controlMeasure: 'Kalt wolfen, sofort kühlen, Rest am Abend verarbeiten oder entsorgen', classification: 'CCP', criticalLimit: 'höchstens 2 °C', monitoring: 'Jede Charge', correctiveAction: 'Herunterkühlen, durchgaren oder entsorgen', templateKey: 'mince_production' },
    { processStep: 'Wurst brühen und garen', hazard: 'Krankheitserreger überleben bei zu niedriger Kerntemperatur', hazardKind: 'biological', controlMeasure: 'Kerntemperatur der dicksten Wurst messen', classification: 'CCP', criticalLimit: 'mindestens 72 °C für 2 Minuten', monitoring: 'Jede Charge', correctiveAction: 'Weiter garen oder entsorgen', templateKey: 'sausage_cooking' },
    { processStep: 'Maschinen', hazard: 'Keime in Wolf und Aufschnittmaschine', hazardKind: 'biological', controlMeasure: 'Täglich zerlegen und reinigen', classification: 'PRP', monitoring: 'Täglich abhaken', templateKey: 'cleaning_slicer' },
  ],
  furtherReading: [READING.register, READING.tierLmhv, { title: 'VO (EG) 178/2002 Art. 18 (Rückverfolgbarkeit)', url: SRC.vo178 }, READING.lmhv, READING.ifsg],
};
