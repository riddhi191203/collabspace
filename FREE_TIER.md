# Free-tier register

Terms were checked by web search on **1 January 2027**. Providers change them without notice, and several
figures below come from third-party summaries, so confirm each on the linked page before you sign up.
Nothing here is required for local development, and nothing is unlimited.

| Service                                                                        | Used for               | Free allowance                                                             | Card needed   | Restrictions and behaviour at the limit                                                                                                                | Local alternative                |
| ------------------------------------------------------------------------------ | ---------------------- | -------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------- |
| [Neon](https://neon.com/pricing)                                               | PostgreSQL             | 1 GB storage and 100 compute-hours per project per month, 5 GB egress      | No            | Scales to zero after 5 minutes idle (cannot be disabled). Compute is suspended when hours or egress run out; writes that grow storage fail when full   | `pnpm db:start` or Compose       |
| [Supabase Storage](https://supabase.com/pricing)                               | Private attachments    | 1 GB files, 5 GB egress, 50 MB per file, 2 active projects                 | Not confirmed | Project pauses after a week without activity and must be restored by hand                                                                              | `STORAGE_DRIVER=local`           |
| [Brevo](https://www.brevo.com)                                                 | Email without a domain | 300 per day                                                                | Not confirmed | Adds a "Sent with Brevo" footer; rewrites free sender addresses; account may need approval                                                             | `MAIL_DRIVER=console`            |
| [Resend](https://resend.com/docs/knowledge-base/what-is-resend-pricing)        | Email                  | 100 per day, 3,000 per month                                               | Not confirmed | Sends fail past the cap (jobs retry 5 times, then stop). Sending to other people needs a verified domain, which costs money unless you already own one | `MAIL_DRIVER=console` or Mailpit |
| [Render](https://render.com/articles/do-render-apps-sleep-or-have-cold-starts) | API and WebSockets     | 750 instance-hours per workspace per month                                 | Not confirmed | Sleeps after 15 minutes without traffic, about a minute to wake. Disk is wiped on restart. SMTP ports 25/465/587 are blocked, so use the Resend driver | Run the API on your machine      |
| [Vercel Hobby](https://vercel.com/pricing)                                     | Web app                | About 100 GB transfer per month                                            | Not confirmed | **Personal, non-commercial use only.** Features pause past the limits                                                                                  | `pnpm start`                     |
| GitHub Actions                                                                 | CI                     | Free minutes for public repositories; a monthly allowance for private ones | No            | Jobs stop when the allowance is used                                                                                                                   | Run the same `pnpm` scripts      |

Not chosen: **Koyeb** no longer appears to offer a card-free instance to new accounts.

## What this means in practice

- The first visit after an idle period can take about a minute while the API and database wake.
- Background work (reminders, automations, email) only runs while the API is awake.
- Without a domain you own, run email with `MAIL_DRIVER=console` and do not open public sign-up.
- A commercial deployment needs a paid web host, or self-hosting of both apps.

## Moving away

Everything sits behind a standard interface: PostgreSQL (`DATABASE_URL`), a two-driver storage module
(`apps/api/src/lib/storage.ts`), a mail driver (`apps/api/src/lib/mailer.ts`) and two Dockerfiles. Export the
database with `pg_dump`, copy the storage bucket, and point the variables elsewhere.
