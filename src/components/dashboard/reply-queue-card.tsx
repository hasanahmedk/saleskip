'use client'

import Link from 'next/link'
import { RiCheckboxCircleLine } from '@remixicon/react'
import { useTranslations } from 'next-intl'

import { Avatar } from '@/components/boardui/base/avatar/avatar'
import { Chip } from '@/components/boardui/base/badges/chip'
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import {
  minutesBetween,
  waitTone,
  type DashboardOverview,
} from '@/lib/dashboard/overview'
import { EmptyState } from './empty-state'
import { initialsOf } from './initials'
import { useFormatDuration } from './use-format-duration'

const WAIT_CLASS = {
  critical: 'text-status-rose-text',
  warning: 'text-status-yellow-text',
  normal: 'text-text-secondary',
} as const

const WINDOW_WARNING_MINUTES = 120

export function ReplyQueueCard({ data, now }: { data: DashboardOverview | null; now: number }) {
  const t = useTranslations('Dashboard.overview.queue')
  const formatDuration = useFormatDuration()
  const names = new Map((data?.replies.team ?? []).map((m) => [m.userId, m.name]))

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <Link href="/inbox?filter=waiting" className={GHOST_LINK_CLASS}>
          {t('openInbox')}
        </Link>
      }
      bodyClassName="-mx-2"
    >
      {!data ? (
        <div className="space-y-2 px-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full" />
          ))}
        </div>
      ) : data.attention.queue.length === 0 ? (
        <EmptyState icon={RiCheckboxCircleLine} title={t('empty')} hint={t('emptyHint')} className="mx-2 flex-1" />
      ) : (
        <ul className="space-y-0.5">
          {data.attention.queue.map((q) => {
            const waited = minutesBetween(q.waitingSince, now)
            const windowLeft = (new Date(q.windowClosesAt).getTime() - now) / 60_000
            const name = q.contactName || q.contactPhone || t('unknownContact')
            const assignee = q.assignedAgentId ? names.get(q.assignedAgentId) : null
            return (
              <li key={q.conversationId}>
                <Link
                  href={`/inbox?c=${q.conversationId}`}
                  className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2lg px-2 py-2 transition-colors hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
                >
                  <Avatar size="lg" src={q.avatarUrl ?? undefined} initials={initialsOf(name)} className="text-body-2-semibold" />
                  <div className="min-w-0">
                    <p className="truncate text-body-medium text-text-primary">{name}</p>
                    <p className="truncate text-body-2-regular text-text-secondary">{q.preview || t('noPreview')}</p>
                    {windowLeft > 0 && windowLeft <= WINDOW_WARNING_MINUTES ? (
                      <Chip variant="caption" color="orange" className="mt-1">
                        {t('windowLeft', { time: formatDuration(windowLeft) })}
                      </Chip>
                    ) : q.handedOff ? (
                      <Chip variant="caption" color="neutral" className="mt-1">
                        {t('handedOff')}
                      </Chip>
                    ) : null}
                  </div>
                  <div className="text-end">
                    <p
                      className={cx(
                        'text-body-medium tabular-nums',
                        WAIT_CLASS[waitTone(waited, data.replyTargetMinutes)],
                      )}
                    >
                      {formatDuration(waited)}
                    </p>
                    <p className="truncate text-body-2-regular text-text-secondary">
                      {assignee ?? (q.assignedAgentId ? t('assigned') : t('unassigned'))}
                    </p>
                  </div>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </BoardCard>
  )
}
