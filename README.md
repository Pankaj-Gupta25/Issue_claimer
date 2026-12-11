<p align="center">
  <img src="src/app/apple-icon.png" width="72" height="72" alt="Issue Radar logo">
</p>

<h1 align="center">Issue Radar</h1>

<p align="center">
  Find out within a minute when an issue worth claiming is opened in the GitHub repos you follow.
</p>

<p align="center">
  <a href="https://github.com/Pankaj-Gupta25/Issue_claimer/actions/workflows/ci.yml"><img src="https://github.com/Pankaj-Gupta25/Issue_claimer/actions/workflows/ci.yml/badge.svg" alt="CI status"></a>
</p>

## What is Issue Radar?

In popular open-source projects, a good new issue is often claimed within minutes of being opened. To get a chance at it, you have to see it first.

Issue Radar watches for you:

- **It watches the repos you pick.** Every minute it checks for issues opened since the last check. You don't need to own the repos or have any access to them.
- **It filters out the noise.** By default it only counts issues opened by the repo's own maintainers (owners, members and collaborators), because that's where the real work items come from. It also skips issues that are closed, assigned, opened by bots, or labelled duplicate, invalid, spam or wontfix.
- **It emails you** about each issue worth claiming, usually a minute or two after it's opened.
- **It has a dashboard** listing every issue it found, why each was kept or skipped, and the repos it watches.

You run it yourself, with your own GitHub token and Postgres database, on your machine or on Vercel.

