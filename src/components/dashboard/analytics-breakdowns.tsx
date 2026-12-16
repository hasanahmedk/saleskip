'use client'

import Link from 'next/link'
import { RiBroadcastLine, RiChat1Line, RiFileList3Line, RiGridLine } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import {
  broadcastFunnel,
  buildHeatmap,
  busiestCell,
  heatLevel,
  num,
  rate,
  statusSegments,
  templateRows,
  type DashboardAnalytics,
} from '@/lib/dashboard/analytics'
import { Stat } from './stat'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import { LegendDot } from './chart-tooltip'
import { EmptyState } from './empty-state'

const STATUS_COLOR = {
  open: 'var(--color-bchart-1)',
  pending: 'var(--color-bchart-8)',
  closed: 'var(--color-bchart-6)',
} as const

export function ConversationStatusCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.status')
  const format = useFormatter()
  const status = data?.status
  const total = status ? status.open + status.pending + status.closed : 0
  const segments = status ? statusSegments(status) : []
  const assignees = status?.assignees ?? []
  const maxLoad = Math.max(1, ...assignees.map((a) => a.open + a.pending), status?.unassigned ?? 0)

  return (
    <BoardCard className="h-full" title={t('title')} description={t('description')}>
      {!data ? (
        <Skeleton className="h-[220px] w-full" />
      ) : total === 0 ? (
        <EmptyState icon={RiChat1Line} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <div className="flex flex-col gap-5">
          <div>
            <p className="text-title-1-medium text-text-primary tabular-nums">{format.number(total)}</p>
            <div
              className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-border-button-default"
              role="img"
              aria-label={segments.map((s) => `${t(s.key)} ${s.count}`).join(', ')}
            >
              {segments.map((s) =>
                s.count > 0 ? (
                  <div key={s.key} style={{ width: `${s.share * 100}%`, background: STATUS_COLOR[s.key] }} />
                ) : null,
              )}
            </div>
            <ul className="mt-3 grid grid-cols-3 gap-2">
              {segments.map((s) => (
                <li key={s.key} className="min-w-0">
                  <LegendDot color={STATUS_COLOR[s.key]} label={t(s.key)} />
                  <p className="text-body-medium text-text-primary tabular-nums">
                    {format.number(s.count)}
                    <span className="ms-1.5 text-body-2-regular text-text-tertiary">
                      {format.number(s.share, { style: 'percent', maximumFractionDigits: 0 })}
                    </span>
                  </p>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="mb-2 text-body-2-medium text-text-secondary">{t('workload')}</h3>
            {assignees.length === 0 && !status?.unassigned ? (
              <p className="text-body-2-regular text-text-tertiary">{t('noWorkload')}</p>
            ) : (
              <ul className="flex flex-col gap-2.5">
                {assignees.slice(0, 5).map((a) => (
                  <WorkloadRow
                    key={a.userId}
                    name={a.name?.trim() || t('teammate')}
                    open={a.open}
                    pending={a.pending}
                    max={maxLoad}
                  />
                ))}
                {status && status.unassigned > 0 ? (
                  <WorkloadRow name={t('unassigned')} open={status.unassigned} pending={0} max={maxLoad} muted />
                ) : null}
              </ul>
            )}
          </div>
        </div>
      )}
    </BoardCard>
  )
}

function WorkloadRow({
  name,
  open,
  pending,
  max,
  muted,
}: {
  name: string
  open: number
  pending: number
  max: number
  muted?: boolean
}) {
  const format = useFormatter()
  return (
    <li className="flex items-center gap-3">
      <span className={cx('w-24 shrink-0 truncate text-body-2-regular sm:w-32', muted ? 'text-text-tertiary' : 'text-text-primary')}>
        {name}
      </span>
      <div className="flex h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-border-button-default">
        <div style={{ width: `${(open / max) * 100}%`, background: STATUS_COLOR.open }} />
        <div style={{ width: `${(pending / max) * 100}%`, background: STATUS_COLOR.pending }} />
      </div>
      <span className="w-8 shrink-0 text-end text-body-2-medium text-text-primary tabular-nums">
        {format.number(open + pending)}
      </span>
    </li>
  )
}

const LEVEL_BG = [
  'var(--color-background-tertiary-default)',
  'color-mix(in oklab, var(--color-bchart-1) 25%, transparent)',
  'color-mix(in oklab, var(--color-bchart-1) 50%, transparent)',
  'color-mix(in oklab, var(--color-bchart-1) 75%, transparent)',
  'var(--color-bchart-1)',
] as const

export function ActivityHeatmapCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.heatmap')
  const format = useFormatter()
  const heatmap = data ? buildHeatmap(data.heatmap.cells) : null
  const peak = heatmap ? busiestCell(heatmap) : null
  const dayName = (day: number, style: 'short' | 'long' = 'short') =>
    format.dateTime(new Date(2024, 0, 1 + day), { weekday: style })
  const hourName = (hour: number) => format.dateTime(new Date(2024, 0, 1, hour), { hour: 'numeric' })

  return (
    <BoardCard className="h-full" title={t('title')} description={t('description')}>
      {!data || !heatmap ? (
        <Skeleton className="h-[220px] w-full" />
      ) : heatmap.total === 0 ? (
        <EmptyState icon={RiGridLine} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <div className="flex flex-col gap-3">
          <dl className="flex flex-wrap gap-x-8 gap-y-2">
            <Stat label={t('busiest')} value={peak ? `${dayName(peak.day, 'long')}, ${hourName(peak.hour)}` : t('none')} />
            <Stat label={t('total')} value={format.number(heatmap.total)} />
          </dl>
          <div className="flex gap-2" role="img" aria-label={t('title')}>
            <div className="flex shrink-0 flex-col gap-0.5 pt-4">
              {heatmap.rows.map((_, day) => (
                <span key={day} className="flex h-5 items-center text-caption-1-medium text-text-tertiary sm:h-6">
                  {dayName(day)}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="grid h-4 grid-cols-24 gap-0.5 text-caption-1-medium text-text-tertiary">
                {Array.from({ length: 24 }).map((_, hour) => (
                  <span key={hour} className="overflow-visible whitespace-nowrap">
                    {hour % 6 === 0 ? hourName(hour) : ''}
                  </span>
                ))}
              </div>
              <div className="mt-0.5 flex flex-col gap-0.5">
                {heatmap.rows.map((row, day) => (
                  <div key={day} className="grid grid-cols-24 gap-0.5">
                    {row.map((count, hour) => (
                      <span
                        key={hour}
                        title={`${dayName(day, 'long')} ${hourName(hour)}: ${count}`}
                        className="h-5 rounded-[3px] sm:h-6"
                        style={{ background: LEVEL_BG[heatLevel(count, heatmap.max)] }}
                      />
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-end gap-1.5 text-caption-1-medium text-text-tertiary">
            {t('less')}
            {LEVEL_BG.map((bg) => (
              <span key={bg} className="size-3 rounded-[3px]" style={{ background: bg }} aria-hidden />
            ))}
            {t('more')}
          </div>
        </div>
      )}
    </BoardCard>
  )
}

const FUNNEL_COLORS = {
  sent: 'var(--color-bchart-6)',
  delivered: 'var(--color-bchart-4)',
  read: 'var(--color-bchart-1)',
  replied: 'var(--color-bchart-7)',
} as const

export function BroadcastFunnelCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.broadcasts')
  const format = useFormatter()
  const percent = (v: number | null) =>
    v == null ? t('none') : format.number(v, { style: 'percent', maximumFractionDigits: 0 })
  const b = data?.broadcasts
  const steps = b ? broadcastFunnel(b) : []
  const failureRate = b ? rate(num(b.failed), num(b.recipients)) : null

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <Link href="/broadcasts" className={GHOST_LINK_CLASS}>
          {t('link')}
        </Link>
      }
    >
      {!data || !b ? (
        <Skeleton className="h-[220px] w-full" />
      ) : num(b.count) === 0 ? (
        <EmptyState icon={RiBroadcastLine} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <div className="flex flex-col gap-4">
          <ul className="flex flex-col gap-3">
            {steps.map((s) => (
              <li key={s.key}>
                <div className="flex items-baseline justify-between gap-3 text-body-2-regular">
                  <span className="text-text-primary">{t(s.key)}</span>
                  <span className="text-text-secondary tabular-nums">
                    {format.number(s.count)}
                    {s.key !== 'sent' ? (
                      <span className="ms-2 text-body-2-medium text-text-primary">{percent(s.rateOfPrevious)}</span>
                    ) : null}
                  </span>
                </div>
                <div className="mt-1 h-2.5 w-full overflow-hidden rounded-full bg-border-button-default">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${Math.max(s.share * 100, s.count > 0 ? 1.5 : 0)}%`, background: FUNNEL_COLORS[s.key] }}
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="flex items-center justify-between rounded-2lg bg-background-inner-default px-3 py-2 text-body-2-regular text-text-secondary">
            <span>{t('failed')}</span>
            <span className={cx('text-body-2-medium tabular-nums', num(b.failed) > 0 ? 'text-status-rose-text' : 'text-text-primary')}>
              {format.number(num(b.failed))}
              <span className="ms-2 text-text-tertiary">{percent(failureRate)}</span>
            </span>
          </p>
        </div>
      )}
    </BoardCard>
  )
}

export function TemplatePerformanceCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.templates')
  const format = useFormatter()
  const percent = (v: number | null) =>
    v == null ? t('none') : format.number(v, { style: 'percent', maximumFractionDigits: 0 })
  const rows = data ? templateRows(data.templates) : []

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <Link href="/settings?tab=templates" className={GHOST_LINK_CLASS}>
          {t('link')}
        </Link>
      }
    >
      {!data ? (
        <Skeleton className="h-[220px] w-full" />
      ) : rows.length === 0 ? (
        <EmptyState icon={RiFileList3Line} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[420px] text-start text-body-2-regular">
            <thead>
              <tr className="text-text-tertiary">
                <th className="py-2 pe-3 text-start text-body-2-medium font-normal">{t('template')}</th>
                <th className="px-2 py-2 text-end text-body-2-medium font-normal">{t('sent')}</th>
                <th className="px-2 py-2 text-end text-body-2-medium font-normal">{t('delivered')}</th>
                <th className="px-2 py-2 text-end text-body-2-medium font-normal">{t('read')}</th>
                <th className="py-2 ps-2 text-end text-body-2-medium font-normal">{t('failed')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-separator-border">
              {rows.map((r) => (
                <tr key={r.name}>
                  <td className="max-w-40 truncate py-2.5 pe-3 text-text-primary">{r.name}</td>
                  <td className="px-2 py-2.5 text-end tabular-nums text-text-primary">{format.number(r.sent)}</td>
                  <td className="px-2 py-2.5 text-end tabular-nums text-text-secondary">{percent(r.deliveryRate)}</td>
                  <td className="px-2 py-2.5 text-end tabular-nums text-text-secondary">{percent(r.readRate)}</td>
                  <td
                    className={cx(
                      'py-2.5 ps-2 text-end tabular-nums',
                      (r.failureRate ?? 0) >= 0.1 ? 'text-status-rose-text' : 'text-text-secondary',
                    )}
                  >
                    {percent(r.failureRate)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </BoardCard>
  )
}
