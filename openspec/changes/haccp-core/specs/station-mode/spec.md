## ADDED Requirements

### Requirement: Stationszugang für geteilte Geräte
Das System MUSS (SHALL) einen Zugang mit der eingebauten Rolle Station für geteilte Geräte (Wandtablet) anbieten, der nur Heute, die Erfassung und das Allergenblatt sieht. Bei jedem Eintrag, jeder Korrektur und jedem Überspringen über einen Stationszugang MUSS die ausführende Person ihren Namen antippen und ihre 4-stellige PIN eingeben; ohne gültige PIN DARF nichts gespeichert werden.

#### Scenario: Erfassen am Wandtablet
- **WHEN** am Tablet mit Stationszugang Ayşe ihren Namen antippt, ihre PIN eingibt und 3 °C speichert
- **THEN** nennt der Eintrag Ayşe als ausführende Person und den Stationszugang als erfassenden Zugang

#### Scenario: Station ohne PIN
- **WHEN** ein Stationszugang einen Eintrag ohne Person und PIN sendet
- **THEN** lehnt das System mit `performer-required` ab

### Requirement: Persönliche Anmeldung
Das System MUSS (SHALL) Einträge auch über eine persönliche Anmeldung annehmen; dann ist die ausführende Person die mit dem Zugang verknüpfte Person aus dem Team, ohne PIN. Ein persönlicher Zugang ohne verknüpfte Person DARF keine Einträge speichern und MUSS auf die Verknüpfung im Team hinweisen.

#### Scenario: Zugang ohne Person
- **WHEN** eine Inhaberin, deren Zugang mit keiner Person im Team verknüpft ist, eine Messung speichert
- **THEN** lehnt das System mit `no-staff-person` ab und verlinkt auf Team

### Requirement: PIN-Regeln und Sperre
Das System MUSS (SHALL) PINs aus genau 4 Ziffern annehmen, vier gleiche Ziffern und auf- oder absteigende Folgen ablehnen und PINs nur als Argon2-Hash wie Passwörter speichern. Nach 5 falschen Eingaben in Folge MUSS die PIN der Person 15 Minuten gesperrt sein (`staff.pin_locked`) oder bis Küchenleitung oder Inhaber:in sie entsperren (`staff.pin_reset`); eine richtige Eingabe setzt den Zähler zurück. Die Antwort auf eine falsche PIN DARF nicht verraten, ob die Person existiert.

#### Scenario: Fünfmal falsch
- **WHEN** für eine Person fünfmal hintereinander eine falsche PIN eingegeben wird
- **THEN** lehnt das System auch die richtige PIN 15 Minuten lang ab und meldet die Sperre

#### Scenario: Triviale PIN
- **WHEN** jemand die PIN 1234 setzen will
- **THEN** lehnt das System ab

### Requirement: Personenauswahl
Das System MUSS (SHALL) an der Station die aktiven Mitarbeitenden mit Anzeigename und Initialen zeigen, ohne weitere personenbezogene Daten, und Personen ohne PIN als „PIN fehlt“ kennzeichnen, sodass sie dort nicht erfassen können.

#### Scenario: Neue Mitarbeiterin ohne PIN
- **WHEN** eine Mitarbeiterin noch keine PIN hat
- **THEN** ist ihr Name an der Station ausgegraut mit „PIN fehlt – frag die Küchenleitung“
