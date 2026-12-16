'use client'

import Link from 'next/link'
import { RiCheckLine } from '@remixicon/react'
import { useTranslations } from 'next-intl'

import { ProgressBar } from '@/components/boardui/base/progress/progress'
import { cx } from '@/components/boardui/utils/cx'
import { setupSteps, type OverviewSetup } from '@/lib/dashboard/overview'
import { BoardCard, LINK_BUTTON_CLASS } from './board-card'

export function SetupChecklist({ setup }: { setup: OverviewSetup }) {
  const t = useTranslations('Dashboard.overview.setup')
  const steps = setupSteps(setup)
  const done = steps.filter((s) => s.done).length
  const nextId = steps.find((s) => !s.done)?.id

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
      <BoardCard title={t('title')} description={t('progress', { done, total: steps.length })} bodyClassName="gap-3">
        <ProgressBar
          aria-label={t('progress', { done, total: steps.length })}
          minValue={0}
          maxValue={steps.length}
          value={done}
          size="sm"
        />
        <ol className="divide-y divide-separator-border">
          {steps.map((s) => (
            <li key={s.id} className="flex items-center gap-3 py-3">
              <span
                className={cx(
                  'flex size-6 shrink-0 items-center justify-center rounded-full border',
                  s.done
                    ? 'border-lime-500 bg-lime-500 text-white'
                    : 'border-border-button-default bg-background-primary-default',
                )}
              >
                {s.done ? <RiCheckLine className="size-4" aria-hidden /> : null}
              </span>
              <div className="min-w-0 flex-1">
                <p
                  className={cx(
                    'text-body-medium',
                    s.done ? 'text-text-tertiary line-through' : 'text-text-primary',
                  )}
                >
                  {t(`steps.${s.id}.title`)}
                  <span className="sr-only"> {s.done ? t('doneLabel') : t('todoLabel')}</span>
                </p>
                {!s.done ? (
                  <p className="text-body-2-regular text-text-secondary">{t(`steps.${s.id}.description`)}</p>
                ) : null}
              </div>
              {!s.done ? (
                <Link
                  href={s.href}
                  className={s.id === nextId ? LINK_BUTTON_CLASS.primary : LINK_BUTTON_CLASS.secondary}
                >
                  {t(`steps.${s.id}.action`)}
                </Link>
              ) : null}
            </li>
          ))}
        </ol>
      </BoardCard>
      <section className="flex flex-col items-center justify-center rounded-2xl bg-background-secondary-default p-4 py-10 text-center">
        <p className="text-body-medium text-text-primary">{t('previewTitle')}</p>
        <p className="mx-auto mt-1 max-w-sm text-body-regular text-text-secondary">{t('previewHint')}</p>
        <Link href="/inbox" className={cx(LINK_BUTTON_CLASS.secondary, 'mt-4')}>
          {t('previewAction')}
        </Link>
      </section>
    </div>
  )
}
