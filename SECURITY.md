# Security

No software is completely secure. This records what is in place and what is not. No external audit or
penetration test has been done.

## Threat model

| Threat                              | Mitigation                                                                                        | Tested |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- | :----: |
| Reading another tenant's data by ID | Workspace-scoped queries, 404 for unknown, composite foreign keys                                 |   ✓    |
| Role escalation                     | Central policy, admins cannot act on admins or owner                                              |   ✓    |
| Access after removal                | Access checked per request; sockets and document sessions cut                                     |   ✓    |
| Account enumeration                 | Identical responses and timing-equalised password check                                           |   ✓    |
| Password guessing                   | Argon2id, per-account and per-address limits                                                      |   ✓    |
| Session theft or CSRF               | HttpOnly SameSite=Lax cookie (Secure in production), CSRF token, origin check, revocable sessions |   ✓    |
| Malicious upload                    | Extension allowlist, magic-byte check, 10 MB cap, workspace quota, authorised downloads           |   ✓    |
| Forged webhook                      | HMAC signature and delivery-ID replay check                                                       |   ✓    |
| Leaked share link                   | Off by default, high-entropy token, chosen fields only, revocable                                 |   ✓    |
| Automation loops                    | Depth limit 3, 100 runs per rule per hour, unique event key                                       |   ✓    |
| Script injection                    | React escaping, no raw HTML rendering, Helmet on the API, CSP on the web app                      | partly |

## Known weaknesses

- The web CSP allows inline scripts, which Next.js needs without nonces. It is a weaker defence against injection.
- Uploaded files are not scanned for malware.
- No multi-factor authentication or passkeys.
- GitHub and Google sign-in (both optional) use `state` and PKCE in a ten-minute HttpOnly cookie and accept only a verified
  email. Signing in to an address whose account was never confirmed discards that account's password and
  sessions, so whoever registered it first keeps no access. Provider access tokens are not stored. A connection can be removed in account
  settings.
- Browser push accepts subscriptions only for the Google, Mozilla, Microsoft and Apple push services, so the
  server cannot be made to call arbitrary addresses. A subscription ends with the session that created it. The
  notification title, which can include a task title, passes through that service encrypted.
- Rate limits are in memory and reset on restart. Behind a shared proxy, someone could temporarily lock a known
  account out from the same address.
- GitHub webhook secrets are encrypted with `ENCRYPTION_KEY`; changing the key makes them unreadable.
- Logs are structured with Pino; do not raise `LOG_LEVEL` in production without reviewing what it prints. The
  `console` mail driver prints one-time links, so use it only locally.

## Deployment checklist

- [ ] Fresh `SESSION_SECRET` and `ENCRYPTION_KEY`, stored only in the host's secret settings
- [ ] `NODE_ENV=production`, HTTPS on both apps, `APP_URL` exact
- [ ] Private storage bucket; service-role key only on the API
- [ ] `pnpm audit` clean; database backups enabled

Report a vulnerability privately to the repository owner, not in a public issue.
