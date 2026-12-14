# Handbuch für Vorstand und Verwaltung

Dieses Handbuch ist für alle, die im Verein Mitglieder, Termine und Post betreuen. Um Geld geht es im Handbuch für die Kasse (`handbuch-kasse.md`). Die Begriffe in „Anführungszeichen“ sind die Beschriftungen in der App.

Mit Strg+K (auf dem Mac ⌘K) öffnest Du überall die Suche. Sie findet Mitglieder, auch wenn Du Dich vertippst, und springt zu jeder Seite.

Brauchst Du mehr Platz, etwa für breite Tabellen, klappst Du die Leiste links mit dem Symbol neben dem Vereinsnamen ein. Dann zeigt sie nur noch Symbole, und der Name jedes Eintrags erscheint, wenn Du mit der Maus darüber fährst. Dieses Gerät merkt sich Deine Wahl.

## 1. Der Anfang

1. **Einstellungen → Verein**: Name, Anschrift, E-Mail. Diese Angaben stehen auf Briefen, Bescheinigungen und im Mitgliederportal.
2. **Gruppen** (Gruppen → „Gruppe anlegen“): Abteilungen, Mannschaften, Vorstand. Jede Gruppe hat eine Linienfarbe. „Nur für die Verwaltung“ blendet eine Gruppe im Portal und in Briefen an Mitglieder aus.
3. **Zugänge** (Einstellungen → Zugänge): Richte vorher Deinen zweiten Faktor ein (Einstellungen → Sicherheit), sonst bleibt „Zugang anlegen“ gesperrt. Die eingeladene Person bekommt ihren Link per E-Mail; klappt der Versand nicht, zeigt OpenVerein den Link einmal zum Weitergeben. Eine Person, ein Zugang. Die Rolle bestimmt, was jemand sieht und darf. Abteilungsleitungen und Trainer:innen lassen sich auf ihre Gruppen begrenzen. Felder wie IBAN, Notiz oder Geburtsdatum lassen sich je Rolle sperren (Einstellungen → Rollen). Eigene Rollen entstehen dort als Kopie einer eingebauten; sie lassen sich umbenennen und wieder löschen, solange sie keinem Zugang und keinem API-Schlüssel zugewiesen sind. Die eingebauten Rollen bleiben unverändert.
4. **Mitglieder übernehmen** (Einstellungen → Import): CSV-Datei, zum Beispiel der Export aus easyVerein. Erst kommt ein Probelauf, der nichts schreibt und jede Zeile erklärt. Danach importierst Du genau das, was der Probelauf gezeigt hat.

Die Übersicht zeigt Kennzahlen, Änderungswünsche aus dem Portal, Deine Aufgaben und die ersten Schritte. Mit „Übersicht anpassen“ ordnest Du die Abschnitte oder blendest sie aus.

## 2. Mitglieder

- **Anlegen**: Mitglieder → „Mitglied anlegen“. Die Mitgliedsnummer vergibt OpenVerein nach dem Muster aus den Einstellungen.
- **Finden**: Suche nach Name, Nummer, Ort oder E-Mail. Mit Filtern grenzt Du nach Gruppe und Status ein. Gespeicherte Ansichten merken sich Filter und Spalten.
- **Mehrere auf einmal**: Mitglieder in der Liste anhaken, dann zum Beispiel zu einer Gruppe hinzufügen. OpenVerein zeigt vorher, wen es betrifft.
- **Haushalte** (Mitglieder → Haushalte): Familien mit einer zahlenden Person. Diese Person verwaltet im Portal auch die Kinder.
- **Dubletten** (Mitglieder → Dubletten): ähnliche Namen und Geburtstage. Wer keine Dublette ist, bleibt markiert.
- **Hinweise** im Mitglied zeigen Lücken, zum Beispiel keine Kontaktdaten, Lastschrift ohne Mandat oder keine Zahlungsart.
- **Kontaktverlauf** im Mitglied: Anrufe, Treffen, Briefe mit Notiz. Private Einträge sieht nur, wer sie geschrieben hat.
- **Kündigung**: im Mitglied „Kündigung erfassen“. OpenVerein schlägt das Austrittsdatum nach der Satzung vor; die Regel stellst Du unter Einstellungen → Verein ein.
- **Bescheinigung**: „Mitgliedsbescheinigung (PDF)“ im Mitglied.
- **Listen**: Mitglieder → „Exportieren“ als CSV, PDF zum Ausdrucken oder vCard. Gesperrte Felder fehlen dabei.
- **Spalten**: Unter „Spalten“ wählst Du, was die Liste zeigt, auch E-Mail, Telefon, Geburtsdatum, Adresse, IBAN und eigene Felder, und schiebst sie mit den Pfeilen in die gewünschte Reihenfolge. „Tabelle (CSV), diese Spalten“ exportiert genau diese Auswahl. Die IBAN siehst Du nur mit SEPA-Recht und eingerichtetem zweiten Faktor.

