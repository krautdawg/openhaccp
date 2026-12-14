-- Fee pause and time-limited reduction per fee assignment (change fee-pause-and-revenue-accounts).
-- pause: periods inside [starts_on, ends_on] are not billed; reduction: periods starting inside it cost less.
create table fee_adjustment (
  id uuid primary key default uuidv7(),
  organization_id uuid not null references organization(id),
  assignment_id uuid not null references fee_assignment(id) on delete cascade,
  kind text not null check (kind in ('pause', 'reduction')),
  starts_on date not null,
  ends_on date not null,
  reduction_cents bigint check (reduction_cents > 0),
  reduction_percent int check (reduction_percent between 1 and 100),
  reason text not null check (length(reason) between 1 and 200),
  created_by uuid references app_user(id),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on),
  check ((kind = 'pause' and reduction_cents is null and reduction_percent is null)
      or (kind = 'reduction' and (reduction_cents is null) <> (reduction_percent is null))),
  -- One pause and one reduction at a time per assignment, so the fee run never has to choose.
  constraint fee_adjustment_no_overlap exclude using gist (assignment_id with =, kind with =, daterange(starts_on, ends_on, '[]') with &&)
);
create index fee_adjustment_assignment on fee_adjustment (assignment_id);
