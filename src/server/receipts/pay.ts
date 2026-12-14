import { audit } from '../audit.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { assertCashNotNegative, bookingLines, lockJournal, postEntry } from '../ledger/service.ts';
import { orgToday } from '../members/query.ts';
import type { Actor } from '../policy.ts';

/** Posts a receipt's payment: expense lines against the money account, under the journal lock with the cash check. */
export async function payReceipt(tx: Db, actor: Actor, id: string, p: { date: string; moneyAccountId: string }) {
  const r = await tx.selectFrom('receipt').selectAll().where('id', '=', id).where('organization_id', '=', actor.organizationId).forUpdate().executeTakeFirst();
  if (!r) throw notFound('Beleg');
  if (r.status !== 'open') throw new Problem(409, 'not-open', 'Dieser Beleg ist nicht mehr offen.');
  const today = await orgToday(tx, actor.organizationId);
  if (p.date > today) throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'pay.date', message: 'Das Zahldatum liegt in der Zukunft.' }] });
  const lines = await tx.selectFrom('receipt_line').selectAll().where('receipt_id', '=', r.id).orderBy('position').execute();
  await lockJournal(tx, actor.organizationId);
  const b = await bookingLines(tx, actor.organizationId, { kind: 'expense', date: p.date, rateDate: r.receipt_date, moneyAccountId: p.moneyAccountId, lines: lines.map((l) => ({ grossCents: Number(l.gross_cents), accountId: l.account_id, taxRateId: l.tax_rate_id, sphere: l.sphere, costCenterId: l.cost_center_id, text: l.text })) });
  const settings = await tx.selectFrom('ledger_setting').select('cash_account_id').where('organization_id', '=', actor.organizationId).executeTakeFirst();
  if (b.money.id === settings?.cash_account_id) await assertCashNotNegative(tx, actor.organizationId, b.money.id, p.date, -b.total);
  const e = await postEntry(tx, actor.organizationId, { date: p.date, text: `${r.supplier}${r.number ? ` ${r.number}` : ''}`, source: 'receipt', sourceId: r.id, createdBy: actor.userId, lines: b.lines });
  await tx.updateTable('receipt').set({ status: 'paid', paid_on: p.date, money_account_id: b.money.id, journal_entry_id: e.id, updated_at: new Date() }).where('id', '=', r.id).execute();
  await audit(tx, actor.organizationId, actor, { action: 'receipt.paid', entityType: 'receipt', entityId: r.id, diff: { paidOn: [null, p.date], journal: [null, e.number] } });
}
