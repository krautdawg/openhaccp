import { calibration, chill, cleaningDaily, coreTemp, freeze, fryingOil, goodsIn, hotHolding, maintenance, pests, READING, SRC } from './restaurant.ts';
import type { Pack } from './types.ts';

const mobile = 'VO (EG) 852/2004 Anhang II Kap. III (ortsveränderliche Betriebsstätten)';

export const foodTruckPack: Pack = {
  key: 'food_truck',
  version: '2026.12.1',
  label: 'Foodtruck oder Marktstand',
  description: 'Unterwegs verkaufen: Kühlung vor der Abfahrt, Wassertanks und ein schlanker Reinigungsplan.',
  equipmentSuggestions: [
    { kind: 'fridge', name: 'Kühlschrank im Wagen', limitProfileKey: 'chilled' },
    { kind: 'freezer', name: 'Tiefkühlbox', limitProfileKey: 'frozen' },
    { kind: 'fryer', name: 'Fritteuse' },
    { kind: 'water_tank', name: 'Frischwassertank' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [
    {
      key: 'departure_check',
      name: 'Abfahrtskontrolle Kühlung',
      category: 'chill',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Vor jeder Fahrt: läuft die Kühlung, ist alles verstaut, ist Wasser an Bord?',
        fields: [
          { key: 'temp_chilled', type: 'temperature', label: 'Temperatur Kühlung', required: true, limit: { profile: 'chilled' } },
          { key: 'temp_frozen', type: 'temperature', label: 'Temperatur Tiefkühlung', limit: { profile: 'frozen' } },
          { key: 'covered', type: 'yes_no', label: 'Lebensmittel abgedeckt und gesichert', expected: true },
          { key: 'water', type: 'yes_no', label: 'Frischwasser und Handwaschmöglichkeit an Bord', expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'precool', label: 'Kühlung vorgekühlt, Ware erst danach eingeräumt' },
          { key: 'left_behind', label: 'Betroffene Ware im Betrieb gelassen' },
          { key: 'water_filled', label: 'Wasser nachgefüllt' },
        ],
        legalBasis: `${mobile} Nr. 2 Buchst. h`,
        sourceUrl: SRC.vo852,
      },
    },
    chill(),
    freeze(),
    goodsIn(),
    coreTemp(),
    hotHolding({ name: 'Heißhalten', schedule: { kind: 'times', times: ['12:00'], toleranceMinutes: 180 } }),
    fryingOil(),
    {
      key: 'water_tank',
      name: 'Frisch- und Abwassertank',
      category: 'water',
      scope: 'organization',
      schedule: { kind: 'daily' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Frischwasser nur aus einer Trinkwasserleitung. Den Tank regelmäßig reinigen.',
        fields: [
          { key: 'potable', type: 'yes_no', label: 'Frischwasser aus einer Trinkwasserleitung gefüllt', expected: true },
          { key: 'hose_ok', type: 'yes_no', label: 'Schlauch sauber und nur für Trinkwasser', expected: true },
          { key: 'waste_emptied', type: 'yes_no', label: 'Abwassertank geleert', expected: true },
          { key: 'tank_cleaned', type: 'yes_no', label: 'Frischwassertank heute gereinigt und desinfiziert' },
        ],
        rules: [],
        correctiveActions: [
          { key: 'refilled', label: 'Tank geleert und mit Trinkwasser neu gefüllt' },
          { key: 'bottled', label: 'Für heute abgepacktes Trinkwasser genommen' },
        ],
        legalBasis: `${mobile} Nr. 2 Buchst. e; Anhang II Kap. VII; TrinkwV`,
        sourceUrl: SRC.vo852,
      },
    },
    cleaningDaily({
      definition: {
        fields: [
          { key: 'surfaces', type: 'yes_no', label: 'Arbeitsflächen und Ausgabe gereinigt und desinfiziert', expected: true },
          { key: 'boards_knives', type: 'yes_no', label: 'Messer, Zangen und Bretter gespült', expected: true },
          { key: 'hand_wash', type: 'yes_no', label: 'Handwaschbecken mit Seife und Papiertüchern bestückt', expected: true },
          { key: 'floor', type: 'yes_no', label: 'Boden im Wagen gewischt', expected: true },
          { key: 'waste', type: 'yes_no', label: 'Abfall entsorgt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
        legalBasis: `${mobile} Nr. 2 Buchst. a bis c`,
      },
    }),
    pests(),
    calibration(),
    maintenance(),
  ],
  conceptStarter: [
    { processStep: 'Transport zum Standplatz', hazard: 'Kühlware erwärmt sich während der Fahrt', hazardKind: 'biological', controlMeasure: 'Vor der Abfahrt Kühlung messen, Ware erst in die vorgekühlte Kühlung', classification: 'CCP', criticalLimit: 'höchstens 7 °C', monitoring: 'Vor jeder Fahrt', correctiveAction: 'Ware zurücklassen oder umladen', templateKey: 'departure_check' },
    { processStep: 'Wasserversorgung', hazard: 'Verunreinigtes Wasser im Tank', hazardKind: 'biological', controlMeasure: 'Nur Trinkwasser tanken, Tank regelmäßig reinigen', classification: 'PRP', monitoring: 'Täglich', templateKey: 'water_tank' },
    { processStep: 'Garen', hazard: 'Krankheitserreger überleben bei zu niedriger Kerntemperatur', hazardKind: 'biological', controlMeasure: 'Kerntemperatur messen', classification: 'CCP', criticalLimit: 'mindestens 72 °C für 2 Minuten', monitoring: 'Jede kritische Charge', correctiveAction: 'Weiter garen und erneut messen', templateKey: 'core_temp' },
    { processStep: 'Frittieren', hazard: 'Verdorbenes Fett, Acrylamid', hazardKind: 'chemical', controlMeasure: 'Fett täglich prüfen, höchstens 175 °C', classification: 'oPRP', criticalLimit: 'höchstens 24 % polare Anteile, höchstens 175 °C', monitoring: 'Täglich je Fritteuse', correctiveAction: 'Fett wechseln, Temperatur senken', templateKey: 'frying_oil' },
    { processStep: 'Allergene', hazard: 'Gast erhält eine nicht genannte allergene Zutat', hazardKind: 'allergen', controlMeasure: 'Allergene je Gericht aufschreiben und am Stand bereithalten', classification: 'PRP', monitoring: 'Bei jeder Rezeptänderung' },
  ],
  furtherReading: [READING.register, READING.vo852, READING.lmhv, READING.ifsg, { title: 'Trinkwasserverordnung (TrinkwV)', url: SRC.trinkwv }],
};
