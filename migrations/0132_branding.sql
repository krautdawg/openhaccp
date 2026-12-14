-- Club branding (change branding): a portal name shown instead of "OpenVerein" and a logo. The logo is a club file
-- (purpose logo), so the file sweep keeps its bytes; null = no logo.
alter table file drop constraint file_purpose_check;
alter table file add constraint file_purpose_check check (purpose in ('document', 'receipt', 'export', 'photo', 'signature', 'logo'));

alter table organization
  add column portal_name text check (length(portal_name) between 1 and 60),
  add column logo_file_id uuid references file on delete set null;
