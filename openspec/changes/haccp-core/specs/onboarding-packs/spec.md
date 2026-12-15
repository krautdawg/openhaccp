## ADDED Requirements

### Requirement: Vorlagenpakete je Betriebsart
Das System MUSS (SHALL) Vorlagenpakete für Restaurant/Café, Imbiss, Foodtruck/Marktstand, Bäckerei/Konditorei, Fleischerei (Einzelhandel), Gemeinschaftsverpflegung (Caterer, Kantine, Kita-Küche) und Hofladen als Daten im Repository mitliefern. Jede Vorlage MUSS Rechtsgrundlage und https-Quelle tragen; Grenzwerte MÜSSEN aus Gesetz, EU-Verordnung oder BfR-Veröffentlichung belegt sein. Texte MÜSSEN eigene Formulierungen sein; Inhalte aus DIN-Normen, Branchenleitlinien (etwa DEHOGA), IHK-Leitfäden, kommunalen Formularen oder Vorlagen anderer Anbieter DÜRFEN NICHT übernommen werden. Wo das Recht keine Zahl vorgibt (Rückstellproben, Thermometer-Toleranz, Takt der Schädlingskontrolle), MUSS die Vorlage den Wert einstellbar lassen und darf ihn nicht als Pflicht ausgeben.

#### Scenario: Jede Vorlage belegt
- **WHEN** der Test alle Pakete lädt
- **THEN** hat jede Vorlage und jeder Grenzwert eine Rechtsgrundlage und eine https-Quelle, und jede Definition besteht die Schemaprüfung

#### Scenario: Rückstellproben ohne DIN-Werte
- **WHEN** eine Kantine die Vorlage „Rückstellproben“ öffnet
- **THEN** sind Menge und Aufbewahrungsdauer Felder ohne vorgegebene Grenze, und die Quelle ist das BfR-Merkblatt

### Requirement: Einrichtungsassistent
Das System MUSS (SHALL) nach der Ersteinrichtung einen Assistenten unter `/einrichtung` anbieten, der die Betriebsart, die Geräte (mit Vorschlägen der Art, Name änderbar) und die Ruhetage abfragt, das Paket installiert, Mitarbeitende anlegen lässt und mit Heute endet. Der Assistent MUSS jederzeit verlassen und fortgesetzt werden können; solange er nicht abgeschlossen ist, MUSS Heute für Benutzer:innen mit Schreibrecht auf `plan` auf ihn hinweisen.

#### Scenario: Imbiss in fünf Minuten
- **WHEN** eine Inhaberin „Imbiss“ wählt, zwei Kühlschränke, einen Tiefkühler und eine Fritteuse bestätigt und Montag als Ruhetag setzt
- **THEN** zeigt Heute am Dienstag Kacheln für zwei Kühlschränke, den Tiefkühler und das Frittierfett, und das Audit-Protokoll enthält `pack.installed`

### Requirement: Pakete erneut installieren
Das System MUSS (SHALL) ein Paket erneut oder ein zweites Paket zusätzlich installieren lassen, ohne bestehende Vorlagen, Geräte, Profile oder Einträge zu ändern; nur fehlende Vorlagen kommen hinzu (Abgleich über den Vorlagenschlüssel), und das Ergebnis nennt, was hinzukam und was blieb.

#### Scenario: Café bekommt eine Fritteuse
- **WHEN** ein Café, das das Paket Restaurant installiert hat, das Paket Imbiss zusätzlich installiert
- **THEN** kommen nur die fehlenden Vorlagen hinzu, und eigene Änderungen an „Kühltemperatur“ bleiben

### Requirement: Weiterführende Quellen
Das System MUSS (SHALL) je Paket Links auf weiterführende frei zugängliche Quellen zeigen (etwa das EU-Register der nationalen Leitlinien für gute Hygienepraxis), ohne deren Inhalte wiederzugeben.

#### Scenario: Link auf das Leitlinien-Register
- **WHEN** eine Bäckerei im Assistenten „Weiterlesen“ öffnet
- **THEN** sieht sie einen Link auf das EU-Register, aber keinen Text aus einer Leitlinie

### Requirement: Demo-Organisation
Das System MUSS (SHALL) für die öffentliche Demo eine Organisation „Demo-Imbiss“ über die öffentliche API anlegen: Paket Imbiss, Geräte, Team mit PINs, Lieferanten, Allergene für mehrere Gerichte, ein freigegebenes Konzept und Einträge der letzten 14 Tage mit einer offenen und einer geschlossenen Abweichung, einem nachgetragenen und einem korrigierten Eintrag.

#### Scenario: Demo zeigt alles
- **WHEN** jemand die Demo öffnet
- **THEN** zeigen Heute, Protokoll, Abweichungen, Team, Allergene und Export Daten, und die Kettenprüfung meldet `ok: true`
