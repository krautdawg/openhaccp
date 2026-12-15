/**
 * Where the single-page app lives (decision D13 of suite-landing-mcp-english): every app page sits under this path,
 * the landing page at "/", the API at /api/v1, the MCP server at /mcp. Product-neutral (chassis).
 */
export const APP_BASE = '/app';

/** "/einladung" → "/app/einladung"; "/" → "/app/". */
export const appPath = (path: string) => `${APP_BASE}${path.startsWith('/') ? path : `/${path}`}`;
