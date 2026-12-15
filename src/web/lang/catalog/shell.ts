/**
 * Interface texts of lane L3: shell, sign-in, setup, overview and platform pages (persons, documents, tasks, communication, settings) (design.md of suite-landing-mcp-english, §4).
 * Same shape as core.ts: German source, English with exactly the same keys (the type enforces it).
 */
const de = {} as const;

const en: Record<keyof typeof de, string> = {};

export const shell = { de, en };
