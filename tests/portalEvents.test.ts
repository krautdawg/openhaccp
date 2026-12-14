import { randomBytes } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { client, reset, setupClub, testApp } from './helpers.ts';
import { PORTAL_COOKIE } from '../src/server/routes/portal.ts';
import { sha256 } from '../src/server/auth/session.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let admin: ReturnType<typeof client>;
let orgId: string;
beforeEach(async () => {
  await reset(ctx.db);
  admin = client(ctx.app, { cookie: (await setupClub(ctx.app)).cookie });
  orgId = (await ctx.db.selectFrom('organization').select('id').executeTakeFirstOrThrow()).id;
});

/** A portal cookie for an address, written straight into the session table (no mail, no rate limit). */
async function signIn(email: string) {
  const token = randomBytes(32).toString('base64url');
  await ctx.db.insertInto('portal_session').values({ token_hash: sha256(token), organization_id: orgId, email, expires_at: new Date(Date.now() + 86_400_000) }).execute();
  return `${PORTAL_COOKIE}=${token}`;
}
const get = (url: string, cookie: string) => ctx.app.inject({ method: 'GET', url: `/api/v1${url}`, headers: { cookie } });
const put = (url: string, body: unknown, cookie: string) => ctx.app.inject({ method: 'PUT', url: `/api/v1${url}`, headers: { cookie }, payload: body as object });

const day = new Date(Date.now() + 30 * 86_400_000).toLocaleDateString('sv-SE');
const from = new Date().toLocaleDateString('sv-SE');
const to = new Date(Date.now() + 120 * 86_400_000).toLocaleDateString('sv-SE');

