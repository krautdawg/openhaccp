-- Campai migration (M10/M11): where an imported person came from, so a second run of the same export updates the
-- person instead of creating a duplicate. Both set or both empty; one source id per system and club.
alter table person add column source_system text, add column source_id text;
alter table person add constraint person_source_check check ((source_system is null) = (source_id is null));
create unique index person_source_key on person (organization_id, source_system, source_id) where source_id is not null;
