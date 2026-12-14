## ADDED Requirements

### Requirement: Vorabankündigung nachholen
Ist eine offene Lastschrift-Rechnung ohne Vorabankündigung mit dem heute aktiven Mandat ausgestellt (zum Beispiel weil das Mandat erst danach erfasst oder aktiviert wurde), MUSS (SHALL) das System dafür eine eigene Vorabankündigung an die zahlungspflichtige Person ermöglichen, für mehrere Rechnungen auf einmal: per E-Mail (Betrag, frühestes Einzugsdatum, Mandatsreferenz, Gläubiger-ID, Rechnung als PDF im Anhang) oder als PDF-Brief zum Drucken; wer Briefe bevorzugt oder keine zustellbare Adresse hat, MUSS auf einer Druckliste erscheinen. Das frühste Einzugsdatum MUSS das Fälligkeitsdatum sein, aber mindestens die konfigurierte Vorabankündigungsfrist nach dem Tag der Ankündigung; wartet die E-Mail in der Warteschlange, MUSS das Datum beim Versand so verschoben werden, dass die Frist ab dem Versandtag gilt. Mehrere Rechnungen derselben Person MÜSSEN als getrennte E-Mails rausgehen. Jede Ankündigung MUSS je Rechnung mit Mandatsreferenz, Betrag, Datum und Weg protokolliert werden. Die Rechnung MUSS erst dann einziehbar sein, wenn die Ankündigung für das aktive Mandat gedruckt oder die E-Mail versendet ist und der offene Betrag den angekündigten nicht übersteigt; ein Einzug vor dem angekündigten Datum MUSS abgelehnt werden.

#### Scenario: Mandat nach der Rechnung
- **WHEN** eine Rechnung ausgestellt wird, bevor das Mitglied ein Mandat hat, und danach ein Mandat erfasst wird
- **THEN** steht die Rechnung unter Lastschriften auf „Keine Vorabankündigung mit diesem Mandat“ und bietet „Vorabankündigung nachholen“ an

#### Scenario: Nach dem Versand einziehbar
- **WHEN** die Vorabankündigung per E-Mail versendet ist und die Frist 14 Tage beträgt
- **THEN** ist die Rechnung „Bereit“, und ein Einzug früher als 14 Tage nach der Ankündigung wird mit Hinweis auf das angekündigte Datum abgelehnt

#### Scenario: E-Mail noch nicht raus
- **WHEN** die E-Mail mit der Vorabankündigung noch in der Warteschlange steht oder nicht zugestellt werden konnte
- **THEN** bleibt die Rechnung „Keine Vorabankündigung mit diesem Mandat“

#### Scenario: Mandat wieder gewechselt
- **WHEN** nach der Vorabankündigung ein neues Mandat erfasst wird
- **THEN** ist die Rechnung wieder nicht einziehbar, bis eine Vorabankündigung mit dem neuen Mandat erfolgt ist

#### Scenario: E-Mail wartete in der Warteschlange
- **WHEN** die E-Mail erst Tage nach dem Anstoßen versendet wird
- **THEN** nennt sie als frühestes Einzugsdatum den Versandtag plus Frist, und erst ab diesem Datum ist ein Einzug möglich

#### Scenario: Zwei Rechnungen derselben Person
- **WHEN** für zwei Rechnungen derselben Person die Vorabankündigung per E-Mail nachgeholt wird
- **THEN** gehen zwei E-Mails in zwei Nachrichten raus
