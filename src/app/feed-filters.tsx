"use client";

import Link, { useLinkStatus } from "next/link";
import type { ReactNode } from "react";

/** One choice in a filter row. The server works out counts and hrefs, so both filters stay in the URL. */
export interface FilterItem {
  key: string;
  label: string;
  count: number;
  href: string;
  active: boolean;
  /** Quieter styling, e.g. for a disabled repo whose history is still kept. */
  muted?: boolean;
}

/** Pill-shaped choices (the repo filter). */
export function FilterChips({ label, items }: { label: string; items: FilterItem[] }) {
  return (
    <nav aria-label={label} className="mb-3">
      <ul className="flex flex-wrap gap-1.5">
        {items.map((item) => {
          const colors = item.active
            ? "border-neutral-900 bg-neutral-900 text-white dark:border-neutral-100 dark:bg-neutral-100 dark:text-neutral-900"
            : `border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900 ${
                item.muted ? "text-neutral-400 dark:text-neutral-500" : "text-neutral-700 dark:text-neutral-300"
              }`;
          return (
            <li key={item.key}>
              <Link
                href={item.href}
                scroll={false}
                aria-current={item.active ? "true" : undefined}
                title={item.muted ? `${item.label} (disabled)` : undefined}
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${colors}`}
              >
                <ItemContent label={item.label} count={item.count} />
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Underlined tabs that head the issue list (the status filter). */
export function FilterTabs({ label, items }: { label: string; items: FilterItem[] }) {
  return (
    <nav aria-label={label} className="mb-3 border-b border-neutral-200 dark:border-neutral-800">
      {/* -mb-px lays the active tab's underline over the row's bottom border. */}
      <ul className="-mb-px flex gap-5 overflow-x-auto">
        {items.map((item) => (
          <li key={item.key} className="shrink-0">
            <Link
              href={item.href}
              scroll={false}
              aria-current={item.active ? "true" : undefined}
              className={`inline-flex border-b-2 pb-2 text-sm font-medium ${
                item.active
                  ? "border-neutral-900 text-neutral-900 dark:border-neutral-100 dark:text-neutral-100"
                  : "border-transparent text-neutral-500 hover:border-neutral-300 hover:text-neutral-800 dark:hover:border-neutral-600 dark:hover:text-neutral-200"
              }`}
            >
              <ItemContent label={item.label} count={item.count} />
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export type PagerItem = { kind: "page"; page: number; href: string; active: boolean } | { kind: "gap"; key: string };

/**
 * Previous / numbered pages / Next under the issue list. The hrefs end in #issues,
 * so moving to another page scrolls back up to the top of the list.
 */
export function FeedPager({
  summary,
  previousHref,
  nextHref,
  items,
}: {
  /** e.g. "Showing 26–50 of 581". */
  summary: string;
  previousHref: string | null;
  nextHref: string | null;
  items: PagerItem[];
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
      <p className="text-xs text-neutral-500 tabular-nums">{summary}</p>
      <nav aria-label="Pages">
        <ul className="flex flex-wrap items-center gap-1 text-sm">
          <li>
            <StepLink href={previousHref}>Previous</StepLink>
          </li>
          {items.map((item) =>
            item.kind === "gap" ? (
              <li key={item.key} aria-hidden className="px-1 text-neutral-400">
                …
              </li>
            ) : (
              <li key={item.page}>
                <Link
                  href={item.href}
                  aria-current={item.active ? "page" : undefined}
                  aria-label={`Page ${item.page}`}
                  className={`inline-flex min-w-8 justify-center rounded-md px-2 py-1 tabular-nums ${
                    item.active
                      ? "bg-neutral-900 font-medium text-white dark:bg-neutral-100 dark:text-neutral-900"
                      : "text-neutral-600 hover:bg-neutral-100 dark:text-neutral-400 dark:hover:bg-neutral-900"
                  }`}
                >
                  <Pulse>{item.page}</Pulse>
                </Link>
              </li>
            ),
          )}
          <li>
            <StepLink href={nextHref}>Next</StepLink>
          </li>
        </ul>
      </nav>
    </div>
  );
}

/** Previous/Next; shown greyed out (not as a link) on the first/last page so the pager doesn't jump around. */
function StepLink({ href, children }: { href: string | null; children: string }) {
  const base = "inline-flex rounded-md border px-2.5 py-1 font-medium";
  if (!href) {
    return (
      <span
        aria-disabled="true"
        className={`${base} cursor-default border-neutral-200 text-neutral-300 dark:border-neutral-800 dark:text-neutral-600`}
      >
        {children}
      </span>
    );
  }
  return (
    <Link
      href={href}
      className={`${base} border-neutral-300 hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-900`}
    >
      <Pulse>{children}</Pulse>
    </Link>
  );
}

/** Label and count of a filter choice. */
function ItemContent({ label, count }: { label: string; count: number }) {
  return (
    <Pulse className="inline-flex items-center gap-1.5">
      <span className="max-w-56 truncate">{label}</span>
      <span className="tabular-nums opacity-60">{count}</span>
    </Pulse>
  );
}

/** Pulses while the enclosing link's navigation is pending (opacity only, so nothing shifts). */
function Pulse({ className = "", children }: { className?: string; children: ReactNode }) {
  const { pending } = useLinkStatus();
  return <span className={`${className} ${pending ? "animate-pulse" : ""}`}>{children}</span>;
}
