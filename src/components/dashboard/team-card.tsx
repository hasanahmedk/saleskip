'use client'

import Link from 'next/link'
import { RiSparklingLine } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'

import { Avatar } from '@/components/boardui/base/avatar/avatar'
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import type { DashboardOverview } from '@/lib/dashboard/overview'
import { derivePresence, type PresenceStatus } from '@/lib/presence'
import { initialsOf } from './initials'
import { useFormatDuration } from './use-format-duration'

const PRESENCE_CLASS: Record<PresenceStatus, string> = {
  online: 'bg-lime-500',
  away: 'bg-yellow-500',
  offline: 'bg-neutral-400',
}

export function TeamCard({ data, now }: { data: DashboardOverview | null; now: number }) {
  const t = useTranslations('Dashboard.overview.team')
  const format = useFormatter()
  const formatDuration = useFormatDuration()
  const members = data?.replies.team ?? []
  const maxOpen = Math.max(1, ...members.map((m) => m.open))
  const target = data?.replyTargetMinutes ?? 5

  const th = 'px-2 py-2 text-caption-1-medium text-text-tertiary'
  const td = 'px-2 py-2.5 text-body-medium text-text-primary'

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        <Link href="/settings?tab=members" className={GHOST_LINK_CLASS}>
          {t('link')}
        </Link>
      }
      bodyClassName="-mx-2"
    >
      {!data ? (
        <Skeleton className="mx-2 h-40" />
      ) : (
        <table className="w-full">
          <thead>
            <tr className="border-b border-separator-border">
              <th className={cx(th, 'text-start')}>{t('member')}</th>
              <th className={cx(th, 'text-end')}>{t('open')}</th>
              <th className={cx(th, 'text-end')}>{t('replies')}</th>
              <th className={cx(th, 'text-end')}>{t('median')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-separator-border">
            {members.map((m) => {
              const presence = derivePresence(m.presence ?? undefined, m.lastSeenAt, now)
              const name = m.name || t('teammate')
              return (
                <tr key={m.userId}>
                  <td className={td}>
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="relative shrink-0">
                        <Avatar size="sm" src={m.avatarUrl ?? undefined} initials={initialsOf(name)} />
                        <span
                          className={cx(
                            'absolute -end-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background-secondary-default',
                            PRESENCE_CLASS[presence],
                          )}
                          aria-hidden
                        />
                      </span>
                      <span className="truncate">{name}</span>
                      <span className="sr-only">{t(`presence.${presence}`)}</span>
                    </div>
                  </td>
                  <td className={cx(td, 'text-end tabular-nums')}>
                    <span className="inline-flex items-center gap-2">
                      {format.number(m.open)}
                      <span className="hidden h-1.5 w-10 overflow-hidden rounded-full bg-border-button-default sm:inline-block">
                        <span
                          className="block h-full rounded-full bg-accent-500"
                          style={{ width: `${(m.open / maxOpen) * 100}%` }}
                        />
                      </span>
                    </span>
                  </td>
                  <td className={cx(td, 'text-end tabular-nums')}>{format.number(m.replies)}</td>
                  <td
                    className={cx(
                      td,
                      'text-end tabular-nums',
                      m.medianMinutes != null && m.medianMinutes > target && 'text-status-orange-text',
                    )}
                  >
                    {m.medianMinutes == null ? t('none') : formatDuration(m.medianMinutes)}
                  </td>
                </tr>
              )
            })}
            {data.replies.ai.replies > 0 ? (
              <tr>
                <td className={td}>
                  <div className="flex items-center gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-purple-100 text-purple-600">
                      <RiSparklingLine className="size-3.5" aria-hidden />
                    </span>
                    {t('ai')}
                  </div>
                </td>
                <td className={cx(td, 'text-end text-text-secondary')}>{t('none')}</td>
                <td className={cx(td, 'text-end tabular-nums')}>{format.number(data.replies.ai.replies)}</td>
                <td className={cx(td, 'text-end tabular-nums')}>
                  {data.replies.ai.medianMinutes == null ? t('none') : formatDuration(data.replies.ai.medianMinutes)}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      )}
    </BoardCard>
  )
}
