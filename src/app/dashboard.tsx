import { and, asc, count, desc, eq, gte, sql } from "drizzle-orm";
import { io } from "next/cache";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { db } from "@/db";
import { issues, repositories, type Issue, type IssueStatus, type Repository } from "@/db/schema";
import { requireDashboardAuth } from "@/lib/dashboard-auth";
import {
  countIssues,
  FEED_PAGE_SIZE,
  feedHref,
  pageCount,
  pageNumbers,
  parseFeedFilter,
  STATUS_LABELS,
  STATUS_TABS,
  type SearchParams,
} from "@/lib/feed-filter";
import { formatDuration, timeAgo } from "@/lib/format";
import { emailAlertsStatus, MAX_NOTIFY_ATTEMPTS } from "@/lib/notify/config";
import { RECHECK_WINDOW_HOURS } from "@/lib/radar/recheck";
import { getSettings } from "@/lib/radar/settings";
import { removeRepoAction, setMembersOnlyAction, setPausedAction, setRepoEnabledAction } from "./actions";
import { AddRepoForm } from "./add-repo-form";
import { FeedPager, FilterChips, FilterTabs, type FilterItem, type PagerItem } from "./feed-filters";
import { SubmitButton } from "./submit-button";

/** Warn when no poll has landed for this long while repos are enabled. */
const STALE_POLL_MS = 5 * 60_000;
/** Pager links jump here, so a new page starts at the top of the list. */
const FEED_ANCHOR = "issues";

type FeedPagerProps = ComponentProps<typeof FeedPager>;

