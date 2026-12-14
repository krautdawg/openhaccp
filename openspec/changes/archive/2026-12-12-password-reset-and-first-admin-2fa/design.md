## Decisions

- Reset token like the invitation token: 32 random bytes in the URL fragment, SHA-256 in `app_user.reset_token_hash` (unique), expiry in `reset_expires_at`. A new request within five minutes of the last one sends nothing (checked in the same UPDATE, so concurrent requests cannot both send).
- `forgot` does its lookup and mailing after the response (not awaited), as the portal's code request does, so known and unknown addresses answer alike. Under managed hosting the account must belong to the club of the request's host name. The public demo sends nothing.
- `reset` creates no session: signing in afterwards goes through the normal password + TOTP flow, so a mailbox alone never bypasses the second factor. Lockout counters stay untouched for the same reason.
- No new permission: the hint reads `me.mfa.enrolled`; the server keeps enforcing step-up.
