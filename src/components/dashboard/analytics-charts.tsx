'use client'

import { RiMoneyDollarCircleLine, RiRobot2Line, RiTimerLine } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { formatCurrency } from '@/lib/currency'
import {
  hasDealsData,
  hasResponseData,
  num,
  type DashboardAnalytics,
} from '@/lib/dashboard/analytics'
import { bucketDate } from '@/lib/dashboard/overview'
import { BoardCard } from './board-card'
import { AXIS_TICK, ChartTooltip, LegendDot } from './chart-tooltip'
import { EmptyState } from './empty-state'
import { useFormatDuration } from './use-format-duration'
import { Stat } from './stat'

function useBucketLabel(unit: 'hour' | 'day' | undefined, days: number) {
  const format = useFormatter()
  return (t: string) => {
    const d = bucketDate(t)
    if (unit === 'hour') return format.dateTime(d, { hour: 'numeric' })
    return format.dateTime(d, days <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' })
  }
}

/** Round an axis value to a single unit so tick labels stay short ("6 d", not "6 d 6 h"). */
function coarseMinutes(m: number): number {
  if (m >= 1440) return Math.round(m / 1440) * 1440
  if (m >= 60) return Math.round(m / 60) * 60
  return Math.round(m)
}

const CHART_HEIGHT = 'h-[220px]'

export function ResponseTimeCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.response')
  const formatDuration = useFormatDuration()
  const label = useBucketLabel(data?.unit, data?.days ?? 7)
  const firstLabel = t('firstResponse')
  const medianLabel = t('median')

  const response = data?.response
  const rows = (response?.series ?? []).map((p) => ({
    label: label(p.t),
    [firstLabel]: p.firstResponse == null ? null : Math.round(num(p.firstResponse) * 10) / 10,
    [medianLabel]: p.median == null ? null : Math.round(num(p.median) * 10) / 10,
  }))

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <LegendDot color="var(--color-bchart-1)" label={firstLabel} />
          <LegendDot color="var(--color-bchart-5)" label={medianLabel} />
        </div>
      }
    >
      {!data ? (
        <Skeleton className={`${CHART_HEIGHT} w-full`} />
      ) : !response || !hasResponseData(response) ? (
        <EmptyState icon={RiTimerLine} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <>
          <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2">
            <Stat
              label={firstLabel}
              value={response.firstResponse == null ? t('none') : formatDuration(num(response.firstResponse))}
            />
            <Stat
              label={medianLabel}
              value={response.median == null ? t('none') : formatDuration(num(response.median))}
            />
          </dl>
          <div className={`${CHART_HEIGHT} min-h-0 flex-1`} role="img" aria-label={t('title')}>
            <ResponsiveContainer width="100%" height="100%" minHeight={200}>
              <LineChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-chart-track)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} tick={AXIS_TICK} minTickGap={16} />
                <YAxis
                  width={52}
                  tickLine={false}
                  axisLine={false}
                  tick={AXIS_TICK}
                  tickFormatter={(v) => formatDuration(coarseMinutes(Number(v)))}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--color-chart-cursor)' }}
                  content={<ChartTooltip format={(v) => formatDuration(v)} />}
                />
                <Line type="monotone" dataKey={firstLabel} stroke="var(--color-bchart-1)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
                <Line type="monotone" dataKey={medianLabel} stroke="var(--color-bchart-5)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </BoardCard>
  )
}

