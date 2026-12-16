'use client'

import Link from 'next/link'
import { useState, type ComponentType, type ReactNode } from 'react'
import {
  RiAlertLine,
  RiArrowRightSLine,
  RiChat1Line,
  RiTimeLine,
  RiUserAddLine,
} from '@remixicon/react'
import { useTranslations } from 'next-intl'

import type { DashboardOverview } from '@/lib/dashboard/overview'
import { minutesBetween } from '@/lib/dashboard/overview'
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import { FailedMessagesDialog } from './failed-messages-dialog'
import { useFormatDuration } from './use-format-duration'

type Tone = 'critical' | 'warning' | 'serious' | 'calm'

const TONE_CLASS: Record<Tone, string> = {
  critical: 'bg-status-rose-background text-status-rose-text',
  warning: 'bg-status-yellow-background text-status-yellow-text',
  serious: 'bg-status-orange-background text-status-orange-text',
  calm: 'bg-background-tertiary-default text-foreground-icon-secondary',
}

const TILE_CLASS =
  'group flex w-full cursor-pointer items-center gap-3 rounded-xl border border-border-button-default bg-background-primary-default px-4 py-3 text-start transition-colors hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none'

function TileBody({
  icon: Icon,
  tone,
  value,
  label,
  meta,
}: {
  icon: ComponentType<{ className?: string }>
  tone: Tone
  value: number
  label: string
  meta: ReactNode
}) {
  return (
    <>
      <span className={cx('flex size-9 shrink-0 items-center justify-center rounded-2lg', TONE_CLASS[tone])}>
        <Icon className="size-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className="text-title-2-medium text-text-primary tabular-nums">{value}</span>
          <span className="truncate text-body-medium text-text-primary">{label}</span>
        </span>
        <span className="mt-0.5 block truncate text-body-2-regular text-text-secondary">{meta}</span>
      </span>
      <RiArrowRightSLine className="size-5 shrink-0 text-foreground-icon-tertiary transition-transform group-hover:translate-x-0.5 rtl:rotate-180" />
    </>
  )
}

export function AttentionRow({
  data,
  now,
  onlineCount,
}: {
  data: DashboardOverview | null
  now: number
  onlineCount: number
}) {
  const t = useTranslations('Dashboard.overview.attention')
  const formatDuration = useFormatDuration()
  const [failedOpen, setFailedOpen] = useState(false)

  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-[66px]" />
        ))}
      </div>
    )
  }

  const a = data.attention
  const oldest = a.oldestWaitingSince ? formatDuration(minutesBetween(a.oldestWaitingSince, now)) : null

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <Link href="/inbox?filter=waiting" className={TILE_CLASS}>
        <TileBody
          icon={RiChat1Line}
          tone={a.waitingOverTarget > 0 ? 'critical' : a.waiting > 0 ? 'warning' : 'calm'}
          value={a.waiting}
          label={t('waiting')}
          meta={
            oldest
              ? t('waitingMeta', { wait: oldest, count: a.waitingOverTarget })
              : t('waitingNone')
          }
        />
      </Link>
      <Link href="/inbox?filter=unassigned" className={TILE_CLASS}>
        <TileBody
          icon={RiUserAddLine}
          tone={a.unassigned > 0 ? 'warning' : 'calm'}
          value={a.unassigned}
          label={t('unassigned')}
          meta={t('onlineNow', { count: onlineCount })}
        />
      </Link>
      <Link href="/inbox?filter=expiring" className={TILE_CLASS}>
        <TileBody
          icon={RiTimeLine}
          tone={a.windowsClosing > 0 ? 'serious' : 'calm'}
          value={a.windowsClosing}
          label={t('closing')}
          meta={t('closingMeta')}
        />
      </Link>
      <button type="button" className={TILE_CLASS} onClick={() => setFailedOpen(true)}>
        <TileBody
          icon={RiAlertLine}
          tone={a.failed > 0 ? 'critical' : 'calm'}
          value={a.failed}
          label={t('failed')}
          meta={t('failedMeta')}
        />
      </button>
      <FailedMessagesDialog
        open={failedOpen}
        onOpenChange={setFailedOpen}
        messages={a.failedMessages}
        total={a.failed}
      />
    </div>
  )
}
