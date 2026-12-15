import { calibration, chill, cleaningDaily, cleaningWeekly, freeze, goodsIn, hotHolding, maintenance, pests, READING, SRC } from './restaurant.ts';
import type { Pack } from './types.ts';

export const bakeryPack: Pack = {
  key: 'bakery',
  version: '2026.12.1',
  label: 'Bäckerei oder Konditorei',
  description: 'Sahne und Creme kühl, Sahnebläser sauber, Mehlmotten im Blick, Backfarbe gegen Acrylamid.',
  equipmentSuggestions: [
    { kind: 'display_cabinet', name: 'Kühltheke Torten', limitProfileKey: 'chilled' },
    { kind: 'cold_room', name: 'Kühlraum Backstube', limitProfileKey: 'chilled' },
    { kind: 'freezer', name: 'Tiefkühler', limitProfileKey: 'frozen' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [
    goodsIn({ definition: { intro: 'Bei Milch, Sahne, Eiern und Tiefkühlware messen; Mehl und Trockenware auf Schädlinge ansehen.' } }),
    chill({ name: 'Kühltemperatur Sahne- und Cremeprodukte', definition: { intro: 'Sahne, Creme, Pudding: täglich messen, am besten bei Arbeitsbeginn.' } }),
    freeze(),
    cleaningDaily({
      name: 'Reinigung täglich mit Sahnebläser',
      definition: {
        fields: [
          { key: 'cream_machine', type: 'yes_no', label: 'Sahnebläser zerlegt, gereinigt und desinfiziert', expected: true },
          { key: 'surfaces', type: 'yes_no', label: 'Arbeitstische und Theke gereinigt', expected: true },
          { key: 'tools', type: 'yes_no', label: 'Spritzbeutel, Tüllen und Kleingeräte gespült', expected: true },
          { key: 'floor', type: 'yes_no', label: 'Boden gefegt und gewischt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    cleaningWeekly({
      definition: {
        fields: [
          { key: 'fridges_inside', type: 'yes_no', label: 'Kühlgeräte und Theke innen ausgewischt', expected: true },
          { key: 'flour_store', type: 'yes_no', label: 'Mehllager ausgekehrt, Säcke umgeschichtet', expected: true },
          { key: 'ovens', type: 'yes_no', label: 'Ofen und Bleche gereinigt', expected: true },
          { key: 'machines', type: 'yes_no', label: 'Knet- und Rührmaschinen gründlich gereinigt', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    pests({ name: 'Schädlingskontrolle Motten und Nager', definition: { intro: 'Mehl lockt Motten und Mäuse an. Wöchentlich ist eine Vorgabe dieser App, kein Gesetz.' } }),
    hotHolding({ name: 'Heißhalten Snacks', schedule: { kind: 'times', times: ['11:00'], toleranceMinutes: 180 }, definition: { intro: 'Leberkäse, Würstchen, belegte warme Snacks: jede Sorte messen.' } }),
    {
      key: 'acrylamide',
      name: 'Backfarbe und Acrylamid',
      category: 'other',
      scope: 'organization',
      schedule: { kind: 'on_demand' },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Bei neuen Rezepten und Stichproben: golden statt dunkelbraun backen.',
        fields: [
          { key: 'product', type: 'text', label: 'Gebäck', required: true, maxLength: 120 },
          { key: 'oven_temp', type: 'number', label: 'Ofentemperatur', unit: '°C', decimals: 0 },
          { key: 'bake_minutes', type: 'number', label: 'Backzeit', unit: 'Min.', decimals: 0 },
          { key: 'colour_ok', type: 'yes_no', label: 'Backfarbe wie Dein Vergleichsmuster, nicht zu dunkel', expected: true },
        ],
        rules: [],
        correctiveActions: [
          { key: 'lower', label: 'Temperatur oder Backzeit verringert' },
          { key: 'sorted_out', label: 'Zu dunkle Stücke aussortiert' },
        ],
        legalBasis: 'VO (EU) 2017/2158 Art. 2 mit Anhang II (Minimierung von Acrylamid)',
        sourceUrl: SRC.vo2158,
      },
    },
    calibration(),
    maintenance(),
  ],
  conceptStarter: [
    { processStep: 'Wareneingang', hazard: 'Milchprodukte zu warm, Mehl mit Schädlingen', hazardKind: 'biological', controlMeasure: 'Kühlware messen, Trockenware ansehen', classification: 'PRP', monitoring: 'Bei jeder Lieferung', templateKey: 'goods_in' },
    { processStep: 'Sahne und Creme kühlen', hazard: 'Keime vermehren sich in Sahne und Creme', hazardKind: 'biological', controlMeasure: 'Kühl lagern und täglich messen', classification: 'CCP', criticalLimit: 'höchstens 7 °C', monitoring: 'Täglich je Gerät', correctiveAction: 'Ware prüfen, entsorgen, Gerät reparieren lassen', templateKey: 'chill' },
    { processStep: 'Sahnebläser', hazard: 'Keime im Gerät gehen in jede Portion Sahne', hazardKind: 'biological', controlMeasure: 'Täglich zerlegen, reinigen, desinfizieren', classification: 'oPRP', monitoring: 'Täglich abhaken', templateKey: 'cleaning_daily' },
    { processStep: 'Backen', hazard: 'Acrylamid bei zu dunklem Backen', hazardKind: 'chemical', controlMeasure: 'Backfarbe nach Vergleichsmuster', classification: 'PRP', monitoring: 'Stichproben und neue Rezepte', templateKey: 'acrylamide' },
    { processStep: 'Allergene', hazard: 'Kund:in erhält eine nicht genannte allergene Zutat (Nüsse, Sesam, Ei)', hazardKind: 'allergen', controlMeasure: 'Allergene je Sorte aufschreiben, Verschleppung beim Streuen vermeiden', classification: 'PRP', monitoring: 'Bei jeder Rezeptänderung' },
  ],
  furtherReading: [READING.register, { title: 'VO (EU) 2017/2158 zu Acrylamid', url: SRC.vo2158 }, READING.lmhv, READING.ifsg, READING.lmidv],
};
