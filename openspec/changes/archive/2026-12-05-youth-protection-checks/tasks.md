## 1. Data and permissions
- [x] 1.1 Migration 0106: police_check, club_group.requires_police_check, organization.police_check_valid_years, admin role proofs:write, seed function
- [x] 1.2 Module `proofs` in policy and labels

## 2. API
- [x] 2.1 Status computation shared by list, member, counts
- [x] 2.2 Routes: list, settings, member records (get, post, delete); requiresPoliceCheck on groups
- [x] 2.3 Overview counts `policeChecks`; member detail warning
- [x] 2.4 Retention job, anonymisation, Art. 15 export

## 3. UI
- [x] 3.1 Page Führungszeugnisse with status filter and validity setting; nav entry and rail count
- [x] 3.2 Member sheet section with records and form; group sheet switch
- [x] 3.3 Overview waiting row

## 4. Tests
- [x] 4.1 Vitest: status, permissions, scope, org isolation, retention, counts, export
- [x] 4.2 E2E: require for group, see missing, record inspection, list filter
