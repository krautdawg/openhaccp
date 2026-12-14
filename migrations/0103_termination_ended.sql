-- What a termination ended, with the previous end dates, so withdrawing it restores exactly that
-- (change members-views-detail-termination). Shape: {"groups": [{"id", "validTo"}], "fees": [{"id", "validTo"}]}.
alter table member add column termination_ended jsonb;
