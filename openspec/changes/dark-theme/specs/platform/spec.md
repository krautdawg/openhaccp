## ADDED Requirements

### Requirement: Helle und dunkle Darstellung
Das System MUSS (SHALL) App, Anmeldeseiten und Landingpage hell und dunkel darstellen. Ohne Auswahl MUSS die Einstellung des Geräts gelten. In den Einstellungen MUSS jede Person für das jeweilige Gerät System, Hell oder Dunkel wählen können; die Auswahl MUSS vor dem ersten Bildaufbau gelten. Text MUSS in beiden Darstellungen mindestens 4,5:1 Kontrast haben, Bedienelementgrenzen mindestens 3:1. Ausdrucke, PDFs und gespeicherte Unterschriften MÜSSEN dunkel auf hell bleiben.

#### Scenario: Gerät ist dunkel eingestellt
- **WHEN** jemand ohne eigene Auswahl die App auf einem dunkel eingestellten Gerät öffnet
- **THEN** erscheint sie dunkel und die Browserleiste hat die dunkle Schienenfarbe

#### Scenario: Auswahl auf dem Gerät
- **WHEN** jemand in den Einstellungen „Hell“ wählt und die Seite neu lädt
- **THEN** bleibt die App auf diesem Gerät hell, auch wenn das Gerät dunkel eingestellt ist

#### Scenario: Unterschrift in dunkler Darstellung
- **WHEN** jemand in dunkler Darstellung unterschreibt
- **THEN** ist die gespeicherte Unterschrift dunkel und im PDF lesbar