## 3. Aufnahme

- **Online-Antrag** (Einstellungen → Aufnahme): ein Formular mit Gruppen, Beitragsarten und auf Wunsch einem SEPA-Mandat, als Link oder zum Einbetten in die Vereinswebsite. Spam landet nicht im Posteingang.
- **Anträge** prüfst Du auf der Seite Aufnahmeanträge; neue Anträge verlinkt die Übersicht. „Annehmen“ legt Mitglied, Gruppe, Beitrag und Mandat in einem Schritt an. Abgelehnte Anträge löscht OpenVerein nach sechs Monaten.
- **Unterschrift im Formular** (Einstellungen → Aufnahme): „freiwillig“ oder „Pflicht bei Lastschrift“ zeigt unter dem Mandatstext ein Unterschriftenfeld. Man unterschreibt mit Finger, Stift oder Maus, am Handy wie am PC. OpenVerein speichert die Unterschrift mit Zeitpunkt und IP-Adresse. Beim Annehmen legt es das unterschriebene Mandat als PDF beim Mitglied unter Dateien ab, mit Mandatstext, Mandatsreferenz, Gläubiger-ID, Datum, Unterschrift, Zeitpunkt und IP-Adresse. Das Mandat ist dann sofort aktiv. Das PDF zeigt den Vereinsnamen, die Gläubiger-ID und den Mandatstext, die die Person beim Unterschreiben gesehen hat, auch wenn Du sie vor dem Annehmen in den Einstellungen änderst. Änderst Du sie, während jemand das Formular ausfüllt, bittet das Formular beim Absenden darum, die Seite neu zu laden und noch einmal zu unterschreiben. Eine leere, weiße oder kaum sichtbare Unterschrift (etwa nur ein Punkt) nimmt das Formular nicht an. Das PDF lässt sich nicht ersetzen, umbenennen oder löschen. Weil es die volle IBAN enthält, sehen es nur Zugänge, die auch IBANs sehen dürfen. Bei „aus“, oder wenn bei „freiwillig“ niemand unterschreibt, bleibt alles wie bisher: Das Mandat wartet auf die Unterschrift auf Papier.
- **Frag vorher Deine Bank.** Eine auf dem Bildschirm gezeichnete Unterschrift ist nur eine einfache elektronische Signatur. Das SEPA-Regelwerk (EPC) erlaubt elektronische Mandate, überlässt das Verfahren aber der Inkassovereinbarung mit Deiner Bank. Wichtig wird das im Streitfall: Bis 13 Monate nach einer Lastschrift kann das Mitglied sie als nicht autorisiert zurückfordern, und die Bank verlangt dann eine Kopie des Mandats. Kannst Du kein überzeugendes Mandat vorlegen, geht das Geld zurück. Bewahre das Mandat deshalb auf, solange es gilt, und danach mindestens 13 Monate nach der letzten Lastschrift. Akzeptiert Deine Bank nur Papier, lass die Einstellung aus.

## 4. Termine

