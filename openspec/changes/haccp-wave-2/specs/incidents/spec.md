## ADDED Requirements

### Requirement: Vorfall melden
Das System MUSS (SHALL) jeder Organisation die Vorlage „Vorfall melden“ (Kategorie Vorfall, bei Bedarf) mitliefern, mit Art (Fremdkörper, Schädlinge gesehen, Gerät ausgefallen, Ware verdorben oder verdächtig, Beschwerde eines Gastes, Sonstiges), Beschreibung als Pflichtfeld, Foto und Vorschlägen für Sofortmaßnahmen, und auf Heute und in der Erfassung eine Schaltfläche „Vorfall melden“ zeigen, auch an der Station und offline. Jede Meldung MUSS als Eintrag mit Abweichung gespeichert werden und eine Sofortmaßnahme verlangen; Nachkontrolle, Abschluss, Sofortmeldung und Eskalation folgen den Regeln für Abweichungen. Bestehende Organisationen MÜSSEN die Vorlage beim ersten Serverstart nach dem Update erhalten.

#### Scenario: Glassplitter in der Salatbar
- **WHEN** eine Mitarbeiterin „Vorfall melden“ tippt, „Fremdkörper“, „Glassplitter in der Salatbar“, ein Foto und „Salatbar geleert und entsorgt“ erfasst
- **THEN** gibt es einen Eintrag im Protokoll und eine offene Abweichung der Art Vorfall mit Foto und Maßnahme

#### Scenario: Ohne Beschreibung
- **WHEN** jemand einen Vorfall ohne Beschreibung speichert
- **THEN** wird nichts gespeichert, und die Erfassung verlangt die Beschreibung

### Requirement: Vorfälle in Abweichungen
Das System MUSS (SHALL) unter Abweichungen nach Art filtern lassen (Kontrolle, Vorfall, alle), Vorfälle mit eigenem Kennzeichen zeigen und im Kontroll-PDF in einem eigenen Abschnitt mit Art, Beschreibung, Maßnahme, Nachkontrolle und Abschluss auflisten.

#### Scenario: Nur Vorfälle
- **WHEN** die Küchenleitung unter Abweichungen „Vorfälle“ wählt
- **THEN** zeigt die Liste nur Abweichungen aus Vorfallmeldungen, die offenen zuerst
