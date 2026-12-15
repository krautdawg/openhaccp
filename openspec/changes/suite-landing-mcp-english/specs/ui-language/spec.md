## ADDED Requirements

### Requirement: Sprache der Oberfläche
Das System MUSS (SHALL) die Oberfläche auf Deutsch (`de`) und Englisch (`en`) in einer Instanz anbieten. Die Sprache MUSS in dieser Reihenfolge bestimmt werden: die gespeicherte Wahl des angemeldeten Kontos, sonst die Wahl dieses Geräts (Cookie `ui_lang`), sonst die Vorgabe des Hosts (Hosts aus `EN_HOSTS` Englisch, alle anderen Deutsch). Die sieben Erfassungssprachen der Erfassungsmasken MÜSSEN unverändert bleiben.

#### Scenario: Gespeicherte Wahl schlägt den Host
- **WHEN** eine Nutzer:in, die Englisch gewählt hat, die App auf dem deutschen Host öffnet
- **THEN** ist die Oberfläche englisch

#### Scenario: Host-Vorgabe
- **WHEN** ein Besucher ohne Wahl die Anmeldung auf einem Host aus `EN_HOSTS` öffnet
- **THEN** ist die Anmeldung englisch

### Requirement: Sprachumschalter
Das System MUSS (SHALL) einen Sprachumschalter in der App-Leiste, im Menü „Mehr“ auf Telefonen und auf den Anmeldeseiten anbieten, der die jeweils andere Sprache in dieser Sprache nennt. Die Wahl MUSS für das Gerät gespeichert werden und, wenn jemand angemeldet ist, am Konto. In der öffentlichen Demo DARF die Wahl NICHT am geteilten Konto gespeichert werden.

#### Scenario: Umschalten bei der Anmeldung
- **WHEN** ein Besucher auf der Anmeldung „English“ wählt und die Seite neu lädt
- **THEN** bleibt die Anmeldung englisch

#### Scenario: Demo
- **WHEN** ein Besucher im Demo-Konto auf Englisch umschaltet
- **THEN** bleibt das Konto ohne gespeicherte Sprache, und der nächste Besucher sieht die Vorgabe seines Hosts

### Requirement: Textkataloge
Jeder Text der Oberfläche, jede Systemmeldung der API, jede E-Mail, jedes PDF und jeder Export MUSS (SHALL) aus einem Textkatalog mit deutscher Quelle und englischer Fassung kommen. Ein fehlender englischer Text MUSS beim Bauen auffallen. Problemdokumente der API MÜSSEN in der Sprache der Anfrage antworten und `Content-Language` senden.

#### Scenario: Problem auf Englisch
- **WHEN** ein nicht angemeldeter Aufruf mit englischer Sprache `/api/v1/auth/me` abfragt
- **THEN** lautet der Titel des Problems „Please sign in.“

### Requirement: Rechtsgrundlage bleibt europäisch und deutsch
Die englische Fassung MUSS (SHALL) eine Übersetzung sein: Grenzwerte, Pflichten und Rechtsgrundlagen MÜSSEN dieselben bleiben und mit ihren Namen genannt werden (Verordnung (EG) Nr. 852/2004, LMHV, IfSG und andere). Die englische Fassung DARF NICHT an britisches oder US-Recht angepasst werden. Demodaten bleiben, wie sie angelegt sind.

#### Scenario: Grenzwert auf Englisch
- **WHEN** eine Nutzer:in mit englischer Oberfläche einen Grenzwert ansieht
- **THEN** nennt die Quelle dieselbe europäische oder deutsche Vorschrift wie die deutsche Fassung
