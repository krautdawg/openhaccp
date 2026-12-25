/**
 * The product's name and artwork in one place. Everything the user sees (page titles, sign-in pages, navigation,
 * e-mails, PDFs, OpenAPI title) reads from here; colours and fonts live in src/web/styles/tokens.css.
 * To rebrand a product: change these values, replace the two files in src/web/public/, and edit tokens.css.
 */
export const BRAND = {
  /** Full product name, e.g. in page titles and e-mail signatures. */
  name: 'OpenHACCP',
  /** Short name where space is tight (navigation rail, app title). */
  shortName: 'OpenHACCP',
  /** One line about the product, for the sign-in page and the OpenAPI description. */
  tagline: 'HACCP-Eigenkontrolle für Deine Küche, sauber dokumentiert',
  /** Served from src/web/public/, which the build puts under the app's base path (/app). */
  logo: '/app/logo.svg',
  favicon: '/app/favicon.svg',
  /** The logo as PNG for e-mails (mail clients show no SVG), relative to the app's address. Same drawing as `logo`. */
  logoMail: '/logo-mail.png',
  /** Browser UI colour (address bar on phones); keep it in step with --rail in tokens.css. */
  themeColor: '#0f4c55',
  /** The same for the dark theme. */
  themeColorDark: '#0b3a42',
  /** Default sender when neither MAIL_FROM nor the organisation's own sender is set. */
  mailFrom: 'OpenHACCP <noreply@example.org>',
  /** Base of RFC 9457 problem type URIs. */
  problemBase: 'https://haccp.saas-killer.de/problems/',
  /** Source code link (AGPL: users of a network service may ask for the source). Point it at the product's own repository. */
  sourceUrl: 'https://github.com/krautdawg/openhaccp',
} as const;
