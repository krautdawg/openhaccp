## Context

„Liste exportieren“ in Netxp schreibt eine CSV-Datei: Semikolon, jedes Feld in Anführungszeichen, Windows-1252, mehrzeilige Felder (vor allem „Info“), Datum TT.MM.JJJJ, Beträge mit Komma [P]. Die Spaltenreihenfolge ist nicht fest; zugeordnet wird nach Namen. Das alles kann der bestehende Leser (UTF-8, sonst Windows-1252; RFC-4180-Anführungszeichen).

Der Campai-Importer hat das Muster gesetzt: ein Preset ist ein Label (`source_system`) plus Zuordnung, Anbieter-Code nur für das, was die allgemeine Pipeline nicht kann.

## Goals / Non-Goals

Ziele: Mitglieder, Mandate und laufende Beitragszuordnungen einer Netxp-Mitgliederliste ohne Datenverlust und ohne doppelte Abrechnung übernehmen. Ein zweiter Lauf legt nichts doppelt an.

Nicht-Ziele: siehe proposal.md („Nicht in diesem Change“).

## Decisions — Teil 1 (Mitglieder)

- **Feste Spalten statt neuer Synonyme.** `NETXP_COLUMNS` ordnet Netxp-Spaltennamen (normalisiert) einem Ziel zu. `suggestMapping` nimmt diese Zuordnung zuerst und belegt die Ziele, dann läuft die allgemeine Erkennung über den Rest. Neue Synonyme in `TARGETS` hätten easyVerein- und Campai-Dateien verändern können; so bleibt die Tabelle unberührt.

  | Netxp-Spalte | Ziel |
  |---|---|
  | ID | Quell-ID |
  | Nr. | Mitgliedsnummer |
  | Eintrittsdatum | Eintritt |
  | Austrittsdatum | Austritt |
  | Abmeldung erhalten | Kündigung eingegangen am |
  | Spartennamen | Abteilungen |
  | LKZ | Land |
  | EMail Privat | E-Mail |
  | Telefon Privat | Telefon |
  | Info | Notiz |
  | Zahlart | Zahlungsart |
  | Zahler ID | Mandatsreferenz |
  | Zahler IBAN, Zahler BIC, Zahler Kontoinhaber | IBAN, BIC, Kontoinhaber:in |
  | Zahler SEPA erteilt am | Mandat unterschrieben am |

  Weil die Zahler-Spalten die Ziele IBAN, BIC und Kontoinhaber:in schon belegen, bleiben „IBAN“, „BIC“ und „Kontoinhaber“ des Mitglieds nicht übernommen [P: „Für den Einzug gelten die Zahler-Spalten“]. Vorname, Nachname, Geschlecht, Geburtsdatum, Straße, PLZ und Ort trifft die allgemeine Erkennung.

