-- A session whose second factor the club's identity provider proved (OIDC amr/acr, #140), instead of a TOTP code.
alter table session add column mfa_oidc boolean not null default false;
