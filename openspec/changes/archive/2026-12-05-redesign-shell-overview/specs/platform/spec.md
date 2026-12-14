## ADDED Requirements

### Requirement: Grouped navigation with waiting counts
The admin rail SHALL show Übersicht and Aufgaben, then the labelled groups "Verein" (Mitglieder, Anträge, Gruppen, Termine, Versammlungen, Kommunikation, Dokumente) and "Finanzen" (Beiträge, Rechnungen, Bank, Buchhaltung, Spenden), with Einstellungen in the rail foot. Entries with waiting work SHALL show the count as a plain number at their right edge. The counts SHALL come from one endpoint, `GET /api/v1/overview/counts`, which returns a count only for modules the user may read for the whole club (and, for finance, only once the second factor is set up when it is required).

#### Scenario: Counts follow permissions
- **WHEN** a user without finance access loads the counts
- **THEN** the invoice, bank and fee-run counts are null and the rail shows no number next to Rechnungen, Bank or Beiträge

#### Scenario: Count in the rail
- **WHEN** two bank movements are unmatched
- **THEN** the Bank entry shows "2" and its accessible name reads "Bank 2 offen"

### Requirement: Bottom tab bar on phones
Below 860px the admin app SHALL show a bottom tab bar with Übersicht, Mitglieder, Finanzen and Mehr instead of a drawer. Finanzen and Mehr SHALL open a sheet listing their entries with their counts; every route of the rail SHALL be reachable from the bar or its sheets.

#### Scenario: Reach the bank on a phone
- **WHEN** a treasurer on a 390px screen taps Finanzen
- **THEN** a sheet lists Beiträge, Rechnungen, Bank, Buchhaltung and Spenden, and tapping Bank opens the bank page

### Requirement: Overview as a list of waiting work
The overview SHALL lead with "Jetzt dran", one row per kind of waiting work the user may see (overdue invoices with their open total, unmatched bank movements, a fee-run preview with its warnings, new online applications, applicants, the user's open tasks), each with what waits, how much, and a link to the page or filtered view that resolves it. A missing bank account or creditor ID SHALL appear as a row with the reason it blocks money work. When nothing waits, the list SHALL say so.

#### Scenario: Overdue invoices row
- **WHEN** three receivable invoices are past their due date
- **THEN** the overview shows "3 Rechnungen sind überfällig" with their open total and links to the invoice list filtered to overdue

#### Scenario: Missing creditor ID
- **WHEN** a treasurer's club has no creditor ID
- **THEN** the overview shows a row saying direct debits need it, linking to the club settings

## MODIFIED Requirements

### Requirement: Sich selbst abhakende Checkliste für die Ersteinrichtung
Das System MUSS (SHALL) eine Ersteinrichtungs-Checkliste zeigen, die sich aus echten Daten selbst abhakt: Stammdaten und Briefkopf, SMTP-Test, Kontenplan, Bankkonten und Gläubiger-ID, Gruppen und Beitragspläne, Mitglieder importiert/erfasst, Antragsformular online, erste Beitragslauf-Vorschau, erster Kontoauszug importiert, Backup-Ziel gesetzt. Eine Vereinsart-Vorlage (Sport, Kultur, Soziales, Förderverein) MUSS nur Gruppen, Beitragsplan-Vorlagen und Konten vorauswählen, ohne Marketingfragen. Auf der Übersicht MUSS die Checkliste eine Zeile sein, „Einrichtung: noch X von Y Schritten“, die den nächsten offenen Schritt nennt und darauf verlinkt; die Zeile MUSS verschwinden, sobald alle Schritte erledigt sind.

#### Scenario: Punkt hakt sich selbst ab
- **WHEN** der erste Kontoauszug importiert wird
- **THEN** wird der Checklistenpunkt „erster Kontoauszug importiert“ ohne Zutun der Nutzer:in als erledigt angezeigt

#### Scenario: Einrichtungszeile verschwindet
- **WHEN** der letzte offene Einrichtungsschritt erledigt ist
- **THEN** zeigt die Übersicht die Zeile „Einrichtung“ nicht mehr
