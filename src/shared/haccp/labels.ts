/** Keys and German labels of the HACCP domain. Server, web app and PDFs read the same lists. */

export const TEMPLATE_CATEGORY = {
  chill: 'Kühlung',
  freeze: 'Tiefkühlung',
  goods_in: 'Wareneingang',
  core_temp: 'Kerntemperatur',
  hot_holding: 'Heißhalten',
  cooling: 'Abkühlen',
  raw_egg: 'Speisen mit rohem Ei',
  cleaning: 'Reinigung',
  pests: 'Schädlingskontrolle',
  frying_oil: 'Frittierfett',
  calibration: 'Thermometer prüfen',
  maintenance: 'Wartung und Reparatur',
  water: 'Wasser',
  retained_sample: 'Rückstellproben',
  incident: 'Vorfall',
  checklist: 'Checkliste',
  audit: 'Begehung',
  other: 'Sonstiges',
} as const;
export type TemplateCategory = keyof typeof TEMPLATE_CATEGORY;
export const TEMPLATE_CATEGORIES = Object.keys(TEMPLATE_CATEGORY) as [TemplateCategory, ...TemplateCategory[]];
/** Dues of these categories may be postponed by one day with a reason; never temperatures, goods-in or incidents. */
export const POSTPONABLE_CATEGORIES: ReadonlySet<TemplateCategory> = new Set(['cleaning', 'pests', 'calibration', 'maintenance', 'checklist', 'audit', 'other']);

export const EQUIPMENT_KIND = {
  fridge: 'Kühlschrank',
  cold_room: 'Kühlraum',
  freezer: 'Tiefkühler',
  freezer_cabinet: 'Tiefkühltruhe',
  display_cabinet: 'Vitrine',
  hot_holding: 'Warmhaltegerät',
  oven: 'Ofen',
  fryer: 'Fritteuse',
  blast_chiller: 'Schnellkühler',
  probe: 'Thermometer',
  dishwasher: 'Spülmaschine',
  water_tank: 'Wassertank',
  ice_machine: 'Eismaschine',
  vehicle: 'Fahrzeug',
  other: 'Sonstiges',
} as const;
export type EquipmentKind = keyof typeof EQUIPMENT_KIND;
export const EQUIPMENT_KINDS = Object.keys(EQUIPMENT_KIND) as [EquipmentKind, ...EquipmentKind[]];

export const KITCHEN_ROLE = {
  owner: 'Inhaber:in',
  kitchen_lead: 'Küchenleitung',
  cook: 'Koch/Köchin',
  service: 'Service',
  helper: 'Hilfskraft',
  trainee: 'Auszubildende:r',
  driver: 'Fahrer:in',
  other: 'Sonstiges',
} as const;
export type KitchenRoleKey = keyof typeof KITCHEN_ROLE;
export const KITCHEN_ROLES = Object.keys(KITCHEN_ROLE) as [KitchenRoleKey, ...KitchenRoleKey[]];

export const BUSINESS_TYPE = {
  restaurant: 'Restaurant oder Café',
  imbiss: 'Imbiss',
  food_truck: 'Foodtruck oder Marktstand',
  bakery: 'Bäckerei oder Konditorei',
  butcher: 'Fleischerei',
  catering: 'Gemeinschaftsverpflegung',
  farm_shop: 'Hofladen',
} as const;
export type BusinessType = keyof typeof BUSINESS_TYPE;
export const BUSINESS_TYPES = Object.keys(BUSINESS_TYPE) as [BusinessType, ...BusinessType[]];

