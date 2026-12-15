/**
 * Server texts of the foundation (lane F0). One catalog file per lane, so lanes never edit the same file
 * (design.md of suite-landing-mcp-english, §4). Keys: area.name; {name} placeholders stay in every language.
 * `problem.<code>.title` / `problem.<code>.detail` translate a problem document of that code (http/problem.ts).
 */
const de = {
  'problem.unauthorized.title': 'Bitte melde Dich an.',
  'legal.operatedBy': '{brand} wird betrieben von {operator}.',
  'legal.nav': 'Rechtliches',
  'legal.imprint': 'Impressum',
  'legal.privacy': 'Datenschutz',
  'legal.source': 'Quellcode (AGPL-3.0)',
  'legal.sourceArchive': 'Quellcode dieser Version',
  'legal.interestNote': 'Deine Nachricht nutzen wir nur, um Dir zu antworten und Dich zum Start zu benachrichtigen. Kein Newsletter. Mehr in der {link}.',
  'legal.privacyPolicy': 'Datenschutzerklärung',
} as const;

const en: Record<keyof typeof de, string> = {
  'problem.unauthorized.title': 'Please sign in.',
  'legal.operatedBy': '{brand} is operated by {operator}.',
  'legal.nav': 'Legal',
  'legal.imprint': 'Legal notice',
  'legal.privacy': 'Privacy',
  'legal.source': 'Source code (AGPL-3.0)',
  'legal.sourceArchive': 'Source code of this version',
  'legal.interestNote': 'We use your message only to reply and to tell you when the hosted version is available. No newsletter. More in the {link}.',
  'legal.privacyPolicy': 'privacy policy',
};

export const core = { de, en };
