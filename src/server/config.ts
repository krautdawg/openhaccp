import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { BRAND } from '../shared/brand.ts';
const env = process.env;

export const config = {
  port: Number(env.PORT ?? 3400),
  /** Search engines may index the pages only with ALLOW_INDEXING=true; otherwise every page says noindex. */
  allowIndexing: env.ALLOW_INDEXING === 'true',
  /** API requests per minute and client address (one office behind one address shares it) */
  rateLimitPerMinute: Math.max(Number(env.RATE_LIMIT_PER_MINUTE ?? 600) || 600, 60),
  databaseUrl: env.DATABASE_URL ?? 'postgres://openapps:openapps@localhost:55440/openhaccp_dev',
  cookieSecure: env.COOKIE_SECURE === 'true',
  // Comma-separated proxy addresses/CIDRs whose X-Forwarded-For is trusted (e.g. "127.0.0.1,172.16.0.0/12").
  // Empty = trust no proxy, so clients cannot pick their own rate-limit key.
  trustProxy: (env.TRUST_PROXY ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  demoMode: env.DEMO_MODE === 'true',
  /** Host names whose visitors get English by default (comma list, e.g. "haccp.example.com"); every other host gets German. */
  enHosts: (env.EN_HOSTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
  // Hours between demo resets; 0 = never. Capped at 24 days (setInterval's limit).
  demoResetHours: demoResetHours(env.DEMO_RESET_HOURS),
  // Public address of this installation, used in links inside e-mails.
  publicUrl: (env.PUBLIC_URL ?? `http://localhost:${env.PORT ?? 3400}`).replace(/\/$/, ''),
  // Uploaded files, stored by SHA-256 (content-addressed). Mount a volume here in production.
  filesDir: env.FILES_DIR ?? 'data/files',
  smtpUrl: env.SMTP_URL ?? 'smtp://localhost:11125',
  mailFrom: env.MAIL_FROM ?? BRAND.mailFrom,
  /** PEM key, base64 encoded; with it every mail is DKIM-signed for the domain of MAIL_FROM (for relays that do not sign). */
  dkimPrivateKey: Buffer.from(env.DKIM_PRIVATE_KEY ?? '', 'base64').toString('utf8'),
  dkimSelector: env.DKIM_SELECTOR || 'openapp',
  // shortcut: a fixed development key when DATA_KEY is unset outside production; set a real one for any organisation data.
  dataKey: env.DATA_KEY || (env.NODE_ENV === 'production' ? '' : 'b3BlbnZlcmVpbi1kZXZlbG9wbWVudC1rZXktbm90LXNlY3JldA=='),
  // Webhooks to private addresses or plain http: only for development and tests (SSRF guard).
  webhooksAllowPrivate: env.WEBHOOKS_ALLOW_PRIVATE === 'true',
  webDist: env.WEB_DIST ?? fileURLToPath(new URL('../../dist/web', import.meta.url)),
  /** The landing page served at "/": one HTML file per language (de.html, en.html) plus its images (decision D14). */
  landingDir: env.LANDING_DIR ?? fileURLToPath(new URL('../landing', import.meta.url)),
  /** Where the landing page's contact links point (%CONTACT_URL% in its HTML); a web address, never stored in the repo as a mail address. */
  contactUrl: env.CONTACT_URL || `${BRAND.sourceUrl}/issues`,
  /** Who runs this installation (free text, e.g. name and postal address), shown in the footer; empty = no operator line. */
  operatorLine: env.OPERATOR_LINE ?? '',
  /** Legal notice and privacy policy of the operator; "%LANG%" becomes de or en. Empty = no link. */
  imprintUrl: env.IMPRINT_URL ?? '',
  privacyUrl: env.PRIVACY_URL ?? '',
  /** Managed hosting: several organisations, each under its own host name; organisations are created through the operator API. */
  multiTenant: env.MULTI_TENANT === 'true',
  /** Secret for the operator API (header X-Operator-Token), at least 32 characters; only used with MULTI_TENANT. */
  operatorToken: env.OPERATOR_TOKEN ?? '',
  /** OIDC issuers over plain http: only for development and tests. */
  oidcAllowHttp: env.OIDC_ALLOW_HTTP === 'true',
  /** OIDC issuers (and the endpoints they name) in private networks: only for development and tests. */
  oidcAllowPrivate: env.OIDC_ALLOW_PRIVATE === 'true',
  /**
   * Count an OIDC sign-in as the second factor when the ID token proves MFA (#140): `amr` holds a value from oidcMfaAmr
   * (default `mfa`; never a combination of methods, RFC 8176) or `acr` is one of oidcMfaAcr.
   * Off by default; only for one provider the operator controls (refused with MULTI_TENANT, where organisations set their own).
   */
  oidcTrustMfa: env.OIDC_TRUST_MFA === 'true',
  oidcMfaAmr: (env.OIDC_MFA_AMR || 'mfa').split(',').map((s) => s.trim()).filter(Boolean),
  oidcMfaAcr: (env.OIDC_MFA_ACR ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  /** Sign-up page of a hosted edition; set, the landing page offers the trial there instead of "Interesse melden". */
  hostedSignupUrl: env.HOSTED_SIGNUP_URL ?? '',
  /** Source archive of the running version (AGPL-3.0 section 13), written by the Dockerfile; absent in development. */
  sourceArchive: env.SOURCE_ARCHIVE ?? fileURLToPath(new URL('../../source/source.tar.gz', import.meta.url)),
  /** Commit of the running version: GIT_SHA, else SOURCE_COMMIT (Coolify sets it), else the file the Dockerfile wrote next to the archive; empty = unknown. */
  gitSha: env.GIT_SHA || env.SOURCE_COMMIT || readOptional(fileURLToPath(new URL('../../source/GIT_SHA', import.meta.url))),
  /** Managed hosting: the most mails per minute any one organisation may send through the shared server. */
  mailPerMinuteMax: Number(env.MAIL_PER_MINUTE_MAX ?? 60),
};
if (config.multiTenant && config.operatorToken.length < 32) throw new Error('MULTI_TENANT=true braucht OPERATOR_TOKEN mit mindestens 32 Zeichen.');
if (config.multiTenant && config.oidcTrustMfa) throw new Error('OIDC_TRUST_MFA gilt nur für eine Organisation: Mit MULTI_TENANT richtet jede Organisation ihren eigenen Anbieter ein.');
if (config.hostedSignupUrl && !/^https?:\/\//.test(config.hostedSignupUrl)) throw new Error('HOSTED_SIGNUP_URL muss eine http- oder https-Adresse sein.');
if (config.multiTenant && config.demoMode) throw new Error('DEMO_MODE und MULTI_TENANT schließen sich aus.');

/** Whole hours between demo resets, 0 to switch them off; anything else stops the start (a typo must not mean "never"). */
export function demoResetHours(v: string | undefined) {
  if (v === undefined || v === '') return 24;
  if (!/^\d+$/.test(v.trim()) || Number(v) > 24 * 24) throw new Error(`DEMO_RESET_HOURS muss eine ganze Zahl von 0 bis 576 sein, nicht „${v}“.`);
  return Number(v);
}

function readOptional(path: string) {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return '';
  }
}