- **Netxp-Regeln als reine Funktion.** `netxpRules(raw, row, ctx)` in `src/shared/import.ts` liest feste Spalten („Status“, „Ausschluss“, „ID“, „Zahler ID“, „Zahler Name“, „Zahler Mitgliedsnummer“, „Zahler SEPA erlaubt“) und gibt die geänderte Zeile, Fehler und Hinweise zurück. Der Server ruft sie in `plan()` vor den allgemeinen Prüfungen auf, nur für `netxp`; Probelauf und Commit sehen dasselbe, der Plan-Hash stimmt. Die Funktion ist ohne Datenbank testbar.
  - Status „ausgetreten“/„verstorben“ ohne Austrittsdatum → Fehler. „verstorben“ → Austrittsgrund „verstorben“. „Ehrenmitglied“ → Gruppe „Ehrenmitglieder“ (Segment). „aktiv“ → nichts. Anderes → Hinweis.
  - „Ausschluss“: leer oder „nicht gewählt“ → nichts; „Ausgewählt“ → Austrittsgrund „Ausschluss“; ein Datum → „Ausschluss am TT.MM.JJJJ“; sonst „Ausschluss: <Text>“. Ein Ausschluss geht vor „verstorben“ nicht verloren: beide stehen dann im Grund.
  - Kündigungseingang („Abmeldung erhalten“) gesetzt, Austrittsdatum gesetzt und nicht 31.12. → Hinweis „Laut Satzung endet die Mitgliedschaft wohl am 31.12.JJJJ“ (Jahr des Austrittsdatums). Der Verein legt die Daten vor dem Import selbst fest [P]; der Hinweis fängt übersehene ab.
  - Mandat: „Zahler ID“ ohne „ID“ → Mandat verworfen (es könnte beim falschen Mitglied landen). „Zahler ID“ ≠ „ID“ → Mandatsfelder der Zeile verworfen, Hinweis „Zahlt über <Zahler Name> (Nr. <Zahler Mitgliedsnummer>). Leg einen Haushalt an.“ „Zahler SEPA erlaubt“ nicht „Ausgewählt“ oder die Spalte fehlt → Mandatsfelder verworfen, Hinweis. IBAN ohne Mandatsreferenz → verworfen; sonst vergäbe OpenVerein eine neue Referenz, die die Bank nicht kennt, und führte das Mandat als Folgelastschrift.
  - Kommt kein Mandat (keine IBAN oder kein Datum, oder verworfen) und lautet die Zahlart „Lastschrift“, bleibt die Zahlungsart offen (Hinweis). Sonst stünde das Mitglied im Einzug „ohne Mandat“.
  - Abteilung „Gesamt Mitglieder“ fällt weg.
