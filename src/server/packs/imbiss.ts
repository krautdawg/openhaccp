import { calibration, chill, cleaningDaily, cleaningWeekly, coreTemp, freeze, fryingOil, goodsIn, hotHolding, maintenance, pests, READING, SRC } from './restaurant.ts';
import type { Pack } from './types.ts';

export const imbissPack: Pack = {
  key: 'imbiss',
  version: '2026.12.1',
  label: 'Imbiss',
  description: 'Döner, Grill, Pommes: Frittierfett, Fleischspieß, Hackfleisch und Heißhalten im Blick.',
  equipmentSuggestions: [
    { kind: 'fridge', name: 'Kühlschrank 1', limitProfileKey: 'chilled' },
    { kind: 'fridge', name: 'Kühlschrank 2', limitProfileKey: 'chilled' },
    { kind: 'freezer', name: 'Tiefkühler', limitProfileKey: 'frozen' },
    { kind: 'fryer', name: 'Fritteuse' },
    { kind: 'probe', name: 'Einstichthermometer' },
  ],
  templates: [
    chill(),
    freeze(),
    {
      key: 'mince_chill',
      name: 'Hackfleisch-Kühlung',
      category: 'chill',
      scope: 'equipment',
      // Not assigned by kind: an ordinary fridge must not get a 2 °C check. Assign the unit that holds mince in the plan.
      equipmentKinds: [],
      schedule: { kind: 'times', times: ['10:00', '16:00'], toleranceMinutes: 120 },
      retentionYears: 2,
      definition: {
        schema: 1,
        intro: 'Miss das Hackfleisch selbst, nicht die Luft: Fühler mitten in die Ware.',
        fields: [
          { key: 'temp', type: 'temperature', label: 'Temperatur des Hackfleischs', required: true, limit: { profile: 'mince' } },
          { key: 'made_today', type: 'yes_no', label: 'Heute hergestellt oder heute geliefert' },
        ],
        rules: [],
        correctiveActions: [
          { key: 'chilled_more', label: 'Sofort kälter gestellt und in 30 Minuten noch einmal gemessen' },
          { key: 'cooked_now', label: 'Sofort durchgegart und verbraucht' },
          { key: 'discarded', label: 'Hackfleisch entsorgt' },
        ],
        legalBasis: 'Tier-LMHV § 7 mit Anlage 5: Hackfleisch höchstens 2 °C',
        sourceUrl: SRC.tierLmhvA5,
      },
    },
    goodsIn(),
    coreTemp({
      key: 'core_temp',
      name: 'Kerntemperatur Fleischspieß',
      definition: {
        intro: 'Miss das abgeschnittene Fleisch an der dicksten Stelle, bevor es ins Brot kommt.',
        fields: [
          { key: 'dish', type: 'text', label: 'Spieß oder Gericht', required: true, maxLength: 120 },
          { key: 'temp', type: 'temperature', label: 'Kerntemperatur', required: true, limit: { profile: 'core' } },
          { key: 'thin_slices', type: 'yes_no', label: 'Nur gut durchgegarte äußere Schicht abgeschnitten', expected: true },
        ],
        correctiveActions: [
          { key: 'cook_more', label: 'Fleisch nachgegart (Pfanne oder Grill) und noch einmal gemessen' },
          { key: 'discarded', label: 'Fleisch entsorgt' },
        ],
      },
    }),
    hotHolding({ name: 'Heißhalten', schedule: { kind: 'times', times: ['12:00', '19:00'], toleranceMinutes: 120 } }),
    fryingOil(),
    cleaningDaily({
      definition: {
        fields: [
          { key: 'surfaces', type: 'yes_no', label: 'Theke und Arbeitsflächen gereinigt und desinfiziert', expected: true },
          { key: 'skewer_area', type: 'yes_no', label: 'Grill, Spießhalter und Auffangschale sauber', expected: true },
          { key: 'boards_knives', type: 'yes_no', label: 'Messer, Zangen und Schneidbretter gespült', expected: true },
          { key: 'sink_floor', type: 'yes_no', label: 'Spüle und Boden gewischt', expected: true },
          { key: 'waste', type: 'yes_no', label: 'Abfall geleert', expected: true },
          { key: 'note', type: 'text', label: 'Bemerkung', maxLength: 300 },
        ],
      },
    }),
    cleaningWeekly(),
    pests(),
    calibration(),
    maintenance(),
  ],
  conceptStarter: [
    { processStep: 'Wareneingang Fleisch', hazard: 'Fleisch oder Hackfleisch kommt zu warm an', hazardKind: 'biological', controlMeasure: 'Temperatur jeder Fleischlieferung messen', classification: 'PRP', monitoring: 'Bei jeder Lieferung', templateKey: 'goods_in' },
    { processStep: 'Kühllagerung', hazard: 'Keime vermehren sich bei zu warmer Lagerung', hazardKind: 'biological', controlMeasure: 'Kühlgeräte täglich messen', classification: 'CCP', criticalLimit: 'höchstens 7 °C, Hackfleisch höchstens 2 °C', monitoring: 'Täglich je Gerät', correctiveAction: 'Ware umräumen, prüfen, Gerät reparieren lassen', templateKey: 'chill' },
    { processStep: 'Fleischspieß garen', hazard: 'Innen nicht durchgegartes Fleisch', hazardKind: 'biological', controlMeasure: 'Nur die durchgegarte Schicht abschneiden, Kerntemperatur messen', classification: 'CCP', criticalLimit: 'mindestens 72 °C für 2 Minuten', monitoring: 'Mehrmals pro Schicht', correctiveAction: 'Nachgaren oder entsorgen', templateKey: 'core_temp' },
    { processStep: 'Frittieren', hazard: 'Verdorbenes Fett, Acrylamid bei zu hoher Temperatur', hazardKind: 'chemical', controlMeasure: 'Fett täglich prüfen, höchstens 175 °C', classification: 'oPRP', criticalLimit: 'höchstens 24 % polare Anteile, höchstens 175 °C', monitoring: 'Täglich je Fritteuse', correctiveAction: 'Fett wechseln, Temperatur senken', templateKey: 'frying_oil' },
    { processStep: 'Heißhalten', hazard: 'Keime vermehren sich in lauwarmen Speisen', hazardKind: 'biological', controlMeasure: 'Warm halten und nach 3 Stunden nicht mehr ausgeben', classification: 'CCP', criticalLimit: 'mindestens 65 °C (60 °C nach BfR), höchstens 3 Stunden', monitoring: 'Zu den Stoßzeiten', correctiveAction: 'Erhitzen oder entsorgen', templateKey: 'hot_holding' },
    { processStep: 'Allergene', hazard: 'Gast erhält eine nicht genannte allergene Zutat (Soßen, Brot)', hazardKind: 'allergen', controlMeasure: 'Allergene je Gericht und Soße aufschreiben', classification: 'PRP', monitoring: 'Bei jeder Rezeptänderung' },
  ],
  furtherReading: [READING.register, READING.tierLmhv, READING.lmhv, READING.ifsg, READING.lmidv],
};
