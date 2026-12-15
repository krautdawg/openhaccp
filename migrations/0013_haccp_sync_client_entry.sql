-- OpenHACCP finish: a queued entry is recorded at most once. Two sync requests with the same client id used to pass the
-- receipt check together; the entry now carries the device's client id, unique per organisation (null for online,
-- sensor and older entries, so existing rows need no change and the append-only trigger is not touched).
alter table check_entry add column client_entry_id uuid;
create unique index check_entry_client_entry_uq on check_entry (organization_id, client_entry_id) where client_entry_id is not null;
