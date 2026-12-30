/** Topics a webhook may subscribe to: business records only (no sign-ins, users, keys or exports). A product adds its own. */
export const WEBHOOK_TOPICS = {
  person: 'Personen',
  task: 'Aufgaben',
  file: 'Dokumente',
  check: 'Kontrollen',
  deviation: 'Abweichungen',
  dish: 'Allergene',
  haccp_concept: 'HACCP-Konzept',
  finding: 'Mängel',
  food_label: 'Etiketten',
  sensor: 'Sensoren',
} as const;
export type WebhookTopic = keyof typeof WEBHOOK_TOPICS;
