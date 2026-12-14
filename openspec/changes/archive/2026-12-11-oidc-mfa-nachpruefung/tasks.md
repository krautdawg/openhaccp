## 1. Umsetzung

- [x] 1.1 MFA nur bei konfiguriertem `amr`- oder `acr`-Wert, Standard `OIDC_MFA_AMR=mfa`
- [x] 1.2 Beim Start ohne `OIDC_TRUST_MFA` alle Sitzungen mit `mfa_oidc` löschen
- [x] 1.3 `deploy/compose.yml` reicht die drei Einstellungen weiter
- [x] 1.4 Migration: bestehende Sitzungen mit `mfa_oidc` einmalig beenden
- [x] 1.5 Tests und Doku (Hinweis für selbst gesetztes `OIDC_MFA_AMR`)
