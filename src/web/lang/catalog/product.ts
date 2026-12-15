/**
 * Interface texts of lane L4 (the product catalog: the product's own pages; for OpenHACCP the HACCP pages (src/web/pages/haccp) and the UI kit (src/web/components/kit)) (design.md of suite-landing-mcp-english, §4).
 * Same shape as core.ts: German source, English with exactly the same keys (the type enforces it).
 */
const de = {} as const;

const en: Record<keyof typeof de, string> = {};

export const product = { de, en };
