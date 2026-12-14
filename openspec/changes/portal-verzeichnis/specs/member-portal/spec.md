## ADDED Requirements

### Requirement: Mitgliederverzeichnis im Portal
Das System MUSS (SHALL) Mitgliedern mit der Portalfunktion „Mitgliederverzeichnis“ die aktuellen Mitglieder des Vereins zeigen: aktive und gekündigte bis zu ihrem Austrittsdatum, jeweils mit Namen und den für Mitglieder sichtbaren Gruppen. Die Kontaktadresse DARF es NUR (SHALL) zeigen, wenn das Mitglied sie für Mitglieder oder öffentlich freigibt; Anzeigename, Bio, Ort, Organisation und Links NUR in der vom Vorstand freigegebenen Fassung. Mitglieder mit verborgenem Profil, anonymisierte Personen, Minderjährige (nach bekanntem Geburtsdatum), Mitglieder, denen eine ihrer Gruppen die Funktion verbietet, und Mitglieder ohne Zugang zur Profilseite (wo sie sich verbergen könnten) DÜRFEN NICHT (SHALL NOT) erscheinen. Die Antwort DARF NICHT (SHALL NOT) zwischengespeichert werden. Öffnen DARF es NUR (SHALL), wer eine eigene aktuelle Mitgliedschaft mit der Funktion hat; die zahlende Person eines Haushalts ohne eigene Mitgliedschaft nicht.

#### Scenario: Kontakt nur mit Freigabe
- **WHEN** ein Mitglied die Sichtbarkeit seines Kontakts auf „Vorstand“ lässt
- **THEN** zeigt das Verzeichnis seinen Namen, aber keine E-Mail-Adresse

#### Scenario: Ungeprüfter Profiltext bleibt verborgen
- **WHEN** ein Mitglied Anzeigename oder Bio ändert und der Vorstand die neue Fassung noch nicht freigegeben hat
- **THEN** zeigt das Verzeichnis den bürgerlichen Namen und keinen Profiltext

#### Scenario: Verborgenes Profil
- **WHEN** ein Mitglied sein Profil verbirgt
- **THEN** erscheint es nicht im Verzeichnis

#### Scenario: Ausgetreten
- **WHEN** das Austrittsdatum eines gekündigten Mitglieds vergangen ist
- **THEN** erscheint es nicht mehr im Verzeichnis

#### Scenario: Minderjährige erscheinen nicht
- **WHEN** ein Mitglied laut Geburtsdatum unter 18 ist
- **THEN** erscheint es nicht im Verzeichnis, auch ohne Gruppe, die es verbietet

#### Scenario: Gruppe hält ihre Mitglieder heraus
- **WHEN** eine Gruppe „Kinder“ das Mitgliederverzeichnis verbietet
- **THEN** sehen ihre Mitglieder es nicht und erscheinen auch nicht darin

#### Scenario: Zahlende Person ohne eigene Mitgliedschaft
- **WHEN** die zahlende Person eines Haushalts selbst kein aktuelles Mitglied ist
- **THEN** lehnt das Portal das Verzeichnis mit 403 ab
