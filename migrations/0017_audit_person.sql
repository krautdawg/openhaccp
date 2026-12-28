-- Whom an audit entry is about, kept on the entry itself: an erasure has to find the entries of tasks and files that
-- were deleted long before. No foreign key: the entry outlives the row. Fills the new column only, no value changes.
alter table audit_event add column person_id uuid;

alter table audit_event disable trigger audit_event_append_only;
update audit_event e set person_id = p.id from person p where e.entity_type = 'person' and e.entity_id = p.id::text;
update audit_event e set person_id = r.person_id from task r where e.entity_type = 'task' and e.entity_id = r.id::text;
update audit_event e set person_id = r.person_id from file r where e.entity_type = 'file' and e.entity_id = r.id::text;
update audit_event e set person_id = r.person_id from staff_record r where e.entity_type = 'staff_record' and e.entity_id = r.id::text;
-- A deleted file: its upload names the person, each later version names the one before.
with recursive about (file_id, person_id) as (
  select e.entity_id, p.id from audit_event e join person p on p.id::text = e.diff->'person'->>1 and p.organization_id = e.organization_id
  where e.entity_type = 'file' and e.action = 'file.uploaded'
  union
  select e.entity_id, a.person_id from about a join audit_event e on e.diff->'previous'->>1 = a.file_id
  where e.entity_type = 'file' and e.action = 'file.version_uploaded'
)
update audit_event e set person_id = a.person_id from about a where e.entity_type = 'file' and e.entity_id = a.file_id and e.person_id is null;
alter table audit_event enable trigger audit_event_append_only;

create index audit_event_person_idx on audit_event (person_id) where person_id is not null;
