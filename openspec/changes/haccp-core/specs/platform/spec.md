## MODIFIED Requirements

### Requirement: Gruppierte Navigation mit Zahlen offener Arbeit
Das System MUSS (SHALL) in der Leiste Heute, Protokoll und Abweichungen zeigen, dann die Gruppe „Betrieb“ (Plan, Team, Allergene, Lieferanten, HACCP-Konzept, Export, Dokumente) und Einstellungen am Fuß; Kommunikation, Aufgaben und Personen erscheinen nicht in der Navigation, ihr Code bleibt. Einträge mit offener Arbeit MÜSSEN die Zahl am rechten Rand zeigen. Die Zahlen MÜSSEN aus einem Endpunkt kommen, `GET /api/v1/overview/counts`, der für Module ohne Leserecht `null` liefert.

#### Scenario: Zahlen folgen den Rechten
- **WHEN** ein Zugang ohne Recht auf Team die Zahlen lädt
- **THEN** sind die Team-Zahlen `null`, und der Eintrag Team fehlt in der Leiste

#### Scenario: Leiste der Küchenleitung
- **WHEN** die Küchenleitung sich auf einem Laptop anmeldet
- **THEN** zeigt die Leiste Heute, Protokoll, Abweichungen, Plan, Team, Allergene, Lieferanten, HACCP-Konzept, Export, Dokumente und Einstellungen, aber nicht Kommunikation, Aufgaben oder Personen

### Requirement: Untere Leiste auf Telefonen
Das System MUSS (SHALL) unter 861 px statt der Seitenleiste eine untere Leiste mit Heute, Protokoll, Abweichungen und Mehr zeigen; Mehr öffnet ein Panel mit allen übrigen Einträgen, sodass jede Route der Leiste erreichbar bleibt.

#### Scenario: Team auf dem Telefon
- **WHEN** eine Person auf einem 390 px breiten Bildschirm „Mehr“ tippt
- **THEN** listet ein Panel unter anderem Plan, Team, Allergene, Export und Einstellungen

### Requirement: Übersicht als Liste offener Arbeit
Das System MUSS (SHALL) die Startseite Heute für Benutzer:innen mit Schreibrecht auf `plan`, `deviations` oder `staff` mit „Jetzt dran“ beginnen: je Art offener Arbeit eine Zeile mit dem, was wartet, warum, und einem Link dorthin, wo es erledigt wird (offene Abweichungen, fällige Nachweise, versäumte Kontrollen, verbleibende Einrichtungsschritte); darunter folgen die Fälligkeiten. Wartet nichts, MUSS die Liste das sagen.

#### Scenario: Einrichtung offen
- **WHEN** die erste Inhaber:in direkt nach der Ersteinrichtung Heute öffnet
- **THEN** zeigt „Jetzt dran“ die Einrichtung mit „Betriebsart wählen“ als nächstem Schritt