> **Current state: phase 3 of 5.** Issue Radar finds, filters and emails. **It never posts to GitHub**: you read the issue and claim it yourself. Posting the claim comment for you is planned (see the [roadmap](#roadmap)).

## How it works

You can't add webhooks to repos you don't administer, so Issue Radar **polls** instead:

1. Every minute, a scheduler calls `GET /api/poll` (or you run `npm run poll:watch`).
2. **One GraphQL request** fetches the 10 newest issues of every watched repo, 25 repos per request. A poll of a handful of repos costs about 1 point of your 5,000 per hour.
3. **The first poll of a new repo only records its newest issue number.** Its existing backlog is never touched.
4. Each issue numbered above that cursor is new. Filters decide whether it is eligible, and the issue is recorded **exactly once**. A unique constraint on `(repo_id, issue_number)` makes duplicate or overlapping polls harmless.
5. If email alerts are set up, the poll then sends **one email** listing every new issue you could claim. Issues are claimed in the database before sending, so even two pollers running at once never email the same issue twice. A failed send is retried on later polls, up to 3 tries, and shows on the dashboard.

### Filters (checked in this order, first match wins)

| Rule | Skips issues that are… |
| --- | --- |
| State | already closed |
| Age | more than 60 min old when first seen (the poller was down) |
| Self | opened by you |
| Bots | opened by a bot account |
| Assignment | already assigned |
| Junk labels | labelled duplicate / invalid / spam / wontfix (whole-label match, so `resolution: duplicate` counts and `invalid link` doesn't) |
| **Members only** *(the main filter; per repo, on by default)* | not opened by the repo's OWNER, MEMBER or COLLABORATOR |

Other labels (like `good first issue`) never block or require anything.

**Changing a repo's filter re-checks its issues from the last 24 hours** against fresh GitHub data, so the feed updates right away. Age is judged at first sight, so a re-check never skips an issue just because time passed. `npm run recheck` does the same on demand.

> The token can only see org memberships it has access to. People whose membership is private may show up as `COLLABORATOR` (still counts) or `CONTRIBUTOR` (gets skipped). Giving the token the read-only `read:org` scope lets it see private memberships in orgs you belong to. Otherwise, switch that repo to "Allow anyone".

## The dashboard

Open `http://localhost:3000` (or your deployed URL). Your browser asks for the `DASHBOARD_USER` and `DASHBOARD_PASSWORD` you set.

- **Detected issues**: everything the radar recorded, newest first, 25 per page, each with the reason it was kept or skipped. The buttons above the list filter by repo. The tabs filter by status: All, Emailed and Skipped, plus "Would claim" when some eligible issues haven't been emailed. Filters and the page number are part of the URL, so you can bookmark a view.
- **Watchlist**: add a repo (`owner/name` or a GitHub URL), switch it between "Members only" and "Allow anyone", disable it, or remove it along with its history.
- **Status bar**: whether the radar is running or paused, when the last poll ran, the last 24 hours at a glance, and whether email alerts are on. **Pause** stops polling and alerts until you resume.

## Setup

**You need:** Node.js 20.9 or newer, a Postgres database (a free [Neon](https://neon.tech) project works), and a GitHub account.

**1. Get the code.**

```bash
git clone https://github.com/Pankaj-Gupta25/Issue_claimer.git
cd Issue_claimer
npm install
```

**2. Database.** Create a project at [neon.tech](https://neon.tech) and copy the **pooled** connection string. Any Postgres works.

**3. GitHub token.** Create a **classic** token at <https://github.com/settings/tokens> with only the `public_repo` scope. Issue Radar only reads today. Posting (phase 4) will need to comment on public repos you aren't a member of, which fine-grained tokens couldn't do when last checked. Optionally add `read:org` (see the note under [Filters](#filters-checked-in-this-order-first-match-wins)).

**4. Environment.**

```bash
cp .env.example .env.local   # once only: running it again overwrites your filled-in values
```

Fill in `.env.local`. It is git-ignored, so your secrets stay on your machine.

| Variable | What to put |
| --- | --- |
| `DATABASE_URL` | The connection string from step 2 |
| `GITHUB_TOKEN` | The token from step 3 |
| `CRON_SECRET` | A random string, 16+ characters. Generate one with `openssl rand -hex 32` |
| `DASHBOARD_USER` | A username for the dashboard login |
| `DASHBOARD_PASSWORD` | A password, 12+ characters |
| `SMTP_*`, `NOTIFY_EMAIL_TO` | Optional: email alerts (step 7) |

**5. Create the tables.**

```bash
npm run db:migrate
```

**6. Run it.**

```bash
npm run repo:add vercel/next.js   # add a repo (or do it from the dashboard)
npm run dev                       # dashboard at http://localhost:3000
npm run poll:watch                # in a second terminal: polls every 60 s
```

The first poll of a new repo only records where its backlog ends. Issues opened after that show up from the next poll on.

**7. Email alerts (optional).** Any SMTP service works. For Gmail:

1. Turn on 2-Step Verification for your Google account.
2. Create an App Password at <https://myaccount.google.com/apppasswords> (your normal Gmail password won't work).
3. Add to `.env.local`:
   ```
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=465
   SMTP_USER=you@gmail.com
   SMTP_PASS=abcd efgh ijkl mnop
   NOTIFY_EMAIL_TO=you@gmail.com
   ```
4. Run `npm run notify:test`, check your inbox, then restart `npm run poll:watch`. It prints `Email alerts: on, to …` when it starts.

Other providers (Brevo, Zoho, Mailgun, Amazon SES…) take the same five settings. Use port 465 or 587. Only issues first seen in the last 24 hours are emailed, so turning alerts on never floods you with old ones.

## Commands

| Command | What it does |
| --- | --- |
| `npm run dev` | Dashboard in dev mode |
| `npm run poll` | One poll, prints what it found |
| `npm run poll:watch` | Polls every 60 s until Ctrl-C |
| `npm run repo:add owner/name` | Adds a repo (URLs work too) |
| `npm run recheck [owner/name]` | Re-checks the last 24 h of issues with fresh GitHub data and current filters |
| `npm run notify:test` | Sends a sample alert email to check your SMTP settings |
| `npm test` | Unit tests (filters, cursor logic, GraphQL parsing, auth, dashboard filters) |
| `npm run typecheck` / `npm run lint` | Static checks |
| `npm run db:generate` | New migration after editing `src/db/schema.ts` |
| `npm run db:migrate` | Apply migrations |

## Deploying (Vercel + Neon)

1. Import the repo into Vercel and set the same variables as in `.env.local`: `DATABASE_URL`, `GITHUB_TOKEN`, `CRON_SECRET`, `DASHBOARD_USER` and `DASHBOARD_PASSWORD`, plus the `SMTP_*` and `NOTIFY_EMAIL_TO` ones if you want email alerts.
2. Run `npm run db:migrate` once against the Neon database from your machine.
3. Set up a **per-minute** scheduler that calls the poll endpoint:

   ```
   GET https://<your-app>.vercel.app/api/poll
   Authorization: Bearer <CRON_SECRET>
   ```

   [cron-job.org](https://cron-job.org) (free, supports custom headers) or Upstash QStash both work. Vercel Cron sends this header automatically, but check whether your plan allows per-minute schedules. GitHub Actions schedules are too infrequent and too delayed for this.

   Alternatively, skip the scheduler and run `npm run poll:watch` on any always-on machine pointed at the same database.

The dashboard shows a warning if no poll has landed in 5 minutes.

## Project layout

```
src/
  app/
    api/poll/route.ts           scheduler endpoint (bearer auth)
    page.tsx, dashboard.tsx     the dashboard
    feed-filters.tsx            repo buttons, status tabs and pager
    actions.ts, add-repo-form.tsx   server actions: add, pause, toggle, remove
    logo.tsx, icon.svg, favicon.ico, apple-icon.png   logo and app icons
  proxy.ts                      Basic auth in front of the dashboard
  db/schema.ts                  tables: repositories, issues, settings
  lib/
    feed-filter.ts              dashboard filters from the URL, page numbers, counts
    github/recent-issues.ts     batched GraphQL query + response parsing
    radar/filters.ts            eligibility rules
    radar/plan.ts               per-repo cursor logic (seed / new issues)
    radar/poll.ts               one poll: fetch → plan → record
    radar/recheck.ts            re-judge recent issues after a filter change
    notify/                     email alerts: settings, message, SMTP send, claim-and-deliver
scripts/radar.ts                CLI (poll, poll --watch, add, recheck, notify:test)
drizzle/                        SQL migrations
```

## Roadmap

- [x] **1. Project setup**: Next.js, Drizzle, Postgres schema, env handling
- [x] **2. Dry-run poller and dashboard**: detection, filters, idempotent recording, watchlist management
- [x] **3. Email alerts**: one email per poll over SMTP with every new issue you could claim; exactly-once delivery with retries
- [ ] **4. Posting**: an Approve link in the email, a live re-check (still open, unassigned, nobody claimed it), per-repo comment templates, an hourly limit and minimum gap between comments, and a comment log
- [ ] **5. Per-repo modes**: `notify` / `approve` / `auto`, with auto only for repos whose CONTRIBUTING guide welcomes claim comments

## Using it responsibly

Claim issues you've read and actually intend to work on, in repos where claiming is welcome. A comment doesn't guarantee assignment. Instant, generic claims are easy for maintainers to spot and can get you blocked. That's why approve mode will be the default and auto-posting will be opt-in per repo.
