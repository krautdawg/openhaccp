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

## 7. Etiketten für verpackte Ware

Unter **Etiketten** machst Du aus einem Rezept den Entwurf für ein Etikett. Er entsteht nur aus dem, was Du einträgst. Verantwortlich für das Etikett ist das Unternehmen, unter dessen Namen das Lebensmittel verkauft wird.

1. **Zutaten:** Leg jede Zutat einmal an. Die Nährwerte suchst Du im BLS oder tippst sie vom Datenblatt ab. Fehlt ein Wert, bleibt er als „Wert fehlt“ stehen und wird nicht zu 0. Der BLS enthält keine Allergene: Beantworte alle 14 Gruppen von der Packung oder dem Datenblatt. Jede Gruppe braucht eine eigene Antwort. Danach tippst Du im Etikettentext das Wort an, das hervorgehoben werden soll. Nennt ein Wort ein Allergen und meint hier keines, etwa „Kokosmilch“ oder „Muskatnuss“, setzt Du dafür den Haken. Auch bei Zutaten, die meist aus einem Allergen stammen, etwa „Sahne“ oder „Tofu“, fragt OpenHACCP nach, wenn Du „nein“ geantwortet hast. Diese Wortliste ist eine Hilfe und nicht vollständig. Vor der Freigabe siehst Du diese Ausnahme noch einmal.
2. **Rezepte:** Füg das Rezept als Text ein oder trag es Zeile für Zeile ein. Gerechnet wird in Gramm, Kilogramm rechnet die App um. Löffel, Stück und Milliliter bleiben offen, bis Du sie gewogen hast. Wieg am Ende die ganze fertige Menge, ein Backverlust fließt darüber ein. Tipp auf eine Zahl im Ergebnis, dann siehst Du den Rechenweg. Bei Konfitüre, Gelee und Marmelade markierst Du die Früchte mit „Zählt als Frucht“.
3. **Etikett:** Wähl Rezept und Warengruppe. „Das fehlt noch“ führt Dich mit einem Tipp zum richtigen Feld. Jeden Hinweis bestätigst Du einzeln, dann gibst Du das Etikett frei. Hat inzwischen jemand Rezept oder Zutaten geändert, zeigt die App das neue Etikett und fragt alle Hinweise noch einmal ab. Eine Freigabe ändert sich nie mehr; für eine Änderung gibst Du neu frei.
4. **Drucken:** Datum, Los und Anzahl eintragen und die PDF-Datei öffnen. Druck in Originalgröße, ohne „An Seite anpassen“, sonst wird die Schrift zu klein. Miss beim ersten Bogen nach. Frühere Drucke kannst Du weiter ansehen. Gilt die Freigabe nicht mehr oder ist das Datum vorbei, steht der Grund quer auf jedem Etikett.
5. **Neue Lieferung, anderes Rezept beim Lieferanten:** Vergleich die Packung und leg eine **Neue Fassung** der Zutat an. Betroffene Etiketten stehen dann auf „Veraltet“ und lassen sich nicht drucken, bis Du die Fassung ins Rezept übernimmst und neu freigibst. Schon gedruckte Etiketten musst Du selbst aussortieren.

Was in dieser Fassung nicht geht:

- Packungen mit wechselndem Gewicht; die Füllmenge ist je Etikett fest.
- Zutaten „in veränderlichen Gewichtsanteilen“.
- Eine zweite Sprache auf dem Etikett; der gedruckte Text ist deutsch.
- Nährwerte je Portion und das Abtropfgewicht.
- Von selbst merken, dass ein Hersteller eine zusammengesetzte Zutat ändert. Das siehst nur Du auf der Packung.

## Etwas fehlt oder ist unklar?

Schreib uns ein [Issue](https://github.com/krautdawg/openhaccp/issues/new/choose).
