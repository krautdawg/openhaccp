/**
 * Server texts of the foundation (lane F0). One catalog file per lane, so lanes never edit the same file
 * (design.md of suite-landing-mcp-english, §4). Keys: area.name; {name} placeholders stay in every language.
 * `problem.<code>.title` / `problem.<code>.detail` translate a problem document of that code (http/problem.ts).
 */
const de = {
  'problem.unauthorized.title': 'Bitte melde Dich an.',
} as const;

const en: Record<keyof typeof de, string> = {
  'problem.unauthorized.title': 'Please sign in.',
};

export const core = { de, en };
