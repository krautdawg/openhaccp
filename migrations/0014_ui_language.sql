-- suite-landing-mcp-english (lane F0): the interface language a user chose with the language switch (de or en).
-- null = none chosen; the request decides (cookie, then the host's default, EN_HOSTS). Capture languages stay where
-- they are (person.preferred_language, station_profile).
alter table app_user add column ui_language text check (ui_language in ('de', 'en'));