/** The 14 groups of Annex II of Regulation (EU) 1169/2011, in the order of the annex. */
export const ALLERGEN = {
  gluten: 'Glutenhaltiges Getreide',
  crustaceans: 'Krebstiere',
  eggs: 'Eier',
  fish: 'Fisch',
  peanuts: 'Erdnüsse',
  soy: 'Soja',
  milk: 'Milch',
  nuts: 'Schalenfrüchte',
  celery: 'Sellerie',
  mustard: 'Senf',
  sesame: 'Sesam',
  sulphites: 'Schwefeldioxid und Sulfite',
  lupin: 'Lupinen',
  molluscs: 'Weichtiere',
} as const;
export type AllergenKey = keyof typeof ALLERGEN;
export const ALLERGENS = Object.keys(ALLERGEN) as [AllergenKey, ...AllergenKey[]];
export const ALLERGEN_BASIS = { basis: 'VO (EU) 1169/2011 Anhang II; LMIDV § 4', sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:32011R1169' } as const;

export const DUE_STATUS = { open: 'Offen', done: 'Erledigt', missed: 'Versäumt', skipped: 'Übersprungen' } as const;
export type DueStatusKey = keyof typeof DUE_STATUS;

export const OUTCOME = { ok: 'In Ordnung', deviation: 'Abweichung' } as const;
export type Outcome = keyof typeof OUTCOME;

export const VIA = { personal: 'Persönlich angemeldet', station: 'Station', api: 'API', sensor: 'Fühler' } as const;

/** How an entry reached the server: online (capture null), through a device queue, or from a sensor. */
export const CAPTURE_MODE = { online: 'online', offline: 'offline erfasst', sensor: 'Fühler', agent: 'per Assistent erfasst' } as const;
export type CaptureMode = keyof typeof CAPTURE_MODE;

/** Where a due comes from. */
export const DUE_ORIGIN = { plan: 'Plan', follow_up: 'Nachkontrolle', one_off: 'Einmalig', sensor: 'Fühler-Alarm' } as const;
export type DueOriginKey = keyof typeof DUE_ORIGIN;

export const FINDING_STATUS = { open: 'Offen', done: 'Erledigt' } as const;

/** E-mail notification kinds (design.md §7). */
export const NOTIFICATION_KIND = {
  deviation_alert: 'Abweichung sofort melden',
  due_reminder: 'Erinnerung vor Fensterende',
  daily_report: 'Tagesbericht',
  escalation: 'Eskalation offener Abweichungen und Mängel',
  sensor_alarm: 'Fühler-Alarm',
  document_expiry: 'Dokumente laufen ab',
} as const;
export type NotificationKindKey = keyof typeof NOTIFICATION_KIND;
export const NOTIFICATION_KINDS = Object.keys(NOTIFICATION_KIND) as [NotificationKindKey, ...NotificationKindKey[]];

export const AREA_COLORS = ['slate', 'blue', 'green', 'amber', 'red', 'violet'] as const;

export const DEVIATION_STATUS = { open: 'Offen', closed: 'Abgeschlossen' } as const;

export const STAFF_RECORD_KIND = {
  ifsg_certificate: 'IfSG-Bescheinigung',
  ifsg_instruction: 'IfSG-Belehrung',
  lmhv_training: 'Hygieneschulung',
  other_training: 'Sonstige Schulung',
} as const;
export type StaffRecordKind = keyof typeof STAFF_RECORD_KIND;
export const STAFF_RECORD_KINDS = Object.keys(STAFF_RECORD_KIND) as [StaffRecordKind, ...StaffRecordKind[]];
export const STAFF_RECORD_BASIS: Record<StaffRecordKind, { basis: string; sourceUrl: string } | null> = {
  ifsg_certificate: { basis: 'IfSG § 43 Abs. 1', sourceUrl: 'https://www.gesetze-im-internet.de/ifsg/__43.html' },
  ifsg_instruction: { basis: 'IfSG § 43 Abs. 4', sourceUrl: 'https://www.gesetze-im-internet.de/ifsg/__43.html' },
  lmhv_training: { basis: 'LMHV § 4 mit Anlage 1', sourceUrl: 'https://www.gesetze-im-internet.de/lmhv_2007/__4.html' },
  other_training: null,
};

export const HAZARD_KIND = { biological: 'Biologisch', chemical: 'Chemisch', physical: 'Physikalisch', allergen: 'Allergen' } as const;
export type HazardKind = keyof typeof HAZARD_KIND;
export const CLASSIFICATION = { PRP: 'Basismaßnahme (PRP)', oPRP: 'Operative Basismaßnahme (oPRP)', CCP: 'Kritischer Lenkungspunkt (CCP)' } as const;
export type Classification = keyof typeof CLASSIFICATION;

export const WEEKDAY = { 1: 'Montag', 2: 'Dienstag', 3: 'Mittwoch', 4: 'Donnerstag', 5: 'Freitag', 6: 'Samstag', 7: 'Sonntag' } as const;
export const WEEKDAY_SHORT = { 1: 'Mo', 2: 'Di', 3: 'Mi', 4: 'Do', 5: 'Fr', 6: 'Sa', 7: 'So' } as const;

export const FIELD_TYPE = {
  temperature: 'Temperatur',
  number: 'Zahl',
  yes_no: 'Ja/Nein',
  choice: 'Auswahl',
  text: 'Text',
  time: 'Uhrzeit',
  date: 'Datum',
  photo: 'Foto',
  signature: 'Unterschrift',
  heading: 'Abschnitt',
  info: 'Hinweis',
} as const;
export type FieldType = keyof typeof FIELD_TYPE;
export const FIELD_TYPES = Object.keys(FIELD_TYPE) as [FieldType, ...FieldType[]];

/** The basis of the record duty itself, shown wherever the app talks about keeping records. */
export const RECORD_DUTY = { basis: 'VO (EG) 852/2004 Art. 5 Abs. 4', sourceUrl: 'https://eur-lex.europa.eu/legal-content/DE/TXT/?uri=CELEX:02004R0852-20210324' } as const;

/**
 * English labels of the lists above (suite-landing-mcp-english, D15). Same keys; the type refuses a missing one.
 * Law names stay as they are (IfSG, LMHV), a translation and not an adaptation to UK or US law.
 */
export const LABELS_EN = {
  TEMPLATE_CATEGORY: {
    chill: 'Chilled storage',
    freeze: 'Frozen storage',
    goods_in: 'Goods-in',
    core_temp: 'Core temperature',
    hot_holding: 'Hot holding',
    cooling: 'Cooling',
    raw_egg: 'Dishes with raw egg',
    cleaning: 'Cleaning',
    pests: 'Pest control',
    frying_oil: 'Frying oil',
    calibration: 'Thermometer check',
    maintenance: 'Maintenance and repair',
    water: 'Water',
    retained_sample: 'Retained samples',
    incident: 'Incident',
    checklist: 'Checklist',
    audit: 'Walk-round inspection',
    other: 'Other',
  },
  EQUIPMENT_KIND: {
    fridge: 'Fridge',
    cold_room: 'Walk-in fridge',
    freezer: 'Freezer',
    freezer_cabinet: 'Chest freezer',
    display_cabinet: 'Display cabinet',
    hot_holding: 'Hot-holding unit',
    oven: 'Oven',
    fryer: 'Fryer',
    blast_chiller: 'Blast chiller',
    probe: 'Probe thermometer',
    dishwasher: 'Dishwasher',
    water_tank: 'Water tank',
    ice_machine: 'Ice machine',
    vehicle: 'Vehicle',
    other: 'Other',
  },
  KITCHEN_ROLE: {
    owner: 'Owner',
    kitchen_lead: 'Head chef',
    cook: 'Cook',
    service: 'Front of house',
    helper: 'Kitchen porter',
    trainee: 'Apprentice',
    driver: 'Driver',
    other: 'Other',
  },
  BUSINESS_TYPE: {
    restaurant: 'Restaurant or café',
    imbiss: 'Takeaway',
    food_truck: 'Food truck or market stall',
    bakery: 'Bakery or patisserie',
    butcher: 'Butcher',
    catering: 'Contract catering',
    farm_shop: 'Farm shop',
  },
  ALLERGEN: {
    gluten: 'Cereals containing gluten',
    crustaceans: 'Crustaceans',
    eggs: 'Eggs',
    fish: 'Fish',
    peanuts: 'Peanuts',
    soy: 'Soya',
    milk: 'Milk',
    nuts: 'Tree nuts',
    celery: 'Celery',
    mustard: 'Mustard',
    sesame: 'Sesame',
    sulphites: 'Sulphur dioxide and sulphites',
    lupin: 'Lupin',
    molluscs: 'Molluscs',
  },
  DUE_STATUS: { open: 'Open', done: 'Done', missed: 'Missed', skipped: 'Skipped' },
  OUTCOME: { ok: 'OK', deviation: 'Deviation' },
  VIA: { personal: 'Personal sign-in', station: 'Station', api: 'API', sensor: 'Sensor' },
  CAPTURE_MODE: { online: 'online', offline: 'recorded offline', sensor: 'sensor', agent: 'recorded by assistant' },
  DUE_ORIGIN: { plan: 'Plan', follow_up: 'Follow-up check', one_off: 'One-off', sensor: 'Sensor alarm' },
  FINDING_STATUS: { open: 'Open', done: 'Done' },
  NOTIFICATION_KIND: {
    deviation_alert: 'Report deviations at once',
    due_reminder: 'Reminder before a window closes',
    daily_report: 'Daily report',
    escalation: 'Escalate open deviations and findings',
    sensor_alarm: 'Sensor alarm',
    document_expiry: 'Documents expiring',
  },
  DEVIATION_STATUS: { open: 'Open', closed: 'Closed' },
  STAFF_RECORD_KIND: {
    ifsg_certificate: 'IfSG certificate (health certificate)',
    ifsg_instruction: 'IfSG instruction (health briefing)',
    lmhv_training: 'Food hygiene training',
    other_training: 'Other training',
  },
  HAZARD_KIND: { biological: 'Biological', chemical: 'Chemical', physical: 'Physical', allergen: 'Allergen' },
  CLASSIFICATION: { PRP: 'Prerequisite programme (PRP)', oPRP: 'Operational prerequisite programme (oPRP)', CCP: 'Critical control point (CCP)' },
  WEEKDAY: { 1: 'Monday', 2: 'Tuesday', 3: 'Wednesday', 4: 'Thursday', 5: 'Friday', 6: 'Saturday', 7: 'Sunday' },
  WEEKDAY_SHORT: { 1: 'Mon', 2: 'Tue', 3: 'Wed', 4: 'Thu', 5: 'Fri', 6: 'Sat', 7: 'Sun' },
  FIELD_TYPE: {
    temperature: 'Temperature',
    number: 'Number',
    yes_no: 'Yes/No',
    choice: 'Choice',
    text: 'Text',
    time: 'Time',
    date: 'Date',
    photo: 'Photo',
    signature: 'Signature',
    heading: 'Section',
    info: 'Note',
  },
} satisfies {
  TEMPLATE_CATEGORY: Record<TemplateCategory, string>;
  EQUIPMENT_KIND: Record<EquipmentKind, string>;
  KITCHEN_ROLE: Record<KitchenRoleKey, string>;
  BUSINESS_TYPE: Record<BusinessType, string>;
  ALLERGEN: Record<AllergenKey, string>;
  DUE_STATUS: Record<DueStatusKey, string>;
  OUTCOME: Record<Outcome, string>;
  VIA: Record<keyof typeof VIA, string>;
  CAPTURE_MODE: Record<CaptureMode, string>;
  DUE_ORIGIN: Record<DueOriginKey, string>;
  FINDING_STATUS: Record<keyof typeof FINDING_STATUS, string>;
  NOTIFICATION_KIND: Record<NotificationKindKey, string>;
  DEVIATION_STATUS: Record<keyof typeof DEVIATION_STATUS, string>;
  STAFF_RECORD_KIND: Record<StaffRecordKind, string>;
  HAZARD_KIND: Record<HazardKind, string>;
  CLASSIFICATION: Record<Classification, string>;
  WEEKDAY: Record<keyof typeof WEEKDAY, string>;
  WEEKDAY_SHORT: Record<keyof typeof WEEKDAY_SHORT, string>;
  FIELD_TYPE: Record<FieldType, string>;
};

const LABELS_DE = { TEMPLATE_CATEGORY, EQUIPMENT_KIND, KITCHEN_ROLE, BUSINESS_TYPE, ALLERGEN, DUE_STATUS, OUTCOME, VIA, CAPTURE_MODE, DUE_ORIGIN, FINDING_STATUS, NOTIFICATION_KIND, DEVIATION_STATUS, STAFF_RECORD_KIND, HAZARD_KIND, CLASSIFICATION, WEEKDAY, WEEKDAY_SHORT, FIELD_TYPE };
export type LabelList = keyof typeof LABELS_EN;

/** The label of a key of one of the lists above in a language: `label('en', 'TEMPLATE_CATEGORY', 'chill')`. */
export function label<L extends LabelList>(lang: 'de' | 'en' | string, list: L, key: keyof (typeof LABELS_EN)[L]): string {
  const map = (lang === 'en' ? LABELS_EN[list] : LABELS_DE[list]) as Record<PropertyKey, string>;
  return map[key as PropertyKey] ?? (LABELS_DE[list] as Record<PropertyKey, string>)[key as PropertyKey] ?? String(key);
}

/** A whole list in a language, for selects and legends. */
export const labels = <L extends LabelList>(lang: 'de' | 'en' | string, list: L): (typeof LABELS_EN)[L] => (lang === 'en' ? LABELS_EN[list] : (LABELS_DE[list] as unknown as (typeof LABELS_EN)[L]));
