import type { Deal } from "@/types";

/** An open deal untouched for this long is "stale". */
export const STALE_DAYS = 14;
/** A close date within this many days counts as "closing soon". */
export const CLOSING_SOON_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

export interface PipelinePosture {
  /** Deals that are neither won nor lost. */
  open: number;
  openValue: number;
  /** Open deals not updated for STALE_DAYS. */
  stale: number;
  /** Open deals with an expected close date in the next CLOSING_SOON_DAYS. */
  closingSoon: number;
}

/**
 * Numbers for the Pipelines posture block. `open` deliberately excludes
 * won deals, which keeps it distinct from the "Total deals" card below.
 */
export function summarizePipeline(
  deals: Deal[],
  now: number = Date.now(),
): PipelinePosture {
  let open = 0;
  let openValue = 0;
  let stale = 0;
  let closingSoon = 0;
  for (const d of deals) {
    if (d.status === "won" || d.status === "lost") continue;
    open++;
    openValue += Number(d.value) || 0;

    const touched = new Date(d.updated_at ?? d.created_at).getTime();
    if (Number.isFinite(touched) && now - touched > STALE_DAYS * DAY_MS) stale++;

    if (d.expected_close_date) {
      const due = new Date(d.expected_close_date).getTime();
      if (
        Number.isFinite(due) &&
        due >= now - DAY_MS &&
        due - now <= CLOSING_SOON_DAYS * DAY_MS
      ) {
        closingSoon++;
      }
    }
  }
  return { open, openValue, stale, closingSoon };
}
