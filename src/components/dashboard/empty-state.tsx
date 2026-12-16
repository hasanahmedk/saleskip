import type { ComponentType } from 'react'
import { RiBarChartBoxLine } from '@remixicon/react'
import { useTranslations } from 'next-intl'

import { cx } from '@/components/boardui/utils/cx'

/**
 * Shared empty-state panel for dashboard cards that can't render meaningfully
 * without a minimum amount of data (BoardUI inner-tile surface).
 */
export function EmptyState({
  title,
  hint,
  icon: Icon = RiBarChartBoxLine,
  className,
}: {
  title?: string
  hint?: string
  icon?: ComponentType<{ className?: string }>
  className?: string
}) {
  const t = useTranslations('Dashboard.emptyState')

  return (
    <div
      className={cx(
        'flex h-full min-h-40 flex-col items-center justify-center gap-2 rounded-2lg border border-dashed border-border-button-default bg-background-inner-default px-4 py-6 text-center',
        className,
      )}
    >
      <div className="flex size-10 items-center justify-center rounded-full bg-background-tertiary-default text-foreground-icon-secondary">
        <Icon className="size-5" />
      </div>
      <p className="text-body-medium text-text-secondary">{title || t('title')}</p>
      {hint && <p className="max-w-xs text-body-2-regular text-text-tertiary">{hint}</p>}
    </div>
  )
}
