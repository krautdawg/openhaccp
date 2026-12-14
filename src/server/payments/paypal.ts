// PayPal Orders API v2 and webhook verification, over plain fetch (no SDK, no PayPal script in the browser).
// Redirect checkout: the member goes to PayPal and comes back through return_url; this server captures.
// Ported from the KI Klub Werder Klubraum; the configuration comes per club instead of from the environment.
import { createHash } from 'node:crypto';
import { config } from '../config.ts';

export type FetchFn = typeof fetch;

export interface PaypalConfig {
  clientId: string;
  secret: string;
  webhookId: string | null;
  baseUrl: string;
  /** shown on PayPal's page */
  brandName: string;
}

export function paypalBaseUrl(env: 'sandbox' | 'live') {
  return config.paypalApiBase ?? (env === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com');
}

// Without a limit a request could hang for ever, and the capture holds a claim meanwhile.
const TIMEOUT_MS = 15_000;
const withTimeout = (init: RequestInit): RequestInit => ({ ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });

/** "30.00" → 3000. Only real decimals with at most two places; parseFloat would accept "30abc" or "3e1". */
export function centsFromValue(value: string | undefined): number | null {
  if (!value || !/^\d{1,9}(\.\d{1,2})?$/.test(value)) return null;
  const [euro, cent = ''] = value.split('.');
  return Number(euro) * 100 + Number(cent.padEnd(2, '0'));
}

/** One cached access token per app and secret: clubs have their own apps, and a changed secret must be checked anew. */
const tokens = new Map<string, { token: string; expires: number }>();

export async function accessToken(c: PaypalConfig, f: FetchFn = fetch, now = Date.now()): Promise<string> {
  const key = `${c.baseUrl}|${c.clientId}|${createHash('sha256').update(c.secret).digest('hex')}`;
  const cached = tokens.get(key);
  if (cached && cached.expires > now + 30_000) return cached.token;
  const res = await f(`${c.baseUrl}/v1/oauth2/token`, withTimeout({
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.secret}`).toString('base64')}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  }));
  if (!res.ok) throw new Error(`PayPal token: HTTP ${res.status}`);
  const data = (await res.json()) as { access_token: string; expires_in: number };
  tokens.set(key, { token: data.access_token, expires: now + data.expires_in * 1000 });
  return data.access_token;
}

export const clearTokenCache = () => tokens.clear();

export interface NewOrder {
  /** our paypal_payment id; comes back as custom_id */
  paymentId: string;
  amountCents: number;
  description: string;
  returnUrl: string;
  cancelUrl: string;
}

export function orderBody(o: NewOrder, brandName: string) {
  return {
    intent: 'CAPTURE',
    purchase_units: [{
      reference_id: o.paymentId,
      custom_id: o.paymentId,
      // PayPal wants invoice_id unique per account, and other apps may book on the same account: a prefix keeps them apart.
      invoice_id: `OV-${o.paymentId}`,
      description: o.description.slice(0, 127),
      amount: { currency_code: 'EUR', value: (o.amountCents / 100).toFixed(2) },
    }],
    payment_source: {
      paypal: {
        experience_context: { user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING', locale: 'de-DE', brand_name: brandName.slice(0, 127), return_url: o.returnUrl, cancel_url: o.cancelUrl },
      },
    },
  };
}

export async function createOrder(o: NewOrder, c: PaypalConfig, f: FetchFn = fetch): Promise<{ orderId: string; approveUrl: string }> {
  const token = await accessToken(c, f);
  const res = await f(`${c.baseUrl}/v2/checkout/orders`, withTimeout({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': o.paymentId },
    body: JSON.stringify(orderBody(o, c.brandName)),
  }));
  if (!res.ok) throw new Error(`PayPal order: HTTP ${res.status}`);
  const data = (await res.json()) as { id?: string; links?: { rel: string; href: string }[] };
  const approveUrl = data.links?.find((l) => l.rel === 'payer-action')?.href;
  if (!data.id || !approveUrl) throw new Error('PayPal order: no payer-action link');
  return { orderId: data.id, approveUrl };
}

export interface PaypalState {
  /** status of the capture if there is one, else of the order */
  status: string;
  captureId: string | null;
  amountCents: number | null;
  currency: string | null;
  customId: string | null;
  /** PayPal's error code on 422 (details[0].issue) */
  issue: string | null;
}

type OrderResponse = {
  status?: string;
  details?: { issue?: string }[];
  purchase_units?: { custom_id?: string; payments?: { captures?: { id: string; status: string; custom_id?: string; amount?: { value?: string; currency_code?: string } }[] } }[];
};

/** Capture responses and order details both carry the captures under purchase_units[0].payments. */
export function stateOf(data: OrderResponse): PaypalState {
  const unit = data.purchase_units?.[0];
  // An order can hold several capture attempts; a declined one must not hide a completed or pending one.
  const captures = unit?.payments?.captures ?? [];
  const capture = captures.find((x) => x.status === 'COMPLETED') ?? captures.find((x) => x.status === 'PENDING') ?? captures.at(-1);
  return {
    status: capture?.status ?? data.status ?? 'UNKNOWN',
    captureId: capture?.id ?? null,
    amountCents: centsFromValue(capture?.amount?.value),
    currency: capture?.amount?.currency_code ?? null,
    customId: unit?.custom_id ?? capture?.custom_id ?? null,
    issue: data.details?.[0]?.issue ?? null,
  };
}

export async function captureOrder(orderId: string, c: PaypalConfig, f: FetchFn = fetch): Promise<PaypalState> {
  const token = await accessToken(c, f);
  const res = await f(`${c.baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, withTimeout({
    method: 'POST',
    // A fixed request id makes a repeated capture idempotent at PayPal: retrying never charges twice.
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'PayPal-Request-Id': `capture-${orderId}` },
  }));
  // 422 = refused (not approved, already captured, declined …); what holds is read from the order afterwards.
  if (!res.ok && res.status !== 422) throw new Error(`PayPal capture: HTTP ${res.status}`);
  return stateOf((await res.json()) as OrderResponse);
}

export async function getOrder(orderId: string, c: PaypalConfig, f: FetchFn = fetch): Promise<PaypalState> {
  const token = await accessToken(c, f);
  const res = await f(`${c.baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}`, withTimeout({ method: 'GET', headers: { Authorization: `Bearer ${token}` } }));
  if (!res.ok) throw new Error(`PayPal order details: HTTP ${res.status}`);
  return stateOf((await res.json()) as OrderResponse);
}

export interface WebhookHeaders { authAlgo: string; certUrl: string; transmissionId: string; transmissionSig: string; transmissionTime: string }

export function webhookHeaders(headers: Record<string, string | string[] | undefined>): WebhookHeaders | null {
  const h = (name: string) => {
    const v = headers[name];
    return Array.isArray(v) ? v[0] : v;
  };
  const w = { authAlgo: h('paypal-auth-algo'), certUrl: h('paypal-cert-url'), transmissionId: h('paypal-transmission-id'), transmissionSig: h('paypal-transmission-sig'), transmissionTime: h('paypal-transmission-time') };
  return Object.values(w).some((v) => !v) ? null : (w as WebhookHeaders);
}

/** Checks the signature through PayPal's API. Without a webhook id nothing is valid. Throws when PayPal is unreachable. */
export async function verifyWebhook(w: WebhookHeaders, raw: string, c: PaypalConfig, f: FetchFn = fetch): Promise<boolean> {
  if (!c.webhookId) return false;
  let event: unknown;
  try {
    event = JSON.parse(raw);
  } catch {
    return false;
  }
  const token = await accessToken(c, f);
  const res = await f(`${c.baseUrl}/v1/notifications/verify-webhook-signature`, withTimeout({
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ auth_algo: w.authAlgo, cert_url: w.certUrl, transmission_id: w.transmissionId, transmission_sig: w.transmissionSig, transmission_time: w.transmissionTime, webhook_id: c.webhookId, webhook_event: event }),
  }));
  if (res.status >= 500) throw new Error(`PayPal webhook check: HTTP ${res.status}`);
  if (!res.ok) return false;
  return ((await res.json()) as { verification_status?: string }).verification_status === 'SUCCESS';
}

/** The capture of a PAYMENT.CAPTURE.COMPLETED event, else null. */
export function captureOfEvent(event: unknown): PaypalState | null {
  const e = event as { event_type?: string; resource?: { id?: string; status?: string; custom_id?: string; amount?: { value?: string; currency_code?: string } } } | null;
  if (!e || e.event_type !== 'PAYMENT.CAPTURE.COMPLETED' || !e.resource?.id) return null;
  return { status: e.resource.status ?? 'UNKNOWN', captureId: e.resource.id, amountCents: centsFromValue(e.resource.amount?.value), currency: e.resource.amount?.currency_code ?? null, customId: e.resource.custom_id ?? null, issue: null };
}
