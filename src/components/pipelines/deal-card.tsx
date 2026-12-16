'use client';

import Link from 'next/link';
import type { useDraggable } from '@dnd-kit/core';
import { RiChat3Line, RiTimeLine } from '@remixicon/react';
import { Avatar } from '@/components/boardui/base/avatar/avatar';
import { cx } from '@/components/boardui/utils/cx';
import { formatCurrency } from '@/lib/currency';
import { useLocale, useTranslations } from 'next-intl';
import type { Deal, PipelineStage } from '@/types';

/** dnd-kit bindings handed down by the board's draggable wrapper. */
type DragBindings = Pick<
  ReturnType<typeof useDraggable>,
  'attributes' | 'listeners'
>;

interface DealCardProps {
  deal: Deal;
  stage: PipelineStage | null;
  onEdit: (deal: Deal) => void;
  isOverlay?: boolean;
  drag?: DragBindings;
  /** Current time, owned by the board so every card shares one clock. */
  now: number;
}

const DAY_MS = 86_400_000;

/**
 * Display heuristics, not business rules — they only decide when a card
 * stops being quiet. Nothing is persisted or gated on them.
 */
/** A close date this close counts as "due soon". */
const CLOSE_SOON_DAYS = 7;

function startOfToday(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

/**
 * `expected_close_date` is a DATE column, so it arrives as "YYYY-MM-DD".
 * `new Date("2026-01-05")` parses that as UTC midnight and renders as
 * January 4th anywhere west of Greenwich. Build a local date instead.
 */
function parseLocalDate(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

function initials(name?: string, fallback?: string) {
  const source = (name || fallback || '?').trim();
  if (!source) return '?';
  return source.charAt(0).toUpperCase();
}

/**
 * Where a deal stands against its close date, the way Odoo's kanban reads
 * activities: overdue (red), due within a week (amber), planned (green),
 * or nothing scheduled (grey). Won and lost deals are finished, so they
 * carry no schedule.
 */
export type DealState = 'overdue' | 'soon' | 'planned' | 'none';

export function dealState(deal: Deal, now: number): DealState {
  if (deal.status === 'won' || deal.status === 'lost') return 'none';
  const closeDate = deal.expected_close_date
    ? parseLocalDate(deal.expected_close_date)
    : null;
  if (!closeDate) return 'none';
  const days = Math.round((closeDate.getTime() - startOfToday(now)) / DAY_MS);
  if (days < 0) return 'overdue';
  if (days <= CLOSE_SOON_DAYS) return 'soon';
  return 'planned';
}

const STATE_TEXT: Record<DealState, string> = {
  overdue: 'text-status-critical',
  soon: 'text-status-warning',
  planned: 'text-status-good',
  none: 'text-text-tertiary',
};

/**
 * Deal card, laid out like an Odoo opportunity card: the name in bold,
 * the amount under it, who it is with, and a footer with the schedule
 * clock on the left and the owner on the right. Won and lost deals wear a
 * corner ribbon. The whole card is one button; the chat link sits above
 * the stretched hit area.
 */
export function DealCard({
  deal,
  stage,
  onEdit,
  isOverlay,
  drag,
  now,
}: DealCardProps) {
  const t = useTranslations('Pipelines.card');
  const locale = useLocale();

  const contactLabel =
    deal.contact?.name || deal.contact?.phone || t('noContact');
  const assigneeLabel = deal.assignee?.full_name || null;
  const hasChat = !!deal.conversation_id;
  const closeDate = deal.expected_close_date
    ? parseLocalDate(deal.expected_close_date)
    : null;
  const state = dealState(deal, now);
  const finished = deal.status === 'won' || deal.status === 'lost';

  return (
    <article
      className={cx(
        'group border-border-button-default bg-background-primary-default relative overflow-hidden rounded-lg border p-3 select-none',
        'transition-[transform,border-color,box-shadow] duration-150 ease-(--ease-ui) motion-reduce:transition-none',
        !isOverlay && 'hover:border-border-button-hover hover:shadow-md',
        'has-[:focus-visible]:ring-border-focus-ring has-[:focus-visible]:ring-2',
        finished && 'opacity-90',
        isOverlay && 'border-border-button-active rotate-1 shadow-xl'
      )}
    >
      {isOverlay && (
        <span
          aria-hidden
          className="absolute inset-y-3 start-0 w-1 rounded-full"
          style={{
            backgroundColor:
              stage?.color ?? 'var(--color-border-button-default)',
          }}
        />
      )}

      {finished && (
        <span
          aria-hidden
          className={cx(
            'absolute end-[-30px] top-[10px] w-[100px] rotate-45 py-0.5 text-center text-[10px] font-semibold text-white',
            deal.status === 'won' ? 'bg-status-good' : 'bg-status-critical'
          )}
        >
          {deal.status === 'won' ? t('won') : t('lost')}
        </span>
      )}

      {/* The title is the button, and its overlay span stretches over the
          whole card, so there is one focusable "open this deal" target and
          the chat link below stays a real link. */}
      <h4 className="text-text-primary pe-4 text-sm leading-snug font-semibold">
        <button
          type="button"
          {...drag?.attributes}
          {...drag?.listeners}
          onClick={(e) => {
            // A tap that never moved is a click, not a drag: the mouse
            // sensor needs 5px of travel and the touch sensor a 200ms hold.
            if (isOverlay) return;
            e.stopPropagation();
            onEdit(deal);
          }}
          className="cursor-grab touch-manipulation text-left outline-none active:cursor-grabbing"
        >
          {deal.title}
          <span aria-hidden className="absolute inset-0" />
        </button>
      </h4>

      <p className="text-text-primary mt-0.5 text-[13px] tabular-nums">
        {formatCurrency(deal.value, deal.currency)}
      </p>
      <p className="text-text-secondary mt-0.5 truncate text-xs">
        {contactLabel}
      </p>

      <div className="mt-2.5 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            title={closeDate ? formatShortDate(closeDate, locale, now) : undefined}
            className={cx(
              'inline-flex items-center gap-1 text-[11px] font-medium',
              STATE_TEXT[state]
            )}
          >
            <RiTimeLine className="size-4" aria-hidden />
            {closeDate && (
              <span className="tabular-nums">
                {formatShortDate(closeDate, locale, now)}
              </span>
            )}
          </span>
          {hasChat && (
            <Link
              href={'/inbox?c=' + deal.conversation_id}
              aria-label={t('openChat')}
              title={t('openChat')}
              // relative + z-10 puts the link above the title's stretched
              // hit area, so clicking it opens the chat instead of the deal.
              className="text-foreground-icon-secondary hover:bg-background-tertiary-default hover:text-foreground-icon-primary focus-visible:ring-border-focus-ring relative z-10 flex size-6 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2"
            >
              <RiChat3Line className="size-4" aria-hidden />
            </Link>
          )}
        </div>
        {assigneeLabel && (
          <Avatar
            size="xs"
            color="blue"
            initials={initials(assigneeLabel)}
            title={assigneeLabel}
          />
        )}
      </div>
    </article>
  );
}

function formatShortDate(date: Date, locale: string, now: number): string {
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(
    locale,
    sameYear
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' }
  );
}