export function DealsValueCard({ data, currency }: { data: DashboardAnalytics | null; currency: string }) {
  const t = useTranslations('Dashboard.analytics.deals')
  const format = useFormatter()
  const label = useBucketLabel(data?.unit, data?.days ?? 7)
  const wonLabel = t('won')
  const lostLabel = t('lost')

  const deals = data?.deals
  const rows = (deals?.series ?? []).map((p) => ({
    label: label(p.t),
    [wonLabel]: num(p.wonValue),
    [lostLabel]: num(p.lostValue),
  }))
  const wonTotal = (deals?.series ?? []).reduce((sum, p) => sum + num(p.wonValue), 0)
  const lostTotal = num(deals?.lostValue)
  const compact = (v: number) => format.number(v, { notation: 'compact', maximumFractionDigits: 1 })

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <LegendDot color="var(--color-bchart-7)" label={wonLabel} />
          <LegendDot color="var(--color-bchart-3)" label={lostLabel} />
        </div>
      }
    >
      {!data ? (
        <Skeleton className={`${CHART_HEIGHT} w-full`} />
      ) : !deals || !hasDealsData(deals) ? (
        <EmptyState icon={RiMoneyDollarCircleLine} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <>
          <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2">
            <Stat label={t('wonTotal')} value={formatCurrency(wonTotal, currency)} swatch="var(--color-bchart-7)" />
            <Stat label={t('lostTotal')} value={formatCurrency(lostTotal, currency)} swatch="var(--color-bchart-3)" />
          </dl>
          <div className={`${CHART_HEIGHT} min-h-0 flex-1`} role="img" aria-label={t('title')}>
            <ResponsiveContainer width="100%" height="100%" minHeight={200}>
              <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-chart-track)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} tick={AXIS_TICK} minTickGap={16} />
                <YAxis width={44} tickLine={false} axisLine={false} tick={AXIS_TICK} tickFormatter={compact} />
                <Tooltip
                  cursor={{ fill: 'var(--color-chart-track)', opacity: 0.5 }}
                  content={<ChartTooltip format={(v) => formatCurrency(v, currency)} />}
                />
                <Bar dataKey={wonLabel} fill="var(--color-bchart-7)" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                <Bar dataKey={lostLabel} fill="var(--color-bchart-3)" maxBarSize={22} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </BoardCard>
  )
}

export function AiUsageCard({ data }: { data: DashboardAnalytics | null }) {
  const t = useTranslations('Dashboard.analytics.ai')
  const format = useFormatter()
  const label = useBucketLabel(data?.unit, data?.days ?? 7)
  const tokensLabel = t('tokens')
  const compact = (v: number) => format.number(v, { notation: 'compact', maximumFractionDigits: 1 })

  const ai = data?.ai
  const rows = (ai?.series ?? []).map((p) => ({ label: label(p.t), [tokensLabel]: num(p.tokens) }))

  return (
    <BoardCard className="h-full" title={t('title')} description={t('description')}>
      {!data ? (
        <Skeleton className={`${CHART_HEIGHT} w-full`} />
      ) : !ai || ai.calls === 0 ? (
        <EmptyState icon={RiRobot2Line} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <>
          <dl className="mb-3 grid grid-cols-3 gap-x-4 gap-y-2">
            <Stat label={tokensLabel} value={compact(num(ai.tokens))} />
            <Stat label={t('autoReplies')} value={format.number(num(ai.autoReplies))} />
            <Stat label={t('drafts')} value={format.number(num(ai.drafts))} />
          </dl>
          <div className="h-[150px] min-h-0" role="img" aria-label={t('title')}>
            <ResponsiveContainer width="100%" height="100%" minHeight={140}>
              <AreaChart data={rows} margin={{ top: 4, right: 8, bottom: 0, left: 0 }}>
                <CartesianGrid vertical={false} stroke="var(--color-chart-track)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} tick={AXIS_TICK} minTickGap={16} />
                <YAxis width={40} tickLine={false} axisLine={false} tick={AXIS_TICK} tickFormatter={compact} />
                <Tooltip
                  cursor={{ stroke: 'var(--color-chart-cursor)' }}
                  content={<ChartTooltip format={(v) => format.number(v)} />}
                />
                <Area type="monotone" dataKey={tokensLabel} stroke="var(--color-chart-5-active)" strokeWidth={2} fill="var(--color-bchart-5)" fillOpacity={0.25} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          {ai.byModel.length ? (
            <ul className="mt-3 divide-y divide-separator-border">
              {ai.byModel.map((m) => (
                <li key={m.model} className="flex items-center justify-between gap-3 py-2 text-body-2-regular">
                  <span className="min-w-0 truncate text-text-primary">{m.model}</span>
                  <span className="shrink-0 text-text-secondary tabular-nums">
                    {t('modelUsage', { calls: format.number(num(m.calls)), tokens: compact(num(m.tokens)) })}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </>
      )}
    </BoardCard>
  )
}
