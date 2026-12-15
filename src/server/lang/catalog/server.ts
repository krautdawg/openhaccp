/**
 * Server texts of lane L5: problems, mails, PDFs, exports (design.md of suite-landing-mcp-english, §4).
 * Same shape as core.ts: German source, English with exactly the same keys.
 */
const de = {} as const;

const en: Record<keyof typeof de, string> = {};

export const server = { de, en };
