'use client'

import { useState, type ComponentType, type ReactNode } from 'react'
import {
  RiArrowDownCircleFill,
  RiArrowUpCircleFill,
  RiIndeterminateCircleFill,
  RiInformationFill,
} from '@remixicon/react'
import { Focusable } from 'react-aria-components'
import { useTranslations } from 'next-intl'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'
import { Tooltip, TooltipTrigger } from '@/components/boardui/base/tooltip/tooltip'
import { cx } from '@/components/boardui/utils/cx'
import type { Change } from '@/lib/dashboard/overview'

type IconComponent = ComponentType<{ className?: string; 'aria-hidden'?: boolean | 'true' | 'false' }>

export type KpiTone = 'blue' | 'orange' | 'purple' | 'pink' | 'sky' | 'emerald'


const DELTA_STYLES = {
  good: {
    icon: RiArrowUpCircleFill,
    className: 'text-status-lime-text',
    pill: 'bg-status-lime-background',
  },
  bad: {
    icon: RiArrowDownCircleFill,
    className: 'text-status-rose-text',
    pill: 'bg-status-rose-background',
  },
  neutral: {
    icon: RiIndeterminateCircleFill,
    className: 'text-text-secondary',
    pill: 'bg-background-tertiary-default',
  },
} as const

export function DeltaBadge({ change }: { change: Change }) {
  const t = useTranslations('Dashboard.overview.kpi')
  const style = DELTA_STYLES[change.tone]
  // The glyph follows the direction of the change; the colour follows whether
  // that change is good (a faster reply time is "down" but good).
  const Icon =
    change.tone === 'neutral'
      ? style.icon
      : change.trend === 'down'
        ? RiArrowDownCircleFill
        : change.trend === 'up'
          ? RiArrowUpCircleFill
          : style.icon
  const label =
    change.percent == null
      ? change.trend === 'flat'
        ? t('noComparison')
        : t('new')
      : `${Math.abs(change.percent)}%`
  const srLabel =
    change.tone === 'good' ? t('better') : change.tone === 'bad' ? t('worse') : t('unchanged')
  return (
    <span
      className={cx('flex shrink-0 items-center gap-1 rounded-full py-0.5 pe-2 ps-1', style.pill)}
    >
      <Icon className={cx('size-4 shrink-0', style.className)} aria-hidden />
      <span className={cx('text-body-medium whitespace-nowrap tabular-nums', style.className)}>
        {label}
      </span>
      <span className="sr-only">{srLabel}</span>
    </span>
  )
}

function InfoHint({ label, hint }: { label: string; hint: string }) {
  const [open, setOpen] = useState(false)
  return (
    <TooltipTrigger delay={200} isOpen={open} onOpenChange={setOpen}>
      <Focusable>
        <button
          type="button"
          aria-label={hint}
          onClick={() => setOpen((v) => !v)}
          data-label={label}
          className="flex shrink-0 cursor-pointer items-center justify-center rounded-full text-foreground-icon-secondary outline-none transition-colors duration-150 ease hover:text-foreground-icon-primary focus-visible:ring-2 focus-visible:ring-border-focus-ring"
        >
          <RiInformationFill className="size-5" aria-hidden />
        </button>
      </Focusable>
      <Tooltip size="md">{hint}</Tooltip>
    </TooltipTrigger>
  )
}

export function KpiTile({
  title,
  info,
  value,
  unit,
  change,
  comparisonLabel,
  footer,
  icon: Icon,
}: {
  title: string
  info: string
  value: ReactNode
  unit?: ReactNode
  change: Change
  comparisonLabel: string
  footer: ReactNode
  icon?: IconComponent
  tone?: KpiTone
}) {
  return (
    <section className="flex min-w-0 flex-col rounded-xl border border-border-button-default bg-background-primary-default p-2">
      <div className="flex w-full items-start justify-between gap-2.5 p-2">
        {Icon ? (
          <span
            className={cx(
              'flex size-9 shrink-0 items-center justify-center rounded-lg bg-background-tertiary-default',
            )}
          >
            <Icon className="size-5 shrink-0 text-text-primary" aria-hidden />
          </span>
        ) : (
          <span />
        )}
        <InfoHint label={title} hint={info} />
      </div>

      <div className="flex flex-col gap-0.5 px-2 pt-1 pb-2">
        <p className="truncate text-body-medium text-text-secondary">{title}</p>
        <p className="text-title-1-medium whitespace-nowrap text-text-primary tabular-nums">
          {value}
          {unit ? (
            <span className="ms-1.5 text-body-medium text-text-tertiary">{unit}</span>
          ) : null}
        </p>
      </div>

      <div className="px-2 pb-2">{footer}</div>

      <div className="mt-auto flex w-full items-center justify-between gap-2 border-t border-border-button-default py-2 pe-1 ps-2">
        <p className="truncate text-body-2-regular text-text-secondary">{comparisonLabel}</p>
        <DeltaBadge change={change} />
      </div>
    </section>
  )
}

export function KpiTileSkeleton() {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-2xl bg-background-secondary-default p-4" aria-busy>
      <Skeleton className="size-10" />
      <Skeleton shape="text" className="h-3.5 w-24" />
      <Skeleton shape="text" className="h-7 w-20" />
      <Skeleton className="h-9 w-full" />
      <Skeleton className="h-8 w-full" />
    </section>
  )
}

export function TargetBar({ value, target }: { value: number | null; target: number }) {
  const t = useTranslations('Dashboard.overview.kpi')
  const max = target * 2
  const fill = value == null ? 0 : Math.min(100, (value / max) * 100)
  const onTarget = value != null && value <= target
  return (
    <div className="pt-1.5" role="img" aria-label={t('target', { minutes: target })}>
      <div className="relative h-2 rounded-full bg-border-button-default">
        <div
          className={cx(
            'absolute inset-y-0 start-0 rounded-full',
            onTarget ? 'bg-lime-500' : 'bg-orange-500',
          )}
          style={{ width: `${fill}%` }}
        />
        <div className="absolute -inset-y-1 start-1/2 w-0.5 rounded-full bg-text-primary/70" />
      </div>
      <div className="mt-1.5 flex justify-between text-caption-1-medium text-text-tertiary tabular-nums">
        <span>0</span>
        <span>{t('target', { minutes: target })}</span>
        <span>{t('targetMax', { minutes: max })}</span>
      </div>
    </div>
  )
}
