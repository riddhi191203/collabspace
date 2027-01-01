# Deployment

A demo runs on Vercel, Render (Node runtime) and Neon. Supabase and Resend are untested. Read
[FREE_TIER.md](FREE_TIER.md) first.

```
Browser ──HTTPS──> Web (Vercel) ──/api/* rewrite──> API (Render) ──> PostgreSQL (Neon)
   └──────────────WSS, 60-second ticket──────────────┘          └──> Supabase Storage, Resend
```

## 1. Database (Neon)

Create a project and copy the **direct** (not pooled) connection string with `sslmode=require`. Apply the schema
from your machine:

```bash
DATABASE_URL="postgresql://..." pnpm db:migrate
```

Migrations only add or change schema when you run this. Back up before applying one to real data.

## 2. Storage (Supabase)

Create a project, then a **private** bucket named `collabspace`. Copy the project URL and the service-role key.
The key bypasses all Supabase security rules: it belongs only in the API's environment.

## 3. Email (Brevo or Resend)

Without a domain, use [Brevo](https://www.brevo.com): verify your address under **Senders**, create an API key,
and set `MAIL_DRIVER=brevo`, `BREVO_API_KEY` and `MAIL_FROM=CollabSpace <your-address>`. For a free address such
as Gmail, Brevo sends from a `brevosend.com` address, and some messages may land in spam.

With your own domain, Resend also works:

Create an API key and verify a domain. Set `MAIL_FROM` to an address on it.

## 4. API (Render web service)

- Runtime: Node, repository root, with `NODE_VERSION=24`.
- Build command: `pnpm install --frozen-lockfile --prod=false --filter "@collabspace/api..." && pnpm --filter @collabspace/database generate && pnpm --filter @collabspace/api build`
- Start command: `node apps/api/dist/server.js` (not `pnpm start`, which also starts the web app on the same port).
- Health check path: `/health` (`/ready` also checks the database).
- Environment:

| Variable                                                       | Value                                                                      |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `NODE_ENV`                                                     | `production`                                                               |
| `DATABASE_URL`                                                 | Neon connection string                                                     |
| `SESSION_SECRET`                                               | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ENCRYPTION_KEY`                                               | run the same command again                                                 |
| `APP_URL`                                                      | the Vercel URL, no trailing slash                                          |
| `TRUST_PROXY_HOPS`                                             | `1`                                                                        |
| `MAIL_DRIVER`                                                  | `resend`                                                                   |
| `RESEND_API_KEY`, `MAIL_FROM`                                  | from step 3                                                                |
| `STORAGE_DRIVER`                                               | `supabase`                                                                 |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | from step 2                                                                |

Run one instance only. Presence, socket rooms, collaborative documents and rate limits live in memory.

## 5. Web (Vercel)

Root directory `apps/web`, framework Next.js. Set these **before building**, because they are compiled in:

| Variable                   | Value          |
| -------------------------- | -------------- |
| `API_INTERNAL_URL`         | the Render URL |
| `NEXT_PUBLIC_REALTIME_URL` | the Render URL |

Then set `APP_URL` on the API to the final web URL and redeploy it.

## 6. GitHub sign-in (optional)

1. Apply the schema (step 1) so the `OAuthAccount` table exists.
2. On GitHub: **Settings → Developer settings → OAuth Apps → New OAuth App**. Homepage URL: the web URL.
   Authorization callback URL: `<web URL>/api/v1/auth/github/callback` (the web URL, not the API's).
3. Generate a client secret, set `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET` on the API, and redeploy it.

The button appears only when both are set. An OAuth app has one callback URL, so use a second app for local
development (`http://localhost:3000/api/v1/auth/github/callback`).

## 7. Google sign-in (optional)

1. In [Google Cloud Console](https://console.cloud.google.com), create a project (no billing account needed).
2. **Google Auth Platform → Branding**: app name and support email. **Audience**: External, then **Publish app**,
   or only listed test users can sign in.
3. **Clients → Create client → Web application**. Authorised redirect URI:
   `<web URL>/api/v1/auth/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on the API and redeploy it.

## 8. Browser push (optional)

Run `pnpm push-keys` once and set the two values as `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` on the API. Keep
them: a new pair silently breaks existing subscriptions. People turn notifications on per device under
**Settings → Account**. On iPhone and iPad this needs the site added to the Home Screen.

## 9. Check

Register, confirm the email, create a project, open it in two browsers and move a card. Upload a file.

## Notes

- Requests through the web rewrite may reach the API from shared proxy addresses. Login limits are keyed by
  address and account for this reason.
- Do not set `AUTO_VERIFY_EMAIL=true` in production; the API refuses to start.
- To publish a demo, run `pnpm db:seed` with `ALLOW_DEMO_SEED=true` and your own `DEMO_PASSWORD`. Demo accounts
  cannot send email, upload, invite or delete the workspace, but they can edit its content, so reseed regularly.
- Rollback: redeploy the previous build. There are no down migrations, so restore the database from a Neon branch
  or `pg_dump` if a migration must be undone.
