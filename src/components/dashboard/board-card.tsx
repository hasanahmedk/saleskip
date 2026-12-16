import type { ReactNode } from 'react'

import { cx } from '@/components/boardui/utils/cx'

/**
 * BoardUI card frame (same recipe as the BoardUI chart/stat cards): a
 * secondary-surface panel with a title + description header and an optional
 * trailing action.
 */
export function BoardCard({
  title,
  description,
  action,
  children,
  className,
  bodyClassName,
}: {
  title: ReactNode
  description?: ReactNode
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section
      className={cx(
        'flex min-w-0 flex-col gap-4 rounded-xl border border-border-button-default bg-background-primary-default p-5',
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h2 className="text-body-medium text-text-primary">{title}</h2>
          {description ? (
            <p className="text-body-2-regular text-text-secondary">{description}</p>
          ) : null}
        </div>
        {action ? <div className="shrink-0">{action}</div> : null}
      </header>
      <div className={cx('flex min-h-0 flex-1 flex-col', bodyClassName)}>{children}</div>
    </section>
  )
}

/** Ghost-button look for Next `Link`s (BoardUI `Button` renders a <button>). */
export const GHOST_LINK_CLASS =
  'inline-flex h-8 items-center justify-center rounded-lg px-2.5 text-body-medium text-text-primary outline-none transition-colors hover:bg-background-tertiary-default focus-visible:ring-2 focus-visible:ring-border-focus-ring'

/** Secondary/primary button looks for Next `Link`s, matching BoardUI Button. */
export const LINK_BUTTON_CLASS = {
  primary:
    'bg-button-primary text-text-white shadow-xs inline-flex h-8 items-center justify-center overflow-hidden rounded-lg px-3 text-body-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-border-focus-ring',
  secondary:
    'inline-flex h-8 items-center justify-center rounded-lg border border-border-button-default bg-background-primary-default px-3 text-body-medium text-text-primary shadow-xs outline-none transition-colors hover:border-border-button-hover hover:bg-background-primary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring',
} as const
