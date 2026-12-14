-- An outgoing bank movement can pay (or just confirm) a supplier receipt (change bank-matching-for-new-clubs).
alter table bank_transaction add column receipt_id uuid references receipt(id);
-- true when the link itself posted the receipt's payment, so undoing the link reverses it.
alter table bank_transaction add column receipt_posted boolean not null default false;
alter table bank_transaction add constraint bank_transaction_receipt_matched check (receipt_id is null or status = 'matched');
create unique index bank_transaction_receipt_idx on bank_transaction (receipt_id) where receipt_id is not null;

-- Paid receipts stay frozen, except one way back: paid -> open after its payment entry was reversed
-- (undoing a bank link). The journal keeps the entry and its reversal.
create or replace function receipt_guard() returns trigger language plpgsql as $$
declare s text;
begin
  if tg_table_name = 'receipt' then
    if tg_op = 'DELETE' then raise exception 'receipts are voided, not deleted' using errcode = 'check_violation', constraint = 'receipt_frozen'; end if;
    if old.status = 'paid' and new.status = 'open'
       and (new.total_cents, new.supplier, new.number, new.receipt_date, new.file_id, new.self_reason) is not distinct from (old.total_cents, old.supplier, old.number, old.receipt_date, old.file_id, old.self_reason)
       and new.paid_on is null and new.money_account_id is null and new.journal_entry_id is null
       and exists (select 1 from journal_entry where reverses_id = old.journal_entry_id) then
      return new;
    end if;
    -- Only paid -> void is allowed after payment, and the posting columns never change again.
    if old.status <> 'open' and (
         (new.total_cents, new.supplier, new.number, new.receipt_date, new.file_id, new.self_reason, new.paid_on, new.money_account_id, new.journal_entry_id)
           is distinct from (old.total_cents, old.supplier, old.number, old.receipt_date, old.file_id, old.self_reason, old.paid_on, old.money_account_id, old.journal_entry_id)
         or old.status = 'void' or (old.status = 'paid' and new.status not in ('paid', 'void'))) then
      raise exception 'receipt is posted' using errcode = 'check_violation', constraint = 'receipt_frozen';
    end if;
    return new;
  end if;
  -- Lines: both the old and the new receipt must still be open.
  if tg_op <> 'INSERT' then
    select status into s from receipt where id = old.receipt_id;
    if s is not null and s <> 'open' then raise exception 'receipt is posted' using errcode = 'check_violation', constraint = 'receipt_frozen'; end if;
  end if;
  if tg_op <> 'DELETE' then
    select status into s from receipt where id = new.receipt_id;
    if s is not null and s <> 'open' then raise exception 'receipt is posted' using errcode = 'check_violation', constraint = 'receipt_frozen'; end if;
  end if;
  return coalesce(new, old);
end $$;
