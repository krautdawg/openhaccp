## 1. Umsetzung

- [x] 1.1 Einstellung `OIDC_TRUST_MFA`, `OIDC_MFA_AMR`, `OIDC_MFA_ACR`
- [x] 1.2 Migration `session.mfa_oidc`; Sitzung zählt als abgesichert, solange die Einstellung an ist
- [x] 1.3 OIDC-Rückkehr: TOTP-Schritt entfällt bei Nachweis; Step-up-Fluss mit `prompt=login`/`max_age=0`
- [x] 1.4 Step-up-Dialog: Anmeldung beim Vereins-Konto anbieten
- [x] 1.5 Tests und Doku