- **Neu vergebene Nummern.** `plan()` zählt vorab, welche Nummern mehrfach vorkommen. Eine Zeile mit Austrittsdatum in der Vergangenheit, deren Nummer auch eine andere Zeile trägt, kommt ohne Netxp-Nummer (OpenVerein vergibt eine neue aus dem eigenen Zähler); „Netxp-Nr. <n>“ wird an die Notiz gehängt. Haben zwei nicht ausgetretene Zeilen dieselbe Nummer, bleibt es beim bestehenden Fehler „schon vergeben“. Ein zweiter Lauf findet alle über die Quell-ID.
- **Lastschrift nur mit Mandat (alle Voreinstellungen).** Die Zahlungsart „Lastschrift“ aus der Datei setzt der Import nur, wenn die Person danach ein gültiges Mandat hat; sonst Hinweis. Vorher setzte er sie auch, wenn das Mandat an einer Referenz-Kollision scheiterte (Review #202).
- **Plan-Hash enthält das Datum des Probelaufs**, weil „schon ausgetreten“ davon abhängt.
- **Bestehende Mandatsregeln gelten weiter**: übernommene Mandate laufen als Folgelastschrift (RCUR), ausgetretene bekommen keins, eine vorhandene Referenz wird nicht doppelt angelegt.

## Decisions — Teil 2 (Beiträge)

- **Beitragsarten aus den Kopfzeilen.** Eine Beitragsart X liegt vor, wenn es die Spalten „X“, „X_Austrittsdatum“ und „Betrag: X“ gibt. Sparten haben kein „Betrag:“ und fallen so heraus. Die Komma-Listen „Beitragsnamen“ werden nicht gebraucht (ein Name mit Komma würde sie brechen).
- **Eingabe:** Datei, Stichtag (`cutover`, Datum) und je Netxp-Beitragsart `{ feePlanId, isMain }` oder `null` (nicht übernehmen). Der Probelauf ohne Zuordnung liefert die Beitragsarten mit Anzahl laufender Zuordnungen am Stichtag und den Netxp-Beträgen, damit der Admin zuordnen kann.
- **Nur Kalender-Beiträge, Stichtag am Periodenbeginn.** Die Engine rechnet ab `first_period_start`. Eine einmalige Gebühr würde am Stichtag erneut berechnet, ein Beitrag ab Eintrittstag bekäme den Stichtag als neuen Anker, und ein Stichtag mitten in einer Periode ohne anteilige Berechnung kostete den vollen Beitrag. Deshalb weist der Probelauf solche Zuordnungen ab (Review #202).
- **Mitglied finden** über Quell-ID „ID“ mit Quellsystem „Netxp“, sonst über „Nr.“ als Mitgliedsnummer, aber nicht, wenn das gefundene Mitglied eine andere Netxp-ID trägt (neu vergebene Nummer). Nicht gefunden → Zeilenfehler „erst Mitglieder importieren“. Austrittsdatum (Datei oder OpenVerein) vor dem Stichtag → übersprungen.
- **Welche Zuordnungen:** Beginn = Zelle „X“, Ende = „X_Austrittsdatum“. Leerer Beginn → keine Zuordnung. Ende vor dem Stichtag → nicht übernommen (so fallen die „- anteilig“-Beiträge des Eintrittsjahres und „Ausgetretene Mitglieder“ von selbst heraus). `validFrom` = Beginn, `validTo` = Ende, `first_period_start` = Stichtag, wenn der Beginn am oder vor dem Stichtag liegt.
- **Keine Aufnahmegebühr für Übernahmen.** Der Import setzt `fee_assignment.taken_over`, wenn der Beginn am oder vor dem Stichtag liegt; `loadInputs` gibt das als `takenOver` an die Engine, die dann keine Aufnahmegebühr berechnet. Gespeichert statt aus den Daten abgeleitet, damit eine spätere Änderung von Beginn oder erster Periode die Gebühr nicht ein- oder ausschaltet (Review #202). Ohne Import ändert sich nichts.
- **Regeln prüfen** mit einer reinen Funktion `assignmentConflicts`, die Probelauf und Commit teilen: höchstens ein Hauptbeitrag je Mitglied zu jedem Datum, keine Überschneidung derselben Beitragsart, gegen bestehende und gegen andere neue Zuordnungen desselben Mitglieds, auch aus anderen Zeilen. Unlesbares Austrittsdatum und Ende vor Beginn sind Zeilenfehler. Eine gleiche bestehende Zuordnung (Beitragsart, Beginn, Ende, Haupt/Zusatz) wird übersprungen, so legt ein zweiter Lauf nichts doppelt an. Die DB-Constraints bleiben das Netz (Savepoint je Zeile).
- **Commit:** `lockFees` zuerst, dann der Import-Lock, Plan-Hash-Prüfung (409), Savepoint je Zeile, Audit `member.fee_assigned` je Zuordnung und `import.fees` je Lauf in derselben Transaktion.
- **Rücknahme** eines Beitragslaufs: `lockFees`, dann Import-Lock (wurde der Lauf erst zwischen der Vorabprüfung und dem Lock sichtbar: 409, erneut versuchen), `fees:write` für den ganzen Verein. Hat eine Zuordnung des Laufs schon eine Veranlagung oder eine Pause/Ermäßigung, wird verweigert und das Mitglied genannt. Die Rücknahme eines Mitgliederlaufs bleibt durch den bestehenden Blocker „Beitragszuordnungen“ gesperrt, solange der Beitragslauf steht.

## Risks / Trade-offs

- Die Beispieldatei ist von Claude geschrieben und UTF-8 statt Windows-1252. Weichen die echten Spaltennamen ab, greifen die festen Zuordnungen nicht; dann bleibt die Handzuordnung, und die Netxp-Regeln, die feste Spalten lesen, schweigen. tasks.md 0.2 verlangt die echte Kopfzeile.
- „Referenz = ID“ stützt sich auf ein Beispiel [P]. Stimmt sie nicht, ist jedes Mandat falsch. Der Abgleich mit einer bisherigen Sammellastschrift steht in der Checkliste und ist Sache des Vereins vor dem ersten Einzug.
- Familienmitglieder bekommen kein Mandat und keinen Haushalt. Bei zwei Familien ist das von Hand schneller als Code.
- Die Netxp-Beträge werden nur angezeigt, nicht gegen die OpenVerein-Berechnung geprüft. Abweichungen sieht der Verein in der Vorschau des ersten Beitragslaufs.
