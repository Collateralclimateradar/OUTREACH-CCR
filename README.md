# CCR Outreach

Private business development platform for CCR. It finds decision-makers at banks, keeps one record per person, sends reviewed emails from your own Gmail, tracks replies, and plans follow-ups and meetings.

It is separate from the CCR platform: its own database, accounts and deployment.

## What is inside

| Area | What it does |
| --- | --- |
| Command center | Totals, pipeline, 30-day activity, replies, follow-ups, attention list, daily briefing |
| Lead intelligence | People and institution search through Apollo, people search by domain through Snov.io |
| Prospects and Banks | Records, timeline, CSV import, archive, enrichment, email verification, starter list of 22 UAE banks |
| Campaigns | Templates, personalisation, per-recipient preview, approval, scheduling, pause, resume, cancel |
| Conversations | Sent emails and replies, read from Gmail, for known prospects only |
| Follow-ups | Planned by you or by a campaign, sent only after approval, cancelled by a reply |
| Meetings | Google Calendar events, invitations, briefings, outcomes |
| Sales assistant | Questions about your records, drafts, analysis. It cannot send or change anything |
| Analytics | Measured results, with unavailable metrics named |
| Settings | Connections, sending limits, do-not-contact list, team, audit log |

Built with Next.js, TypeScript, PostgreSQL and Drizzle. `src/app` holds the pages, `src/components` the interface, `src/server` the API, services and provider clients, `drizzle` the migrations, `tests` the tests.

## Run it locally

You need Node.js 22.9 or later and PostgreSQL 14 or later.

```bash
createdb ccr_outreach
cp .env.example .env      # fill in DATABASE_URL and ENCRYPTION_KEY
npm install
npm run dev               # applies migrations, then http://localhost:3000
```

The first visit asks you to create the owner account.

### Tests

```bash
createdb ccr_test
TEST_DATABASE_URL=postgres://user:password@localhost:5432/ccr_test npm test
npm run typecheck
```

The tests empty every table in the test database, so never point them at real data. They run the real API and database, with outside services replaced at the network boundary.

## Deploy on Render

1. Make the GitHub repository private, and merge the code into the branch you want to deploy.
2. In Render choose **New, Blueprint** and select the repository. `render.yaml` creates the web service and the database. Both are on paid plans: a free web service sleeps, and scheduled emails would stop.
3. When asked for the Google values, enter them, or leave them empty and add them later.
4. After the first deploy, open the service's **Environment** page and copy `SETUP_TOKEN`. Open the site and use it to create your owner account.
5. Save a copy of `ENCRYPTION_KEY` in a password manager.
6. With a custom domain, set `APP_URL` to it, for example `https://outreach.example.com`.

Migrations run on every start, before the server accepts traffic. Render checks `/api/health`, which also checks the database.

Run one instance. Scheduled work runs inside the web service every 15 seconds. On a host that sleeps, call `POST /api/cron/tick` every minute with the header `Authorization: Bearer <CRON_SECRET>`.

### Running it for free

This is how the current site runs: a free Render web service with a free [Neon](https://neon.com) database.

1. Create a Neon project in the same region as the web service. Choose **Connect**, turn **Connection pooling** off, and copy the connection string. Migrations need a direct connection.
2. In Render create a free **Web Service** from the repository. Build command: `npm ci --include=dev && npm run build`. Start command: `npm start`. Health check path: `/api/health`.
3. Under **Environment** add `DATABASE_URL`, `ENCRYPTION_KEY`, `SETUP_TOKEN` and `CRON_SECRET`.

What to expect:

- The site sleeps after 15 minutes without visits, and the next visit takes about a minute.
- Campaigns and approved follow-ups are sent only while the site is awake. Anything due waits, and goes out after the next visit.
- Render's free hours are shared by every free service in the workspace. Do not use a tool that keeps this site awake, or the other services may stop until the next month.

## Credentials

Never put any of these in the code or in a message. Apollo, Snov.io and AI keys are entered in **Settings, Connections** and stored encrypted.

| Service | What you need | Where |
| --- | --- | --- |
| Gmail and Calendar | OAuth client ID and secret | Google Cloud, steps below. Goes in the server environment |
| Apollo | API key. People search may need a master key and a plan with API access | Apollo, Settings, Integrations, API |
| Snov.io | API user ID and secret | Snov.io, account settings, API |
| AI assistant | Claude API key | https://platform.claude.com |

### Google

1. In [Google Cloud Console](https://console.cloud.google.com) create a project. Enable the **Gmail API** and the **Google Calendar API**.
2. Configure the OAuth consent screen. With Google Workspace choose **Internal**. With a personal Gmail account choose **External**.
3. Add the scopes `gmail.send`, `gmail.readonly` and `calendar.events`.
4. Create an OAuth client of type **Web application** with this redirect URI:
   `https://YOUR-ADDRESS/api/integrations/google/callback`
   For local use, add `http://localhost:3000/api/integrations/google/callback`.
5. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, restart, then choose **Connect Gmail** in Settings.

An External app left in **Testing** status loses its connection after 7 days. Publish it to avoid that. Google shows an "unverified app" warning until it verifies the app.

## How sending stays under your control

- A campaign needs a reviewed preview and the exact recipient count. If the list changes in between, launching is refused.
- Each person receives a campaign once. A double click or a restart cannot send twice.
- If Gmail times out and the result is unknown, the email is marked **Needs checking**. It is never retried by itself.
- Follow-ups go out only after you approve that exact text. Editing withdraws the approval. A reply cancels them.
- Campaigns and follow-ups wait while the inbox cannot be read, because a reply could be missed.
- They carry an opt-out link. Opt-outs and bounces are never emailed again.
- There is a daily limit and a pause between emails.

You remain responsible for having a lawful basis to contact people, in the UAE and wherever they are. Fill in your business address in Settings, Sending.

## What it cannot tell you

- **Delivery.** Gmail does not report it. Bounces are detected.
- **Opens and clicks.** Not tracked, on purpose.
- **Apollo** search hides emails, phone numbers and full surnames until you enrich a contact, which uses credits.
- **Snov.io** searches people by company domain and position only.

## Backups

- Render's paid PostgreSQL plans include point-in-time recovery. Check the retention period of your plan.
- Take your own copy weekly and before big changes: `pg_dump "$DATABASE_URL" --format=custom --file=ccr-outreach.dump`
- Restore into an empty database: `pg_restore --no-owner --dbname "$NEW_DATABASE_URL" ccr-outreach.dump`
- Store the dump and `ENCRYPTION_KEY` in different places. Without the key, records are intact but the connections must be entered again.
- Practise a restore once before you rely on it.

## Security

Passwords are hashed with scrypt. Sessions are stored hashed and can be revoked. Provider secrets are encrypted with AES-256-GCM. Requests are validated, rate limited and checked for origin. Important actions are written to the audit log. Provider calls happen only on the server.
