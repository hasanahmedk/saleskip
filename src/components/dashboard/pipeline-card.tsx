'use client'

import Link from 'next/link'
import { useState } from 'react'
import { RiAlertLine, RiArrowDownSLine, RiFlowChart } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'

import { buttonStyles } from '@/components/boardui/base/buttons/button'
import {
  Dropdown,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from '@/components/boardui/base/dropdown/dropdown'
import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { cx } from '@/components/boardui/utils/cx'
import { BoardCard, GHOST_LINK_CLASS } from './board-card'
import { formatCurrency } from '@/lib/currency'
import { ratio, type DashboardOverview } from '@/lib/dashboard/overview'
import { EmptyState } from './empty-state'

export function PipelineCard({
  data,
  currency,
}: {
  data: DashboardOverview | null
  currency: string
}) {
  const t = useTranslations('Dashboard.overview.pipeline')
  const format = useFormatter()
  const [chosen, setChosen] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)

  const pipelines = data?.pipeline.pipelines ?? []
  const pipelineId = chosen && pipelines.some((p) => p.id === chosen) ? chosen : (pipelines[0]?.id ?? null)
  const stages = (data?.pipeline.stages ?? []).filter((s) => s.pipelineId === pipelineId)
  const maxValue = Math.max(1, ...stages.map((s) => s.totalValue))
  const openValue = stages.reduce((sum, s) => sum + s.totalValue, 0)
  const openDeals = stages.reduce((sum, s) => sum + s.dealCount, 0)
  const stats = data?.pipeline.stats.find((s) => s.pipelineId === pipelineId) ?? null
  const winRate = stats ? ratio(stats.won, stats.won + stats.lost) : null
  const pipelineName = pipelines.find((p) => p.id === pipelineId)?.name

  return (
    <BoardCard
      className="h-full"
      title={t('title')}
      description={t('description')}
      action={
        pipelines.length > 1 ? (
          <Dropdown isOpen={menuOpen} onOpenChange={setMenuOpen}>
            <DropdownTrigger
              aria-label={t('choosePipeline')}
              className={cx(buttonStyles.base, buttonStyles.size.small, buttonStyles.variant.secondary, 'max-w-40')}
            >
              <span className="truncate px-1">{pipelineName}</span>
              <RiArrowDownSLine className={buttonStyles.icon.small} aria-hidden />
            </DropdownTrigger>
            <DropdownPopover aria-label={t('choosePipeline')} placement="bottom end" variant="compact" className="w-56">
              <DropdownGroup>
                {pipelines.map((p) => (
                  <DropdownItem
                    key={p.id}
                    selected={p.id === pipelineId}
                    onSelect={() => {
                      setChosen(p.id)
                      setMenuOpen(false)
                    }}
                  >
                    <span className="truncate">{p.name}</span>
                  </DropdownItem>
                ))}
              </DropdownGroup>
            </DropdownPopover>
          </Dropdown>
        ) : (
          <Link href="/pipelines" className={GHOST_LINK_CLASS}>
            {t('link')}
          </Link>
        )
      }
      bodyClassName="gap-3"
    >
      {!data ? (
        <Skeleton className="h-44 w-full" />
      ) : openDeals === 0 ? (
        <EmptyState icon={RiFlowChart} title={t('empty')} hint={t('emptyHint')} className="flex-1" />
      ) : (
        <ul className="space-y-2.5">
          {stages.map((s) => (
            <li key={s.id} className="grid grid-cols-[6.5rem_minmax(0,1fr)_auto] items-center gap-3">
              <div className="min-w-0">
                <p className="truncate text-body-medium text-text-primary">{s.name}</p>
                <p className="text-body-2-regular text-text-secondary">{t('deals', { count: s.dealCount })}</p>
              </div>
              <div className="h-3 overflow-hidden rounded-full bg-border-button-default">
                <div
                  className="h-full rounded-full bg-accent-500"
                  style={{ width: `${(s.totalValue / maxValue) * 100}%` }}
                />
              </div>
              <span className="text-end text-body-medium text-text-primary tabular-nums">
                {formatCurrency(s.totalValue, currency)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {data ? (
        <div className="mt-auto space-y-2 border-t border-separator-border pt-3 text-body-2-regular text-text-secondary">
          <div className="flex flex-wrap justify-between gap-x-4 gap-y-1">
            <span>
              {t('open')}{' '}
              <b className="text-body-2-semibold text-text-primary tabular-nums">{formatCurrency(openValue, currency)}</b>
            </span>
            <span>
              {t('winRate')}{' '}
              <b className="text-body-2-semibold text-text-primary tabular-nums">
                {winRate == null ? t('none') : format.number(winRate, { style: 'percent' })}
              </b>
            </span>
            <span>
              {t('avgToWin')}{' '}
              <b className="text-body-2-semibold text-text-primary tabular-nums">
                {stats?.avgDaysToWin == null
                  ? t('none')
                  : t('days', { count: Math.max(1, Math.round(stats.avgDaysToWin)) })}
              </b>
            </span>
          </div>
          {stats && stats.idleDeals > 0 ? (
            <Link href="/pipelines" className="flex items-center gap-1.5 text-status-orange-text hover:underline">
              <RiAlertLine className="size-4" aria-hidden />
              {t('idle', { count: stats.idleDeals })}
            </Link>
          ) : null}
        </div>
      ) : null}
    </BoardCard>
  )
}