- **Kalender** (Termine → „Kalender“): zum Beispiel Training für alle oder Vorstand nur für den Vorstand. Je Kalender gibt es einen Abo-Link für Google, Apple oder Outlook, und auf Wunsch einen öffentlichen Kalender für die Vereinswebsite.
- **Termine** mit Wiederholung, Höchstzahl, Warteliste und Teilnahmegebühr. Für Kinder bis zu einem Alter ist auch eine ermäßigte Gebühr möglich. Mit Gebühr bekommt jede Zusage automatisch eine Rechnung.
- **Termin ohne Rückmeldung**: Beim Anlegen kannst Du „Rückmeldungen einsammeln“ abwählen. Dann steht der Termin einfach fest — kein Zu- und Absagen, keine Teilnehmerliste. Passt für Sommerfest, Hallendienst oder Mitgliederversammlung.
- **Später ändern**: „Bearbeiten …“ im Termin öffnet Titel, Kalender, Datum, Ort, Wiederholung und Beschreibung. Dort schaltest Du Rückmeldungen auch nachträglich ein oder aus; vorhandene Antworten bleiben erhalten und erscheinen wieder, sobald Du sie erneut einschaltest. Bei einer Serie wählst Du, ob die Änderung nur diesen Termin, diesen und alle folgenden oder die ganze Serie betrifft.
- **ICS importieren**: Termine aus einer Kalenderdatei übernehmen, zum Beispiel den Hallenplan. Ein zweiter Import derselben Datei legt nichts doppelt an.
- **Anwesenheit** trägst Du ab Beginn eines Termins ein. „Anwesenheit {Jahr}“ im Kalender lädt die Liste für Zuschussanträge herunter.
- **Ohne Netz in der Halle**: Öffne den Termin, solange Du noch Verbindung hast. Was Du danach ohne Verbindung einträgst, wartet auf dem Gerät und wird gesendet, sobald wieder Netz da ist. Lass den Browser bis dahin offen.

## 5. Kommunikation

- **E-Mails** an eine Auswahl von Mitgliedern, mit Platzhaltern wie {{vorname}}. Vor dem Senden siehst Du, wie viele die Mail bekommen. Rundschreiben haben einen Abmeldelink, Vereinsmitteilungen nicht.
- Das **Zustellprotokoll** zeigt je Person zugestellt, fehlgeschlagen oder unzustellbar. Unzustellbare Adressen werden gesperrt, bis sie jemand freigibt.
- **Umfragen** (Kommunikation → Umfragen): Mitglieder antworten im Portal.
- **Glückwünsche** (Einstellungen → Verein → Mitgliedschaft): Geburtstagsgrüße und Grüße zu Vereinsjubiläen per E-Mail. Die Texte änderst Du unter Einstellungen → E-Mail → Texte.

## 6. Versammlungen und Aufgaben

- **Versammlungen**: Mitgliederversammlung oder Vorstandssitzung mit Tagesordnung, Einladung mit der Frist aus der Satzung, Anwesenheit, Abstimmungen je Punkt und Protokoll als PDF.
- **Ehrungen** (Mitglieder → Ehrungen): Vereinsjubiläen und runde Geburtstage eines Jahres. Verliehene Ehrungen trägst Du dort ein.
- **Aufgaben**: wer macht was bis wann. Die zuständige Person bekommt eine E-Mail und sieht die Aufgabe auf ihrer Übersicht.

## 7. Dokumente und Inventar

- **Dokumente**: Ordner für Satzung, Protokolle und Formulare. Ein Ordner lässt sich auf Gruppen beschränken oder im Portal für alle Mitglieder freigeben. Jede Datei behält ihre älteren Fassungen.
- **Inventar** (Dokumente → Inventar): Material und Schlüssel, ausgeliehen an Mitglieder, mit Rückgabedatum.

## 8. Das Mitgliederportal

Mitglieder melden sich unter `/portal` mit einem Code an, den sie per E-Mail bekommen. Kommt die Mail nicht an, gibt ein Admin im Mitglied einen „Portal-Code“ aus.

