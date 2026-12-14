/**
 * The product's name and artwork in one place. Everything the user sees (page titles, sign-in pages, navigation,
 * e-mails, PDFs, OpenAPI title) reads from here; colours and fonts live in src/web/styles/tokens.css.
 * To rebrand a product: change these values, replace the two files in src/web/public/, and edit tokens.css.
 */
export const BRAND = {
  /** Full product name, e.g. in page titles and e-mail signatures. */
  name: 'OpenApp',
  /** Short name where space is tight (navigation rail, app title). */
  shortName: 'OpenApp',
  /** One line about the product, for the sign-in page and the OpenAPI description. */
  tagline: 'Verwaltung für Deine Organisation',
  /** Served from src/web/public/. */
  logo: '/logo.svg',
  favicon: '/favicon.svg',
  /** Browser UI colour (address bar on phones); keep it in step with --rail in tokens.css. */
  themeColor: '#12355b',
  /** Default sender when neither MAIL_FROM nor the organisation's own sender is set. */
  mailFrom: 'OpenApp <noreply@example.org>',
  /** Base of RFC 9457 problem type URIs. */
  problemBase: 'https://openapp.example/problems/',
  /** Source code link (AGPL: users of a network service may ask for the source). Point it at the product's own repository. */
  sourceUrl: 'https://github.com/KI-Klub-Werder-e-V/openverein',
} as const;