export async function Dashboard({ searchParams }: { searchParams: Promise<SearchParams> }) {
  await requireDashboardAuth();
  // The "seen 2m ago" labels read the clock. headers() alone doesn't stop prefetch
  // prerenders (Partial Prefetching), so exclude everything below from every prerender.
  await io();
  const filter = parseFeedFilter(await searchParams);
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60_000);

  const [currentSettings, repos, recent, lastDay, issueCounts] = await Promise.all([
    getSettings(),
    db().select().from(repositories).orderBy(asc(repositories.fullName)),
    db()
      .select({ issue: issues, repo: repositories.fullName })
      .from(issues)
      .innerJoin(repositories, eq(issues.repoId, repositories.id))
      // Filter and page in SQL. issues.id breaks ties, so the order (and every page) is stable.
      .where(
        and(
          filter.repo ? sql`lower(${repositories.fullName}) = ${filter.repo.toLowerCase()}` : undefined,
          filter.status ? eq(issues.status, filter.status.status) : undefined,
        ),
      )
      .orderBy(desc(issues.detectedAt), desc(issues.id))
      .limit(FEED_PAGE_SIZE)
      .offset((filter.page - 1) * FEED_PAGE_SIZE),
    db()
      .select({ status: issues.status, n: count() })
      .from(issues)
      .where(gte(issues.detectedAt, dayAgo))
      .groupBy(issues.status),
    // All-time counts per (repo, status): every count on both filter rows comes from this.
    db()
      .select({ repoId: issues.repoId, status: issues.status, n: count() })
      .from(issues)
      .groupBy(issues.repoId, issues.status),
  ]);

  const selectedRepo = filter.repo
    ? (repos.find((r) => r.fullName.toLowerCase() === filter.repo?.toLowerCase()) ?? null)
    : null;
  // A ?repo that matches nothing on the watchlist (e.g. the repo was removed).
  const unknownRepo = filter.repo && !selectedRepo ? filter.repo : null;
  const repoName = selectedRepo?.fullName ?? null;
  const statusSlug = filter.status?.slug ?? null;
  const status = filter.status?.status ?? null;

  // Changing a filter (chips, tabs) goes back to page 1: their hrefs carry no page.
  // Each row's counts follow the other row's choice: repo chips count the selected
  // status, status tabs count the selected repo.
  const repoChips: FilterItem[] | null =
    // One repo needs no repo filter, but a stale ?repo link must still be explained.
    repos.length > 1 || unknownRepo
      ? [
          {
            key: "all",
            label: "All repos",
            count: countIssues(issueCounts, { status }),
            href: feedHref({ status: statusSlug }),
            // An unknown repo matches no chip, so none is highlighted.
            active: !filter.repo,
          },
          ...repos.map((r) => ({
            key: r.fullName,
            label: r.fullName,
            count: countIssues(issueCounts, { repoId: r.id, status }),
            href: feedHref({ repo: r.fullName, status: statusSlug }),
            active: r.id === selectedRepo?.id,
            muted: !r.enabled,
          })),
        ]
      : null;

  const statusTabs: FilterItem[] | null =
    repos.length > 0 && !unknownRepo
      ? [
          {
            key: "all",
            label: "All",
            count: countIssues(issueCounts, { repoId: selectedRepo?.id }),
            href: feedHref({ repo: repoName }),
            active: !filter.status,
          },
          ...STATUS_TABS.map((tab) => ({ tab, n: countIssues(issueCounts, { repoId: selectedRepo?.id, status: tab.status }) }))
            .filter(({ tab, n }) => tab.alwaysShown || n > 0 || tab === filter.status)
            .map(({ tab, n }) => ({
              key: tab.slug,
              label: tab.label,
              count: n,
              href: feedHref({ repo: repoName, status: tab.slug }),
              active: tab === filter.status,
            })),
        ]
      : null;

  const matchingCount = countIssues(issueCounts, { repoId: selectedRepo?.id, status });
  const totalPages = pageCount(matchingCount);
  const pageHref = (page: number) => `${feedHref({ repo: repoName, status: statusSlug, page })}#${FEED_ANCHOR}`;
  const pager: FeedPagerProps | null =
    totalPages > 1 && !unknownRepo
      ? {
          summary:
            recent.length > 0
              ? `Showing ${(filter.page - 1) * FEED_PAGE_SIZE + 1}–${(filter.page - 1) * FEED_PAGE_SIZE + recent.length} of ${matchingCount}`
              : `${matchingCount} issues`,
          previousHref: filter.page > 1 ? pageHref(Math.min(filter.page - 1, totalPages)) : null,
          nextHref: filter.page < totalPages ? pageHref(filter.page + 1) : null,
          items: pageNumbers(filter.page, totalPages).map(
            (page, i): PagerItem =>
              page === "gap"
                ? { kind: "gap", key: `gap-${i}` }
                : { kind: "page", page, href: pageHref(page), active: page === filter.page },
          ),
        }
      : null;
  // A stale or hand-typed ?page beyond the last page (e.g. after filtering down).
  const pastEnd =
    recent.length === 0 && filter.page > totalPages && matchingCount > 0
      ? { page: filter.page, lastPage: totalPages, href: pageHref(totalPages) }
      : null;

  const enabled = repos.filter((r) => r.enabled);
  const lastPoll = enabled.reduce<Date | null>(
    (latest, r) => (r.lastPolledAt && (!latest || r.lastPolledAt > latest) ? r.lastPolledAt : latest),
    null,
  );
  const pollerStale =
    !currentSettings.paused &&
    enabled.length > 0 &&
    (!lastPoll || now.getTime() - lastPoll.getTime() > STALE_POLL_MS);
  const countFor = (status: IssueStatus) => lastDay.find((row) => row.status === status)?.n ?? 0;
  const email = emailAlertsStatus();

  return (
    <div className="space-y-6">
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-neutral-200 px-4 py-3 dark:border-neutral-800">
        <dl className="flex flex-wrap items-center gap-x-8 gap-y-2 text-sm">
          <div className="flex items-center gap-2 font-medium">
            <span
              aria-hidden
              className={`size-2 rounded-full ${currentSettings.paused ? "bg-amber-500" : "bg-emerald-500"}`}
            />
            {currentSettings.paused ? "Paused" : "Running"}
          </div>
          <Stat label="Last poll" value={timeAgo(lastPoll, now)} />
          <Stat label="Watching" value={`${enabled.length} of ${repos.length} repos`} />
          <Stat
            label="Last 24h"
            value={`${countFor("eligible") + countFor("notified")} would claim · ${countFor("skipped")} skipped`}
          />
          <div className="flex gap-2" title={email.label}>
            <dt className="text-neutral-500">Email alerts</dt>
            <dd className={`font-medium ${email.on ? "" : "text-amber-700 dark:text-amber-400"}`}>
              {email.on ? "on" : email.label.startsWith("misconfigured") ? "check settings" : "off"}
            </dd>
          </div>
        </dl>
        <form action={setPausedAction}>
          <input type="hidden" name="paused" value={currentSettings.paused ? "false" : "true"} />
          <SubmitButton className={buttonClass} pendingLabel={currentSettings.paused ? "Resuming…" : "Pausing…"}>
            {currentSettings.paused ? "Resume" : "Pause"}
          </SubmitButton>
        </form>
      </section>

      {pollerStale && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
          {lastPoll ? `No poll has run for ${formatDuration(now.getTime() - lastPoll.getTime())}.` : "No poll has run yet."}{" "}
          Run <code className="font-mono">npm run poll:watch</code> locally, or check that your scheduler is calling{" "}
          <code className="font-mono">/api/poll</code> every minute.
        </p>
      )}

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <IssueFeed
          rows={recent}
          now={now}
          repoChips={repoChips}
          statusTabs={statusTabs}
          unknownRepo={unknownRepo ? { name: unknownRepo, showAllHref: feedHref({ status: statusSlug }) } : null}
          pastEnd={pastEnd}
          emptyMessage={emptyFeedMessage(repos.length > 0, repoName, filter.status?.label ?? null)}
          pager={pager}
        />
        <Watchlist repos={repos} now={now} />
      </div>
    </div>
  );
}

