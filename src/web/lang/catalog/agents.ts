/**
 * Interface texts of lane L2: the Agenten settings page and the connect (OAuth consent) page (design.md of
 * suite-landing-mcp-english, §4). Same shape as core.ts: German source, English with exactly the same keys.
 * The placeholder keys come from F0; L2 replaces them.
 */
const de = {
  'agents.title': 'Agenten',
  'agents.placeholder.title': 'Agenten verbinden: kommt bald',
  'agents.placeholder.body': 'Hier verbindest Du bald einen KI-Assistenten über MCP mit {product}. Er handelt dann mit Deinen Rechten, nicht mehr. Du siehst jeden Aufruf und kannst die Verbindung jederzeit trennen.',
} as const;

const en: Record<keyof typeof de, string> = {
  'agents.title': 'Agents',
  'agents.placeholder.title': 'Connecting agents: coming soon',
  'agents.placeholder.body': 'Soon you can connect an AI assistant to {product} here, through MCP. It then acts with your rights and no more. You see every call and can end the connection at any time.',
};

export const agents = { de, en };