Im Portal sehen Mitglieder ihre Daten und Gruppen, Rechnungen mit GiroCode, ihre Zuwendungsbestätigungen und die freigegebenen Dokumente. Unter „Termine“ sehen sie außerdem die für sie sichtbaren Termine der nächsten Monate, sagen bei kostenlosen Terminen zu oder ab und abonnieren ihren persönlichen Kalender in Google, Apple oder Outlook. Den Abo-Link erzeugen sie selbst; ein neuer Link macht den alten ungültig, und mit einer neuen E-Mail-Adresse erlischt er. Sie können Auslagen einreichen, an Umfragen teilnehmen und kündigen. Was sie im Portal dürfen, stellst Du unter Einstellungen → Verein → Mitgliederportal ein; jede Gruppe kann einzelne Punkte erlauben oder verbieten. Änderungen an Name, Adresse oder Bankverbindung prüft der Verein, bevor sie gelten. Sie stehen auf der Übersicht.

## 9. Datenschutz

- **Einwilligungen**, Auskunft nach Art. 15 DSGVO als Datei und Anonymisierung findest Du im Mitglied unter Datenschutz.
- **Aufbewahrung** (Einstellungen → Datenschutz): wer ausgetreten ist und wessen Fristen abgelaufen sind.
- **Gesamtexport** (Einstellungen → Gesamtexport, nur Admins): alle Daten des Vereins mit allen Dateien, zum Beispiel für einen Umzug.
- **Protokoll** (Einstellungen → Protokoll): jede Änderung mit Person und Zeitpunkt.

## 10. Sicherheit

- **Zweiter Faktor** (Einstellungen → Sicherheit): Pflicht für alle mit Finanzrechten. Zwei Arten stehen zur Wahl und gelten gleich viel — eine **Authenticator-App** (sechsstelliger Code) oder ein **Passkey** (Fingerabdruck, Gesicht oder Geräte-PIN). Du kannst auch beides einrichten.
- **Passkey**: Neben dem zweiten Faktor dient er zum Anmelden ganz ohne Passwort und zum Bestätigen kritischer Aktionen. Ein Passkey gehört zu einem Gerät; für Laptop und Handy legst Du je einen an.
- **Wiederherstellungscodes**: Beim Einrichten des ersten zweiten Faktors bekommst Du zehn Stück, jeder gilt einmal. Bewahre sie außerhalb des Geräts auf — sie sind Dein Weg zurück, wenn das Handy weg ist. Sie funktionieren auch, wenn Dein einziger zweiter Faktor ein Passkey war.
- **Gerät verloren und keine Codes mehr?** Ein Admin setzt den zweiten Faktor im Zugang zurück (Einstellungen → Zugänge). Das entfernt die Authenticator-App **und** alle Passkeys dieses Zugangs; die Person richtet danach neu ein.
- **Anmeldung über das Vereins-Konto**: Hat der Verein Konten bei Google Workspace, Microsoft oder Nextcloud, kann ein Admin sie unter Einstellungen → Sicherheit einrichten. Anmelden können sich so nur Zugänge, die es schon gibt. Hat der Betrieb `OIDC_TRUST_MFA` eingeschaltet und Dein Anbieter MFA erzwungen, fragt OpenVerein danach keinen Code mehr ab; kritische Aktionen bestätigst Du mit einer frischen Anmeldung beim Vereins-Konto.
- **Passwort ändern** (Einstellungen → Sicherheit): mit dem bisherigen Passwort; andere Anmeldungen enden dabei.
- **Passwort vergessen?** auf der Anmeldeseite schickt einen Link per E-Mail, der 60 Minuten und nur einmal gilt. Danach meldest Du Dich mit dem neuen Passwort und, falls eingerichtet, mit dem Code aus der App an.
- **Offene Anmeldungen** siehst und beendest Du unter Einstellungen → Sicherheit.
