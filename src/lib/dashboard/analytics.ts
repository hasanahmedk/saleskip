import type { SupabaseClient } from '@supabase/supabase-js'

import type { OverviewRange } from './overview'

export interface ResponsePoint {
  t: string
  /** Median minutes to the next human reply, for customer messages asked in the bucket. */
  median: number | null
  /** Median minutes to the first reply (human or AI) of conversations that began in the bucket. */
  firstResponse: number | null
  replies: number
}

export interface AnalyticsResponse {
  series: ResponsePoint[]
  median: number | null
  medianPrevious: number | null
  firstResponse: number | null
  firstResponsePrevious: number | null
}

export interface AssigneeLoad {
  userId: string
  name: string | null
  open: number
  pending: number
}

export interface AnalyticsStatus {
  open: number
  pending: number
  closed: number
  unassigned: number
  assignees: AssigneeLoad[]
}

/** [weekday (0 = Monday), hour (0-23), inbound message count] */
export type HeatmapCell = [number, number, number]

export interface DealsPoint {
  t: string
  won: number
  lost: number
  wonValue: number
  lostValue: number
}

export interface AnalyticsDeals {
  series: DealsPoint[]
  wonValuePrevious: number
  lostValue: number
  lostValuePrevious: number
}

export interface BroadcastSummary {
  id: string
  name: string
  at: string
  recipients: number
  delivered: number
  read: number
  replied: number
  failed: number
}

export interface AnalyticsBroadcasts {
  count: number
  recipients: number
  sent: number
  delivered: number
  read: number
  replied: number
  failed: number
  recent: BroadcastSummary[]
}

export interface TemplateStat {
  name: string
  sent: number
  delivered: number
  read: number
  failed: number
}

export interface AnalyticsContacts {
  series: { t: string; n: number }[]
  total: number
  previous: number
}

export interface AnalyticsAi {
  series: { t: string; calls: number; tokens: number }[]
  calls: number
  tokens: number
  tokensPrevious: number
  autoReplies: number
  drafts: number
  byModel: { model: string; calls: number; tokens: number }[]
}

export interface DashboardAnalytics {
  generatedAt: string
  timeZone: string
  days: OverviewRange
  unit: 'hour' | 'day'
  response: AnalyticsResponse
  status: AnalyticsStatus
  heatmap: { cells: HeatmapCell[] }
  deals: AnalyticsDeals
  broadcasts: AnalyticsBroadcasts
  templates: TemplateStat[]
  contacts: AnalyticsContacts
  /** null unless the caller is an admin/owner (AI spend is billing-class). */
  ai: AnalyticsAi | null
}

export async function loadAnalytics(
  db: SupabaseClient,
  days: OverviewRange,
  timeZone: string,
): Promise<DashboardAnalytics> {
  const { data, error } = await db.rpc('dashboard_analytics', { p_days: days, p_tz: timeZone })
  if (error) throw error
  return data as DashboardAnalytics
}

/** Postgres numeric comes back as a JSON number or string depending on the path; normalise. */
export function num(value: unknown): number {
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

export interface Heatmap {
  /** rows[weekday][hour] */
  rows: number[][]
  max: number
  total: number
}

export function buildHeatmap(cells: HeatmapCell[]): Heatmap {
  const rows = Array.from({ length: 7 }, () => new Array<number>(24).fill(0))
  let max = 0
  let total = 0
  for (const [day, hour, count] of cells) {
    if (day < 0 || day > 6 || hour < 0 || hour > 23) continue
    rows[day][hour] += count
    total += count
    if (rows[day][hour] > max) max = rows[day][hour]
  }
  return { rows, max, total }
}

/** 0 (empty) to 4 (busiest) intensity step for a heatmap cell. */
export function heatLevel(count: number, max: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || max <= 0) return 0
  const r = count / max
  if (r > 0.75) return 4
  if (r > 0.5) return 3
  if (r > 0.25) return 2
  return 1
}

export function busiestCell(heatmap: Heatmap): { day: number; hour: number; count: number } | null {
  let best: { day: number; hour: number; count: number } | null = null
  heatmap.rows.forEach((row, day) =>
    row.forEach((count, hour) => {
      if (count > 0 && (!best || count > best.count)) best = { day, hour, count }
    }),
  )
  return best
}

export interface FunnelStep {
  key: 'sent' | 'delivered' | 'read' | 'replied'
  count: number
  /** Share of the previous step (the first step is 100% of itself). */
  rateOfPrevious: number | null
  /** Share of the first step, 0-1, used for bar width. */
  share: number
}

/**
 * Sent -> delivered -> read -> replied. Counts are clamped so a later stage is
 * never larger than the one before it (webhook counters can race).
 */
export function broadcastFunnel(b: Pick<AnalyticsBroadcasts, 'sent' | 'delivered' | 'read' | 'replied'>): FunnelStep[] {
  const raw: [FunnelStep['key'], number][] = [
    ['sent', b.sent],
    ['delivered', b.delivered],
    ['read', b.read],
    ['replied', b.replied],
  ]
  const steps: FunnelStep[] = []
  let previous: number | null = null
  const first = Math.max(0, num(b.sent))
  for (const [key, value] of raw) {
    const count: number = previous == null ? Math.max(0, num(value)) : Math.min(previous, Math.max(0, num(value)))
    steps.push({
      key,
      count,
      rateOfPrevious: previous == null ? (count > 0 ? 1 : null) : previous > 0 ? count / previous : null,
      share: first > 0 ? count / first : 0,
    })
    previous = count
  }
  return steps
}

export function rate(part: number, whole: number): number | null {
  return whole > 0 ? part / whole : null
}

export interface TemplateRow extends TemplateStat {
  deliveryRate: number | null
  readRate: number | null
  failureRate: number | null
}

export function templateRows(templates: TemplateStat[]): TemplateRow[] {
  return templates.map((tpl) => ({
    ...tpl,
    deliveryRate: rate(tpl.delivered, tpl.sent),
    readRate: rate(tpl.read, tpl.delivered),
    failureRate: rate(tpl.failed, tpl.sent),
  }))
}

export interface StatusSegment {
  key: 'open' | 'pending' | 'closed'
  count: number
  share: number
}

export function statusSegments(status: Pick<AnalyticsStatus, 'open' | 'pending' | 'closed'>): StatusSegment[] {
  const total = status.open + status.pending + status.closed
  return (['open', 'pending', 'closed'] as const).map((key) => ({
    key,
    count: status[key],
    share: total > 0 ? status[key] / total : 0,
  }))
}

export function hasResponseData(response: AnalyticsResponse): boolean {
  return response.series.some((p) => p.median != null || p.firstResponse != null)
}

export function hasDealsData(deals: AnalyticsDeals): boolean {
  return deals.series.some((p) => p.won + p.lost > 0)
}
