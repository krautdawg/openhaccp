## MODIFIED Requirements

### Requirement: Kontenplan
Das System MUSS (SHALL) SKR 42 und SKR 49 als versionierte Vorlagen mitliefern, eigene Konten erlauben und bebuchte Konten nur stilllegen, nicht löschen lassen, damit alte Berichte reproduzierbar bleiben. Solange ein Konto keine Buchungen hat, MUSS das System erlauben, seine Nummer zu ändern. Seine Art (Einnahmen, Ausgaben, Geldkonto, Sonstiges) MUSS sich ändern lassen, solange es keine Buchungen hat und nirgends eingetragen ist, wo OpenVerein eine bestimmte Art erwartet (Buchungseinstellungen, Bankkonto, Steuersatz, Beleg, Bankregel, Haushalt, Beitragsplan, Artikel, Rechnungsposition). Steuer- und Transitkonten DÜRFEN ihre Art NICHT ändern. Die Nummer 9000 (Saldenvorträge) DARF weder vergeben noch geändert werden, und das Konto mit ihr behält seine Art. Eine abgelehnte Änderung MUSS mit 409 und einer Begründung antworten. Jede Änderung MUSS mit Vorher und Nachher im Audit-Log in derselben Transaktion stehen.

#### Scenario: Bebuchtes Konto
- **WHEN** ein Admin ein Konto mit gebuchten Positionen löscht
- **THEN** lehnt das System ab und bietet an, es stillzulegen

#### Scenario: Falsche Art beim Anlegen korrigiert
- **WHEN** die Kasse ein neues Konto versehentlich als Ausgaben anlegt und vor der ersten Buchung auf Einnahmen und eine andere Nummer ändert
- **THEN** speichert das System Art und Nummer und schreibt `ledger.account_updated` mit Vorher und Nachher

#### Scenario: Bebuchtes Konto ändert Art oder Nummer
- **WHEN** auf das Konto schon gebucht wurde und jemand Art oder Nummer ändert
- **THEN** lehnt die API mit 409 ab, und das Konto lässt sich nur noch umbenennen, ausblenden oder stilllegen

#### Scenario: Eingetragenes Konto ändert die Art
- **WHEN** ein unbebuchtes Konto als Bankkonto in den Buchungseinstellungen eingetragen ist und jemand seine Art ändert
- **THEN** lehnt die API mit 409 ab, die Nummer lässt sich aber noch ändern
