import type { IssueStatus } from "@/db/schema";

/** What each status is called in the dashboard: on issue badges and on the status tabs. */
export const STATUS_LABELS: Record<IssueStatus, string> = {
  eligible: "Would claim",
  notified: "Emailed",
  posted: "Claimed",
  failed: "Failed",
  skipped: "Skipped",
};

export interface StatusTab {
  /** Value of `?status=` in the URL. */
  slug: string;
  status: IssueStatus;
  label: string;
  /** Shown even with no issues; the others appear only once they have some. */
  alwaysShown: boolean;
}

/** Status tabs over the issue feed, in display order (after "All"). */
export const STATUS_TABS: StatusTab[] = [
  { slug: "would-claim", status: "eligible", label: STATUS_LABELS.eligible, alwaysShown: false },
  { slug: "emailed", status: "notified", label: STATUS_LABELS.notified, alwaysShown: true },
  { slug: "claimed", status: "posted", label: STATUS_LABELS.posted, alwaysShown: false },
  { slug: "failed", status: "failed", label: STATUS_LABELS.failed, alwaysShown: false },
  { slug: "skipped", status: "skipped", label: STATUS_LABELS.skipped, alwaysShown: true },
];

export type SearchParams = Record<string, string | string[] | undefined>;

/** Issues per page of the feed. */
export const FEED_PAGE_SIZE = 25;
/** Higher `?page=` values are clamped, so a silly URL can't produce an out-of-range SQL OFFSET. */
const MAX_PAGE = 100_000;

export interface FeedFilter {
  /** `?repo=` as typed (matched case-insensitively later), or null for all repos. */
  repo: string | null;
  /** The tab named by `?status=`, or null for all statuses (also for unknown values). */
  status: StatusTab | null;
  /** `?page=`, 1-based; anything that isn't a positive whole number reads as 1. */
  page: number;
}

function firstValue(raw: string | string[] | undefined): string | null {
  return (Array.isArray(raw) ? raw[0] : raw)?.trim() || null;
}

export function parseFeedFilter(params: SearchParams): FeedFilter {
  const statusSlug = firstValue(params.status)?.toLowerCase();
  const page = Number(firstValue(params.page));
  return {
    repo: firstValue(params.repo),
    status: STATUS_TABS.find((tab) => tab.slug === statusSlug) ?? null,
    page: Number.isInteger(page) && page >= 1 ? Math.min(page, MAX_PAGE) : 1,
  };
}

/**
 * Dashboard URL for a filter combination. A missing repo or status means "all";
 * page 1 is left out of the URL.
 */
export function feedHref({
  repo = null,
  status = null,
  page = 1,
}: {
  repo?: string | null;
  /** A status tab slug. */
  status?: string | null;
  page?: number;
}): string {
  const params = new URLSearchParams();
  if (repo) params.set("repo", repo);
  if (status) params.set("status", status);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/?${query}` : "/";
}

/** Pages needed for `total` issues; at least 1, so an empty feed is "page 1 of 1". */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / FEED_PAGE_SIZE));
}

/**
 * Page numbers for the pager: the first and last page, plus the current one and its
 * neighbours, with "gap" where pages are left out. A gap would hide just one page,
 * so that page is shown instead: 1 … 5 6 7 … 24, but 1 2 3 4 … 24 rather than 1 … 3 4 … 24.
 */
export function pageNumbers(current: number, total: number): (number | "gap")[] {
  if (total < 1) return [];
  const shown = new Set([1, total]);
  for (let page = current - 1; page <= current + 1; page++) {
    if (page >= 1 && page <= total) shown.add(page);
  }

  const result: (number | "gap")[] = [];
  let previous = 0;
  for (const page of [...shown].sort((a, b) => a - b)) {
    if (page - previous === 2) result.push(previous + 1);
    else if (page - previous > 2) result.push("gap");
    result.push(page);
    previous = page;
  }
  return result;
}

export interface IssueCountRow {
  repoId: number;
  status: IssueStatus;
  n: number;
}

/** Sum issue counts, optionally limited to one repo and/or one status (null/undefined = any). */
export function countIssues(
  rows: IssueCountRow[],
  where: { repoId?: number | null; status?: IssueStatus | null } = {},
): number {
  return rows
    .filter((row) => (where.repoId == null || row.repoId === where.repoId) && (!where.status || row.status === where.status))
    .reduce((sum, row) => sum + row.n, 0);
}
