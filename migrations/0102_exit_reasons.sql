-- Configurable exit reasons for the termination sheet (change members-views-detail-termination).
alter table organization add column exit_reasons text[] not null
  default array['Umzug', 'Keine Zeit mehr', 'Beitrag zu hoch', 'Gesundheitliche Gründe', 'Wechsel in einen anderen Verein', 'Verstorben'];
