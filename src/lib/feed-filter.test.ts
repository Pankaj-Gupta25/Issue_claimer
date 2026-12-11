import { describe, expect, it } from "vitest";
import {
  countIssues,
  FEED_PAGE_SIZE,
  feedHref,
  pageCount,
  pageNumbers,
  parseFeedFilter,
  STATUS_TABS,
  type IssueCountRow,
} from "./feed-filter";

describe("parseFeedFilter", () => {
  it("reads nothing as all repos, all statuses, first page", () => {
    expect(parseFeedFilter({})).toEqual({ repo: null, status: null, page: 1 });
  });

  it("reads the page number", () => {
    expect(parseFeedFilter({ page: "3" }).page).toBe(3);
    expect(parseFeedFilter({ page: ["4", "9"] }).page).toBe(4);
  });

  it("reads a missing, zero, negative, fractional or non-numeric page as 1", () => {
    for (const page of [undefined, "", "0", "-2", "1.5", "two", "Infinity"]) {
      expect(parseFeedFilter({ page }).page).toBe(1);
    }
  });

  it("clamps absurdly large pages", () => {
    expect(parseFeedFilter({ page: "1e30" }).page).toBe(100_000);
  });

  it("reads the repo, trimmed, and the status tab by slug", () => {
    const filter = parseFeedFilter({ repo: "  acme/widgets ", status: "emailed" });
    expect(filter.repo).toBe("acme/widgets");
    expect(filter.status?.status).toBe("notified");
  });

  it("takes the first value when a param is repeated", () => {
    expect(parseFeedFilter({ repo: ["acme/one", "acme/two"], status: ["skipped", "emailed"] })).toMatchObject({
      repo: "acme/one",
      status: { status: "skipped" },
    });
  });

  it("treats empty values and unknown statuses as all", () => {
    expect(parseFeedFilter({ repo: "", status: "nonsense" })).toEqual({ repo: null, status: null, page: 1 });
    expect(parseFeedFilter({ repo: "   " }).repo).toBeNull();
  });

  it("matches the status slug case-insensitively", () => {
    expect(parseFeedFilter({ status: "Would-Claim" }).status?.status).toBe("eligible");
  });
});

describe("feedHref", () => {
  it("links to the bare dashboard when nothing is filtered", () => {
    expect(feedHref({})).toBe("/");
    expect(feedHref({ repo: null, status: null, page: 1 })).toBe("/");
  });

  it("encodes the repo and keeps every filter", () => {
    expect(feedHref({ repo: "acme/widgets" })).toBe("/?repo=acme%2Fwidgets");
    expect(feedHref({ status: "skipped" })).toBe("/?status=skipped");
    expect(feedHref({ repo: "acme/widgets", status: "emailed", page: 3 })).toBe(
      "/?repo=acme%2Fwidgets&status=emailed&page=3",
    );
  });

  it("leaves page 1 out of the URL", () => {
    expect(feedHref({ status: "skipped", page: 1 })).toBe("/?status=skipped");
  });

  it("round-trips through parseFeedFilter", () => {
    const href = feedHref({ repo: "acme/widgets", status: "would-claim", page: 7 });
    const params = Object.fromEntries(new URL(href, "http://x").searchParams);
    expect(parseFeedFilter(params)).toMatchObject({ repo: "acme/widgets", status: { slug: "would-claim" }, page: 7 });
  });
});

describe("pageCount", () => {
  it("rounds up, with at least one page", () => {
    expect(pageCount(0)).toBe(1);
    expect(pageCount(1)).toBe(1);
    expect(pageCount(FEED_PAGE_SIZE)).toBe(1);
    expect(pageCount(FEED_PAGE_SIZE + 1)).toBe(2);
    expect(pageCount(581)).toBe(Math.ceil(581 / FEED_PAGE_SIZE));
  });
});

describe("pageNumbers", () => {
  it("lists every page when there are only a few", () => {
    expect(pageNumbers(1, 1)).toEqual([1]);
    expect(pageNumbers(2, 3)).toEqual([1, 2, 3]);
    expect(pageNumbers(3, 5)).toEqual([1, 2, 3, 4, 5]);
  });

  it("shows the ends and the current page's neighbours, with gaps between", () => {
    expect(pageNumbers(6, 24)).toEqual([1, "gap", 5, 6, 7, "gap", 24]);
  });

  it("shows a single hidden page instead of a gap", () => {
    expect(pageNumbers(4, 24)).toEqual([1, 2, 3, 4, 5, "gap", 24]);
    expect(pageNumbers(21, 24)).toEqual([1, "gap", 20, 21, 22, 23, 24]);
  });

  it("handles the first and last page", () => {
    expect(pageNumbers(1, 24)).toEqual([1, 2, "gap", 24]);
    expect(pageNumbers(24, 24)).toEqual([1, "gap", 23, 24]);
  });

  it("copes with a page past the end and with no pages", () => {
    expect(pageNumbers(50, 24)).toEqual([1, "gap", 24]);
    expect(pageNumbers(1, 0)).toEqual([]);
  });
});

describe("countIssues", () => {
  const rows: IssueCountRow[] = [
    { repoId: 1, status: "skipped", n: 10 },
    { repoId: 1, status: "notified", n: 3 },
    { repoId: 2, status: "skipped", n: 5 },
    { repoId: 2, status: "eligible", n: 1 },
  ];

  it("counts everything with no filter", () => {
    expect(countIssues(rows)).toBe(19);
  });

  it("counts one repo, one status, or both", () => {
    expect(countIssues(rows, { repoId: 1 })).toBe(13);
    expect(countIssues(rows, { status: "skipped" })).toBe(15);
    expect(countIssues(rows, { repoId: 2, status: "skipped" })).toBe(5);
    expect(countIssues(rows, { repoId: 2, status: "notified" })).toBe(0);
  });

  it("treats null like no filter", () => {
    expect(countIssues(rows, { repoId: null, status: null })).toBe(19);
  });
});

describe("STATUS_TABS", () => {
  it("has unique slugs and one tab per status", () => {
    expect(new Set(STATUS_TABS.map((t) => t.slug)).size).toBe(STATUS_TABS.length);
    expect(new Set(STATUS_TABS.map((t) => t.status)).size).toBe(STATUS_TABS.length);
  });
});
