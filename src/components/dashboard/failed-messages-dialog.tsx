'use client'

import Link from 'next/link'
import { useFormatter, useTranslations } from 'next-intl'

import { Modal, ModalBody, ModalHeader } from '@/components/boardui/base/modal/modal'
import type { FailedMessage } from '@/lib/dashboard/overview'

export function FailedMessagesDialog({
  open,
  onOpenChange,
  messages,
  total,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  messages: FailedMessage[]
  total: number
}) {
  const t = useTranslations('Dashboard.overview.failedDialog')
  const tc = useTranslations('UiPrimitives')
  const format = useFormatter()

  return (
    <Modal isOpen={open} onOpenChange={onOpenChange} size="lg">
      <ModalHeader
        title={t('title')}
        description={t('description')}
        closeLabel={tc('close')}
      />
      <ModalBody>
        {messages.length === 0 ? (
          <p className="py-6 text-center text-body-regular text-text-secondary">{t('empty')}</p>
        ) : (
          <ul className="max-h-[60vh] divide-y divide-separator-border">
            {messages.map((m) => (
              <li key={m.id}>
                <Link
                  href={`/inbox?c=${m.conversationId}`}
                  onClick={() => onOpenChange(false)}
                  className="block rounded-lg px-1 py-2.5 hover:bg-background-secondary-hover focus-visible:ring-2 focus-visible:ring-border-focus-ring focus-visible:outline-none"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-body-medium text-text-primary">
                      {m.contactName || m.contactPhone || t('unknownContact')}
                    </span>
                    <time className="shrink-0 text-caption-1-medium text-text-tertiary tabular-nums" dateTime={m.at}>
                      {format.dateTime(new Date(m.at), { hour: '2-digit', minute: '2-digit' })}
                    </time>
                  </div>
                  <p className="mt-0.5 text-body-2-regular text-text-error-primary">
                    {m.errorTitle
                      ? m.errorCode
                        ? t('reasonWithCode', { reason: m.errorTitle, code: m.errorCode })
                        : m.errorTitle
                      : t('unknownReason')}
                  </p>
                  {m.preview ? (
                    <p className="mt-0.5 truncate text-body-2-regular text-text-secondary">{m.preview}</p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {total > messages.length ? (
          <p className="pt-2 text-caption-1-medium text-text-tertiary">
            {t('showingLatest', { shown: messages.length, total })}
          </p>
        ) : null}
      </ModalBody>
    </Modal>
  )
}