describe('portal calendar', () => {
  it('shows the member group-visible events, keeps internal calendars private, and subscribes by token', async () => {
    const m = (await admin.post('/members', { firstName: 'Lea', lastName: 'Leser', email: 'lea@example.org', joinDate: '2024-01-01' })).body;
    const cookie = await signIn('lea@example.org');

    // A calendar for everyone, and an internal one limited to a group Lea is not in.
    const open = (await admin.post('/calendars', { name: 'Vereinstermine' })).body.id;
    const board = (await admin.post('/groups', { name: 'Vorstand', shortCode: 'VS', kind: 'board' })).body.id;
    const internal = (await admin.post('/calendars', { name: 'Vorstand intern', groupIds: [board] })).body.id;
    await admin.post('/events', { calendarId: open, title: 'Sommerfest', startsAt: `${day}T15:00`, endsAt: `${day}T20:00` });
    await admin.post('/events', { calendarId: internal, title: 'Vorstandssitzung', startsAt: `${day}T19:00`, endsAt: `${day}T20:00` });

    const seen = () => get(`/portal/events?from=${from}&to=${to}`, cookie).then((r) => (r.json() as { title: string }[]).map((e) => e.title));
    expect(await seen()).toEqual(['Sommerfest']);

    // In the group, the internal calendar becomes visible too.
    await admin.post('/group-memberships', { memberId: m.id, groupId: board, validFrom: '2024-01-01' });
    expect((await seen()).sort()).toEqual(['Sommerfest', 'Vorstandssitzung']);

    // The personal subscription link works without a session and survives independently of the 30-day login.
    expect((await get('/portal/calendar-feed', cookie)).json()).toMatchObject({ active: false });
    const make = async () => new URL(((await ctx.app.inject({ method: 'POST', url: '/api/v1/portal/calendar-feed', headers: { cookie }, payload: {} })).json() as { url: string }).url).searchParams.get('token')!;
    const feedOf = (token: string) => ctx.app.inject({ url: `/api/v1/ics/portal.ics?token=${encodeURIComponent(token)}` });
    const token = await make();
    expect((await get('/portal/calendar-feed', cookie)).json()).toMatchObject({ active: true });
    const ics = await feedOf(token);
    expect(ics.statusCode).toBe(200);
    expect(ics.body).toContain('BEGIN:VCALENDAR');
    expect(ics.body).toContain('Sommerfest');
    expect((await feedOf('nonsense')).statusCode).toBe(404);

    // Review: a new link replaces the old one, revoking ends it, and it goes with the address.
    const second = await make();
    expect((await feedOf(token)).statusCode).toBe(404);
    expect((await feedOf(second)).statusCode).toBe(200);
    expect((await ctx.app.inject({ method: 'DELETE', url: '/api/v1/portal/calendar-feed', headers: { cookie }, payload: {} })).statusCode).toBe(204);
    expect((await feedOf(second)).statusCode).toBe(404);
    const third = await make();
    await admin.patch(`/members/${m.id}`, { email: 'lea.neu@example.org' });
    expect((await feedOf(third)).statusCode).toBe(404);
    const actions = (await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'portal.calendar_feed%').execute()).map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['portal.calendar_feed_created', 'portal.calendar_feed_revoked']));
  });

  it('lets members RSVP to free events with a waitlist, but not to paid ones, and respects the switch', async () => {
    const m = (await admin.post('/members', { firstName: 'Ron', lastName: 'Rueckmeldung', email: 'ron@example.org', joinDate: '2024-01-01' })).body;
    const other = (await admin.post('/members', { firstName: 'Ida', lastName: 'Intern', email: 'ida@example.org', joinDate: '2024-01-01' })).body;
    const cookie = await signIn('ron@example.org');
    const cal = (await admin.post('/calendars', { name: 'Kurse' })).body.id;
    const free = (await admin.post('/events', { calendarId: cal, title: 'Wanderung', startsAt: `${day}T09:00`, endsAt: `${day}T15:00`, maxParticipants: 1 })).body.eventId;
    const paid = (await admin.post('/events', { calendarId: cal, title: 'Kletterkurs', startsAt: `${day}T10:00`, endsAt: `${day}T12:00`, priceCents: 4500 })).body.eventId;

    // The single place is taken by someone else (via the admin), so Ron lands on the waitlist.
    expect((await admin.put(`/events/${free}/occurrences/${day}/participants/${other.id}`, { status: 'yes' })).status).toBe(200);
    expect((await put(`/portal/events/${free}/occurrences/${day}/rsvp`, { memberId: m.id, status: 'yes' }, cookie)).json().status).toBe('waitlist');

    // Paid events are not bookable in the portal.
    expect((await put(`/portal/events/${paid}/occurrences/${day}/rsvp`, { memberId: m.id, status: 'yes' }, cookie)).statusCode).toBe(409);

    // Cancelling the other person's place promotes Ron from the waitlist.
    await admin.put(`/events/${free}/occurrences/${day}/participants/${other.id}`, { status: 'no' });
    expect((await put(`/portal/events/${free}/occurrences/${day}/rsvp`, { memberId: m.id, status: 'no' }, cookie)).json().status).toBe('no');
    expect((await put(`/portal/events/${free}/occurrences/${day}/rsvp`, { memberId: m.id, status: 'yes' }, cookie)).json().status).toBe('yes');

    // With the Termine switch off, the portal shows nothing and refuses RSVP.
    await admin.patch('/organization', { portalFeatures: { events: false } });
    expect((await get(`/portal/events?from=${from}&to=${to}`, cookie)).json()).toEqual([]);
    expect((await put(`/portal/events/${free}/occurrences/${day}/rsvp`, { memberId: m.id, status: 'yes' }, cookie)).statusCode).toBe(403);
  });

  it('Review: no link via an agent token, the link ends with the membership, and a household member with Termine off opens nothing', async () => {
    const lea = (await admin.post('/members', { firstName: 'Lea', lastName: 'Leser', email: 'lea@example.org', joinDate: '2024-01-01' })).body;
    const cookie = await signIn('lea@example.org');
    await admin.patch('/organization', { portalFeatures: { agents: true } });
    const made = await ctx.app.inject({ method: 'POST', url: '/api/v1/portal/tokens', headers: { cookie }, payload: { name: 'Agent' } });
    expect(made.statusCode, made.body).toBe(201);
    const token = made.json().token as string;
    const agent = client(ctx.app, { token });
    const viaAgent = await agent.post('/portal/calendar-feed', {});
    expect(viaAgent.status, JSON.stringify(viaAgent.body)).toBe(403);
    expect((await agent.del('/portal/calendar-feed')).status).toBe(403);

    // Payer Pia sees Termine; her household member Kai is on the board, but his own group switches Termine off.
    const pia = (await admin.post('/members', { firstName: 'Pia', lastName: 'Zahler', email: 'pia@example.org', joinDate: '2024-01-01' })).body;
    const kai = (await admin.post('/members', { firstName: 'Kai', lastName: 'Zahler', joinDate: '2024-01-01' })).body;
    const piaPerson = (await ctx.db.selectFrom('member').select('person_id').where('id', '=', pia.id).executeTakeFirstOrThrow()).person_id;
    const hh = await admin.post('/households', { name: 'Zahler', payerPersonId: piaPerson });
    expect(hh.status, JSON.stringify(hh.body)).toBe(201);
    for (const m of [pia, kai]) await ctx.db.updateTable('member').set({ household_id: hh.body.id }).where('id', '=', m.id).execute();
    const off = (await admin.post('/groups', { name: 'Ohne Termine', shortCode: 'OT' })).body.id;
    expect((await admin.patch(`/groups/${off}`, { portalOverrides: { events: 'deny' } })).status).toBe(200);
    const board = (await admin.post('/groups', { name: 'Vorstand', shortCode: 'VS', kind: 'board' })).body.id;
    for (const g of [off, board]) await admin.post('/group-memberships', { memberId: kai.id, groupId: g, validFrom: '2024-01-01' });
    const open = (await admin.post('/calendars', { name: 'Vereinstermine' })).body.id;
    const internal = (await admin.post('/calendars', { name: 'Vorstand intern', groupIds: [board] })).body.id;
    await admin.post('/events', { calendarId: open, title: 'Sommerfest', startsAt: `${day}T15:00`, endsAt: `${day}T20:00` });
    await admin.post('/events', { calendarId: internal, title: 'Vorstandssitzung', startsAt: `${day}T19:00`, endsAt: `${day}T20:00` });
    const pc = await signIn('pia@example.org');
    const titles = ((await get(`/portal/events?from=${from}&to=${to}`, pc)).json() as { title: string }[]).map((e) => e.title);
    expect(titles).toContain('Sommerfest');
    expect(titles).not.toContain('Vorstandssitzung');

    // Post-merge review: an existing person who takes over Lea's address ends her link.
    const old = new URL(((await ctx.app.inject({ method: 'POST', url: '/api/v1/portal/calendar-feed', headers: { cookie }, payload: {} })).json() as { url: string }).url).searchParams.get('token')!;
    const kaiPerson = (await ctx.db.selectFrom('member').select('person_id').where('id', '=', kai.id).executeTakeFirstOrThrow()).person_id;
    await ctx.db.updateTable('person').set({ email: 'lea@example.org' }).where('id', '=', kaiPerson).execute();
    expect((await ctx.app.inject({ url: `/api/v1/ics/portal.ics?token=${encodeURIComponent(old)}` })).statusCode).toBe(404);
    await ctx.db.updateTable('person').set({ email: null }).where('id', '=', kaiPerson).execute();

    // Lea leaves the club: her link stops for good, also for whoever gets the address next.
    const link = new URL(((await ctx.app.inject({ method: 'POST', url: '/api/v1/portal/calendar-feed', headers: { cookie }, payload: {} })).json() as { url: string }).url).searchParams.get('token')!;
    const feedOf = () => ctx.app.inject({ url: `/api/v1/ics/portal.ics?token=${encodeURIComponent(link)}` });
    // Termine switched off and on again: the link survives (empty meanwhile).
    await admin.patch('/organization', { portalFeatures: { events: false } });
    expect((await feedOf()).statusCode).toBe(200);
    await admin.patch('/organization', { portalFeatures: { events: true } });
    expect((await feedOf()).body).toContain('Sommerfest');
    // Someone new joins under the same address: Lea's link does not open their calendars.
    const ben = (await admin.post('/members', { firstName: 'Ben', lastName: 'Neu', email: 'lea@example.org', joinDate: '2024-01-01' })).body;
    await admin.post('/group-memberships', { memberId: ben.id, groupId: board, validFrom: '2024-01-01' });
    expect((await feedOf()).body).not.toContain('Vorstandssitzung');
    await ctx.db.updateTable('member').set({ status: 'former', exit_date: '2025-01-01' }).where('id', '=', lea.id).execute();
    await ctx.db.updateTable('member').set({ status: 'former', exit_date: '2025-01-01' }).where('id', '=', ben.id).execute();
    expect((await feedOf()).statusCode).toBe(404);
    expect(await ctx.db.selectFrom('portal_calendar_token').select('id').where('email', '=', 'lea@example.org').execute()).toEqual([]);
  });
});
