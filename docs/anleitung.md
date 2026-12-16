# Anleitung für den Betrieb

Für Inhaber:innen und Küchenleitung, ohne Technikwissen. Alles hier kannst Du vorher in der [Demo](https://haccp.saas-killer.de/app/anmelden) ausprobieren (dort bitte keine echten Daten eintragen). Wie man OpenHACCP auf einem Server installiert, steht in [operations.md](operations.md).

## 1. Einrichten

Nach der ersten Anmeldung führt Dich die **Einrichtung** durch fünf Schritte:

1. **Betrieb:** Wähl Deine Betriebsart. Du siehst vorher, welche Kontrollen in den Plan kommen.
2. **Geräte:** Nimm den Haken weg bei allem, was Du nicht hast, und gib jedem Gerät den Namen, unter dem es in der Küche bekannt ist.
3. **Ruhetage:** An diesen Tagen steht nichts auf „Heute“, und nichts gilt als versäumt.
4. **Team:** Leg alle an, die messen und abhaken.
5. **Fertig.**

Danach noch zwei Dinge:

- Prüf unter **Plan → Grenzwerte** jeden Wert. Es sind Voreinstellungen mit Quellenangabe, keine Rechtsberatung. Verantwortlich bleibt Dein Betrieb.
- Unter **HACCP-Konzept** liegt ein Entwurf. Lies ihn, pass ihn an und gib ihn frei.

## 2. Tablet in der Küche aufstellen

1. Leg unter **Einstellungen → Zugänge** einen Zugang mit der Rolle „Station“ an und melde das Tablet damit an.
2. Stell unter **Einstellungen → Stationen** Standort und Sprachen ein.
3. Gib jeder Person unter **Team** eine PIN. Ohne PIN kann sie an der Station nichts eintragen.

Wer lieber das eigene Handy nimmt, bekommt einen persönlichen Zugang. Über „Zum Startbildschirm“ im Browser liegt OpenHACCP dort wie eine App.

## 3. Jeden Tag

- **Heute** zeigt, was fällig ist. Kontrolle antippen, Wert eintragen, speichern.
- Liegt ein Wert außerhalb der Grenze, fragt die App nach der Sofortmaßnahme. Ohne sie lässt sich der Eintrag nicht speichern.
- Glassplitter, Mäusekot, ein ausgefallenes Gerät: **Vorfall melden**, auch mit Foto.
- Vertippt? **Korrigieren**. Der alte Wert bleibt sichtbar, gelöscht wird nichts.
- Ohne Netz erfasst Ihr weiter. Die Einträge gehen raus, sobald das Netz wieder da ist.

## 4. Einmal in der Woche

- **Protokoll → Lücken:** Was wurde versäumt?
- **Abweichungen:** Was ist noch offen? Nachkontrolle eintragen und abschließen.
- **Team:** Bei wem ist die Belehrung nach IfSG oder die Hygieneschulung fällig?

Urlaub und Schließtage trägst Du unter **Plan → Ruhetage** ein, bevor sie beginnen. Vergangene Tage lassen sich nicht nachträglich schließen.

## 5. Die Lebensmittelkontrolle ist da

1. Öffne **Export** und wähl den Zeitraum, zum Beispiel 3 Monate.
2. **Kontroll-PDF erstellen** und zeigen oder ausdrucken.
3. Will die Prüfer:in selbst nachsehen, erzeugst Du einen **Prüf-Link**. Er braucht kein Konto, läuft ab und zeigt nur den gewählten Ausschnitt.

## 6. Für den Notfall

Druck unter **Export → Papierformular für den Ausfall** ein Blatt aus, bevor der Strom weg ist, und leg es in die Küche. Danach überträgst Du die Werte in die App.

## Etwas fehlt oder ist unklar?

Schreib uns ein [Issue](https://github.com/krautdawg/openhaccp/issues/new/choose).
