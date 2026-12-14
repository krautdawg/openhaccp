-- Opt-in per club: the link in the portal code mail signs in right away (the page sends the POST itself).
alter table organization add column portal_magic_link boolean not null default false;
