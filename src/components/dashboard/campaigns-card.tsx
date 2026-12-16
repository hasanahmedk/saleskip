'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import { RiAlertFill, RiCheckboxCircleFill, RiCloseCircleFill } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import { ratio, type DashboardOverview } from '@/lib/dashboard/overview'
import { useFormatDuration } from './use-format-duration'

type Tone = 'good' | 'warning' | 'critical' | 'muted'

const STATUS_ICON = {
  good: RiCheckboxCircleFill,
  warning: RiAlertFill,
  critical: RiCloseCircleFill,
  muted: RiCheckboxCircleFill,
} as const

const STATUS_CLASS: Record<Tone, string> = {
  good: 'text-status-lime-text',
  warning: 'text-status-yellow-text',
  critical: 'text-status-rose-text',
  muted: 'text-text-tertiary',
}

function HealthRow({ label, status, tone }: { label: ReactNode; status: string; tone: Tone }) {
  const Icon = STATUS_ICON[tone]
  return (
    <li className="flex items-center justify-between gap-3 py-2.5">
      <span className="min-w-0 truncate text-body-regular text-text-primary">{label}</span>
      <span className={cx('inline-flex shrink-0 items-center gap-1 text-body-2-medium', STATUS_CLASS[tone])}>
        <Icon className="size-4" aria-hidden />
        {status}
      </span>
    </li>
  )
}

export function CampaignsCard({ data }: { data: DashboardOverview | null }) {
  const t = useTranslations('Dashboard.overview.campaigns')
  const format = useFormatter()
  const formatDuration = useFormatDuration()
  const percent = (v: number | null) =>
    v == null ? t('none') : format.number(v, { style: 'percent', maximumFractionDigits: 1 })

  const c = data?.campaigns
  const b = c?.latestBroadcast
  const success = c ? ratio(c.automationRuns - c.automationFailed, c.automationRuns) : null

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
      {!data || !c ? (
        <Skeleton className="h-44 w-full" />
      ) : (
        <>
          {b ? (
            <Link
              href={`/broadcasts/${b.id}`}
              className="block rounded-lg pb-3 hover:opacity-90 focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="truncate text-body-medium text-text-primary">{b.name}</span>
                <span className="shrink-0 text-body-2-regular text-text-secondary">
                  {t('sentAt', {
                    date: format.dateTime(new Date(b.at), { day: 'numeric', month: 'short' }),
                    count: b.recipients,
                  })}
                </span>
              </div>
              <dl className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {[
                  { label: t('delivered'), value: format.number(b.delivered) },
                  { label: t('read'), value: percent(ratio(b.read, b.delivered)) },
                  { label: t('replied'), value: percent(ratio(b.replied, b.delivered)) },
                  { label: t('failed'), value: format.number(b.failed) },
                ].map((s) => (
                  <div key={s.label} className="rounded-2lg bg-background-inner-default px-2.5 py-1.5 shadow-card">
                    <dd className="text-body-medium text-text-primary tabular-nums">{s.value}</dd>
                    <dt className="text-caption-1-medium text-text-secondary">{s.label}</dt>
                  </div>
                ))}
              </dl>
            </Link>
          ) : (
            <p className="pb-3 text-body-regular text-text-secondary">{t('noBroadcast')}</p>
          )}
          <ul className="divide-y divide-separator-border border-t border-separator-border">
            <HealthRow
              label={t('automations', { count: c.automationRuns })}
              status={c.automationRuns === 0 ? t('noRuns') : t('succeeded', { percent: percent(success) })}
              tone={c.automationRuns === 0 ? 'muted' : c.automationFailed > 0 ? 'warning' : 'good'}
            />
            <HealthRow
              label={c.topFailingFlow ? t('flowNamed', { name: c.topFailingFlow.name }) : t('flows')}
              status={c.flowFailed > 0 ? t('flowFailed', { count: c.flowFailed }) : t('flowsOk')}
              tone={c.flowFailed > 0 ? 'warning' : 'good'}
            />
            <HealthRow
              label={t('aiReplies', { count: data.replies.ai.replies })}
              status={
                data.replies.ai.medianMinutes == null
                  ? t('none')
                  : t('aiMedian', { time: formatDuration(data.replies.ai.medianMinutes) })
              }
              tone={data.replies.ai.replies > 0 ? 'good' : 'muted'}
            />
            <HealthRow
              label={t('templates', { count: c.templatesApproved })}
              status={c.templatesRejected > 0 ? t('templatesRejected', { count: c.templatesRejected }) : t('templatesOk')}
              tone={c.templatesRejected > 0 ? 'critical' : 'good'}
            />
          </ul>
        </>
      )}
    </BoardCard>
  )
}