const buttonClass =
  "rounded-md border border-neutral-300 px-3 py-1.5 text-sm font-medium hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="text-neutral-500">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}

function SectionHeading({ id, children }: { id: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mb-3 text-xs font-semibold tracking-wide text-neutral-500 uppercase">
      {children}
    </h2>
  );
}

const STATUS_STYLES: Record<IssueStatus, { label: string; className: string }> = {
  eligible: {
    label: STATUS_LABELS.eligible,
    className: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  },
  skipped: {
    label: STATUS_LABELS.skipped,
    className: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400",
  },
  notified: { label: STATUS_LABELS.notified, className: "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300" },
  posted: {
    label: STATUS_LABELS.posted,
    className: "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-300",
  },
  failed: { label: STATUS_LABELS.failed, className: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300" },
};

function emptyFeedMessage(hasRepos: boolean, repo: string | null, statusLabel: string | null): string {
  if (!hasRepos) return "Add a repository to start watching it.";
  if (statusLabel) return `Nothing under "${statusLabel}"${repo ? ` for ${repo}` : ""} yet.`;
  if (repo) return `Nothing from ${repo} yet. Only issues opened after it was added show up here.`;
  return "Nothing yet. Only issues opened after a repo was added show up here.";
}

function IssueFeed({
  rows,
  now,
  repoChips,
  statusTabs,
  unknownRepo,
  pastEnd,
  emptyMessage,
  pager,
}: {
  /** The current page of issues. */
  rows: { issue: Issue; repo: string }[];
  now: Date;
  /** Null when there's nothing to choose between (a single repo). */
  repoChips: FilterItem[] | null;
  /** Null when there are no repos, or the repo filter names an unknown repo. */
  statusTabs: FilterItem[] | null;
  /** Set when ?repo names a repo that isn't on the watchlist (e.g. it was removed). */
  unknownRepo: { name: string; showAllHref: string } | null;
  /** Set when ?page is beyond the last page. */
  pastEnd: { page: number; lastPage: number; href: string } | null;
  emptyMessage: string;
  /** Null when everything fits on one page. */
  pager: FeedPagerProps | null;
}) {
  return (
    // scroll-mt leaves some space above the list when a pager link jumps here.
    <section id={FEED_ANCHOR} aria-labelledby="feed-heading" className="scroll-mt-6">
      <SectionHeading id="feed-heading">Detected issues</SectionHeading>
      {repoChips && <FilterChips label="Filter issues by repository" items={repoChips} />}
      {statusTabs && <FilterTabs label="Filter issues by status" items={statusTabs} />}
      {unknownRepo ? (
        <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
          {unknownRepo.name} isn&apos;t on your watchlist.{" "}
          <Link
            href={unknownRepo.showAllHref}
            scroll={false}
            className="font-medium text-neutral-900 underline dark:text-neutral-100"
          >
            Show all repos
          </Link>
        </p>
      ) : pastEnd ? (
        <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
          There&apos;s no page {pastEnd.page}.{" "}
          <Link href={pastEnd.href} className="font-medium text-neutral-900 underline dark:text-neutral-100">
            Go to the last page ({pastEnd.lastPage})
          </Link>
        </p>
      ) : rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-neutral-300 px-4 py-8 text-center text-sm text-neutral-500 dark:border-neutral-700">
          {emptyMessage}
        </p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {rows.map(({ issue, repo }) => {
            const status = STATUS_STYLES[issue.status];
            const latency = issue.detectedAt.getTime() - issue.issueCreatedAt.getTime();
            return (
              <li key={issue.id} className="flex flex-col gap-1.5 px-4 py-3 sm:flex-row sm:gap-3">
                <span
                  className={`h-fit w-fit shrink-0 rounded px-2 py-0.5 text-center text-xs font-medium sm:mt-0.5 sm:w-24 ${status.className}`}
                >
                  {status.label}
                </span>
                <div className="min-w-0 space-y-1">
                  <a
                    href={issue.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block text-sm font-medium break-words hover:underline"
                  >
                    <span className="text-neutral-500">
                      {repo}#{issue.issueNumber}
                    </span>{" "}
                    {issue.title}
                  </a>
                  <p className="text-xs text-neutral-500">
                    {issue.authorLogin ?? "ghost"} ({issue.authorAssociation.toLowerCase()}) · seen{" "}
                    {formatDuration(latency)} after it was opened · {timeAgo(issue.detectedAt, now)}
                    {issue.notifiedAt && ` · emailed ${timeAgo(issue.notifiedAt, now)}`}
                  </p>
                  {issue.skipReason && (
                    <p className="text-xs text-neutral-700 dark:text-neutral-300">{issue.skipReason}</p>
                  )}
                  {issue.notifyError && !issue.notifiedAt && (
                    <p className="text-xs text-red-700 dark:text-red-400">
                      Email failed (try {issue.notifyAttempts} of {MAX_NOTIFY_ATTEMPTS}): {issue.notifyError}
                    </p>
                  )}
                  {issue.labels.length > 0 && (
                    <ul className="flex flex-wrap gap-1">
                      {issue.labels.map((label) => (
                        <li
                          key={label}
                          className="rounded-full border border-neutral-200 px-2 text-[11px] text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
                        >
                          {label}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {pager && <FeedPager {...pager} />}
    </section>
  );
}

function describeRepoState(repo: Repository, now: Date): string {
  if (!repo.enabled) return "Disabled";
  if (repo.lastSeenNumber === null) return "Waiting for its first poll, which marks where the backlog ends";
  return `New issues after #${repo.lastSeenNumber} · polled ${timeAgo(repo.lastPolledAt, now)}`;
}

function Watchlist({ repos, now }: { repos: Repository[]; now: Date }) {
  return (
    <section aria-labelledby="watchlist-heading" className="space-y-3">
      <SectionHeading id="watchlist-heading">Watchlist</SectionHeading>
      <AddRepoForm />
      {repos.length > 0 && (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200 dark:divide-neutral-800 dark:border-neutral-800">
          {repos.map((repo) => (
            <li key={repo.id} className="space-y-1.5 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <a
                  href={`https://github.com/${repo.fullName}`}
                  target="_blank"
                  rel="noreferrer"
                  className={`min-w-0 truncate text-sm font-medium hover:underline ${repo.enabled ? "" : "text-neutral-400"}`}
                >
                  {repo.fullName}
                </a>
                <form action={setRepoEnabledAction}>
                  <input type="hidden" name="repoId" value={repo.id} />
                  <input type="hidden" name="enabled" value={repo.enabled ? "false" : "true"} />
                  <SubmitButton
                    pendingLabel={repo.enabled ? "Disabling…" : "Enabling…"}
                    className="text-xs text-neutral-500 hover:text-neutral-900 disabled:opacity-60 dark:hover:text-neutral-100"
                  >
                    {repo.enabled ? "Disable" : "Enable"}
                  </SubmitButton>
                </form>
              </div>
              <p className="text-xs text-neutral-500">{describeRepoState(repo, now)}</p>
              {repo.lastError && <p className="text-xs text-red-700 dark:text-red-400">{repo.lastError}</p>}
              <details className="text-xs">
                <summary className="cursor-pointer text-neutral-500 select-none">
                  Opened by: {repo.membersOnly ? "members only" : "anyone"}
                </summary>
                <div className="mt-2 space-y-3">
                  <p className="text-neutral-500">
                    {repo.membersOnly
                      ? "Only issues opened by the repo's owner, members or collaborators count."
                      : "Issues opened by anyone count."}{" "}
                    Changing this re-checks issues from the last {RECHECK_WINDOW_HOURS} hours.
                  </p>
                  <div className="flex items-center justify-between gap-2">
                    <form action={setMembersOnlyAction}>
                      <input type="hidden" name="repoId" value={repo.id} />
                      <input type="hidden" name="membersOnly" value={repo.membersOnly ? "false" : "true"} />
                      <SubmitButton
                        pendingLabel="Re-checking…"
                        className="rounded-md border border-neutral-300 px-2 py-1 font-medium hover:bg-neutral-100 disabled:opacity-60 dark:border-neutral-700 dark:hover:bg-neutral-900"
                      >
                        {repo.membersOnly ? "Allow anyone" : "Members only"}
                      </SubmitButton>
                    </form>
                    <form action={removeRepoAction}>
                      <input type="hidden" name="repoId" value={repo.id} />
                      <SubmitButton
                        pendingLabel="Removing…"
                        className="text-red-700 hover:underline disabled:opacity-60 dark:text-red-400"
                      >
                        Remove repo and its history
                      </SubmitButton>
                    </form>
                  </div>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
