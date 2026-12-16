'use client'

import { useState } from 'react'
import { RiChat1Line } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

import { SegmentedControl, SegmentedControlItem } from '@/components/boardui/base/segmented-control/segmented-control'
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import {
  bucketDate,
  busiestBucket,
  busiestHours,
  type DashboardOverview,
} from '@/lib/dashboard/overview'
import { EmptyState } from './empty-state'
import { BoardCard } from './board-card'

type View = 'time' | 'hours'

export function MessageVolumeCard({ data }: { data: DashboardOverview | null }) {
  const t = useTranslations('Dashboard.overview.volume')
  const format = useFormatter()
  const [view, setView] = useState<View>('time')

  const hourLabel = (hour: number) =>
    format.dateTime(new Date(2000, 0, 1, hour), { hour: 'numeric' })

  const incomingLabel = t('incoming')
  const outgoingLabel = t('outgoing')
  const averageLabel = t('averageIncoming')

  const series = data?.volume.series ?? []
  const byHour = data?.unit === 'hour'
  const totalIn = series.reduce((sum, p) => sum + p.incoming, 0)
  const totalOut = series.reduce((sum, p) => sum + p.outgoing, 0)
  const busiest = busiestBucket(series)
  const peakHours = busiestHours(data?.volume.hourly ?? [])
  const days = data?.days ?? 1

  const timeData = series.map((p) => {
    const d = bucketDate(p.t)
    return {
      label: byHour
        ? hourLabel(d.getHours())
        : format.dateTime(d, days <= 7 ? { weekday: 'short' } : { day: 'numeric', month: 'short' }),
      [incomingLabel]: p.incoming,
      [outgoingLabel]: p.outgoing,
    }
  })

  const hoursData = (data?.volume.hourly ?? []).map((count, hour) => ({
    label: hourLabel(hour),
    [averageLabel]: Math.round((count / days) * 10) / 10,
  }))

  const busiestLabel = busiest
    ? byHour
      ? hourLabel(bucketDate(busiest.t).getHours())
      : format.dateTime(bucketDate(busiest.t), { weekday: 'short', day: 'numeric', month: 'short' })
    : t('none')

  const tick = { fontSize: 12, fill: 'var(--color-text-tertiary)' }

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={view === 'time' ? t('description') : t('hoursDescription')}
      action={
        <SegmentedControl
          aria-label={t('title')}
          selectedKeys={[view]}
          onSelectionChange={(keys) => {
            const next = [...keys][0]
            if (next != null) setView(String(next) as View)
          }}
        >
          <SegmentedControlItem id="time">{byHour ? t('byHour') : t('byDay')}</SegmentedControlItem>
          <SegmentedControlItem id="hours">{t('busiestHours')}</SegmentedControlItem>
        </SegmentedControl>
      }
      bodyClassName="gap-4"
    >
      {!data ? (
        <Skeleton className="h-[260px] w-full" />
      ) : totalIn + totalOut === 0 ? (
        <EmptyState icon={RiChat1Line} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:flex sm:flex-wrap">
            {view === 'time' ? (
              <>
                <Stat label={incomingLabel} value={format.number(totalIn)} swatch="var(--color-bchart-1)" />
                <Stat label={outgoingLabel} value={format.number(totalOut)} swatch="var(--color-bchart-5)" />
                <Stat
                  label={byHour ? t('perHour') : t('perDay')}
                  value={format.number(totalIn / Math.max(1, series.length), { maximumFractionDigits: 0 })}
                />
                <Stat label={byHour ? t('busiestHour') : t('busiestDay')} value={busiestLabel} />
              </>
            ) : (
              <>
                <Stat label={t('peakHour')} value={peakHours[0] != null ? hourLabel(peakHours[0]) : t('none')} />
                <Stat label={t('secondPeak')} value={peakHours[1] != null ? hourLabel(peakHours[1]) : t('none')} />
              </>
            )}
          </dl>
          <div className="min-h-[240px] flex-1">
            <ResponsiveContainer width="100%" height="100%" minHeight={240}>
              <BarChart
                data={view === 'time' ? timeData : hoursData}
                margin={{ top: 4, right: 4, bottom: 0, left: 0 }}
              >
                <CartesianGrid vertical={false} stroke="var(--color-chart-track)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={10} tick={tick} minTickGap={12} />
                <YAxis width={36} tickLine={false} axisLine={false} tick={tick} allowDecimals={false} />
                <Tooltip
                  cursor={{ fill: 'var(--color-chart-track)', opacity: 0.5 }}
                  content={<ChartTooltip format={(v) => format.number(v, { maximumFractionDigits: 1 })} />}
                />
                {view === 'time' ? (
                  <>
                    <Bar dataKey={incomingLabel} stackId="v" fill="var(--color-bchart-1)" maxBarSize={28} isAnimationActive={false} />
                    <Bar dataKey={outgoingLabel} stackId="v" fill="var(--color-bchart-5)" maxBarSize={28} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </>
                ) : (
                  <Bar dataKey={averageLabel} fill="var(--color-bchart-1)" maxBarSize={28} radius={[4, 4, 0, 0]} isAnimationActive={false} />
                )}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </BoardCard>
  )
}

type TooltipEntry = { name?: string | number; value?: number | string; color?: string }

function ChartTooltip({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean
  payload?: readonly TooltipEntry[]
  label?: string | number
  format: (v: number) => string
}) {
  if (!active || !payload?.length) return null
  return (
    <div className="rounded-lg border border-border-button-default bg-background-primary-default px-3 py-2 text-text-primary shadow-dropdown">
      <p className="text-caption-1-medium text-text-secondary">{label}</p>
      {payload.map((p) => (
        <p key={String(p.name)} className="flex items-center gap-2 text-body-2-medium tabular-nums">
          <span className="size-2 rounded-full" style={{ background: p.color }} aria-hidden />
          {p.name}
          <span className="ms-auto ps-3">{format(Number(p.value))}</span>
        </p>
      ))}
    </div>
  )
}

function Stat({ label, value, swatch }: { label: string; value: string; swatch?: string }) {
  return (
    <div>
      <dt className="flex items-center gap-1.5 text-body-2-regular text-text-secondary">
        {swatch ? <span className="size-2 rounded-full" style={{ background: swatch }} aria-hidden /> : null}
        {label}
      </dt>
      <dd className="text-body-medium text-text-primary tabular-nums">{value}</dd>
    </div>
  )
}
