## ADDED Requirements

### Requirement: Werte im Audit-Protokoll nach Modulrecht
Das System MUSS (SHALL) im Audit-Protokoll Vorher- und Nachher-Werte nur zeigen, wenn die lesende Person das Modul des Eintrags lesen darf, bei Einträgen über eine Person auch das Modul Personen; der Eintrag selbst bleibt sichtbar.

#### Scenario: Nur Audit-Recht
- **WHEN** eine Rolle nur `audit:read` hat und einen Eintrag über eine Person liest
- **THEN** sieht sie Zeit, Akteur und Aktion, aber keine Werte
