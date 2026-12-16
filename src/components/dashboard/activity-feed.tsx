"use client"

import Link from 'next/link'
import { useState } from 'react'
import {
  RiBriefcaseLine,
  RiChat1Line,
  RiFlashlightLine,
  RiInboxLine,
  RiBroadcastLine,
  RiUserAddLine,
} from '@remixicon/react'
import type { ComponentType } from 'react'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import type { ActivityItem, ActivityKind } from '@/lib/dashboard/types'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import { EmptyState } from './empty-state'

interface ActivityFeedProps {
  items: ActivityItem[] | null
  loading: boolean
}

const PAGE_SIZES = [5, 10, 20, 50] as const
type PageSize = (typeof PAGE_SIZES)[number]

const KIND_ICON: Record<ActivityKind, ComponentType<{ className?: string }>> = {
  message: RiChat1Line,
  contact: RiUserAddLine,
  deal: RiBriefcaseLine,
  broadcast: RiBroadcastLine,
  automation: RiFlashlightLine,
}

export function ActivityFeed({ items, loading }: ActivityFeedProps) {
  const t = useTranslations('Dashboard.activityFeed')
  // Start at 5: a quick scan of the most recent events without dominating
  // vertical space. The user expands explicitly via the footer control.
  const [pageSize, setPageSize] = useState<PageSize>(5)

  const totalLoaded = items?.length ?? 0
  const visible = items?.slice(0, pageSize) ?? []
  // A size option is useful if picking it would reveal rows the smaller
  // option does not already show. The smallest option is always enabled.
  const isSizeUseful = (_size: PageSize, i: number) => i === 0 || totalLoaded > PAGE_SIZES[i - 1]

  return (
    <BoardCard
      title={t('title')}
      action={
        <Link href="/inbox" className={GHOST_LINK_CLASS}>
          {t('viewAll')}
        </Link>
      }
    >
      {loading || !items ? (
        <div className="space-y-2">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={RiInboxLine} title={t('noActivity')} hint={t('noActivityHint')} />
      ) : (
        <>
          <ul className="divide-y divide-separator-border">
            {visible.map((it) => {
              const Icon = KIND_ICON[it.kind]
              const row = (
                <div className="flex items-center gap-3 px-2 py-2.5">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-background-tertiary-default text-foreground-icon-secondary">
                    <Icon className="size-4" />
                  </span>
                  <span className="min-w-0 flex-1 truncate text-body-regular text-text-primary">{it.text}</span>
                  <span className="shrink-0 text-body-2-regular text-text-tertiary tabular-nums">
                    {relativeTime(it.at, t)}
                  </span>
                </div>
              )
              return (
                <li key={it.id} className="rounded-lg transition-colors hover:bg-background-secondary-hover">
                  {it.href ? (
                    <Link href={it.href} className="block rounded-lg focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none">
                      {row}
                    </Link>
                  ) : (
                    row
                  )}
                </li>
              )
            })}
          </ul>
          <footer className="mt-3 flex items-center justify-between border-t border-separator-border pt-3">
            <span className="text-body-2-regular text-text-secondary tabular-nums">
              {t('showingOf', { visible: visible.length, totalLoaded, plus: totalLoaded === 50 ? '+' : '' })}
            </span>
            <div className="flex items-center gap-1">
              <span className="me-1 text-body-2-regular text-text-secondary">{t('show')}</span>
              {PAGE_SIZES.map((size, i) => {
                const disabled = !isSizeUseful(size, i)
                return (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setPageSize(size)}
                    disabled={disabled}
                    aria-pressed={pageSize === size}
                    className={cx(
                      'cursor-pointer rounded-md px-2 py-1 text-body-2-medium tabular-nums outline-none transition-colors focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                      pageSize === size
                        ? 'bg-background-tertiary-default text-text-primary'
                        : 'text-text-secondary hover:bg-background-secondary-hover hover:text-text-primary',
                      disabled && 'cursor-not-allowed opacity-40 hover:bg-transparent',
                    )}
                  >
                    {size}
                  </button>
                )
              })}
            </div>
          </footer>
        </>
      )}
    </BoardCard>
  )
}

function relativeTime(iso: string, t: ReturnType<typeof useTranslations>): string {
  const then = new Date(iso).getTime()
  if (Number.isNaN(then)) return ''
  const diffSec = Math.round((Date.now() - then) / 1000)
  if (diffSec < 60) return t('timeS', { sec: Math.max(1, diffSec) })
  if (diffSec < 3600) return t('timeM', { min: Math.floor(diffSec / 60) })
  if (diffSec < 86400) return t('timeH', { hr: Math.floor(diffSec / 3600) })
  if (diffSec < 2_592_000) return t('timeD', { day: Math.floor(diffSec / 86400) })
  return new Date(iso).toLocaleDateString()
}
