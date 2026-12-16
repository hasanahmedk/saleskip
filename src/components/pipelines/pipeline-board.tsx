'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MouseSensor,
  TouchSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { RiAddLine } from '@remixicon/react';
import { cx } from '@/components/boardui/utils/cx';
import { useAuth } from '@/hooks/use-auth';
import { formatCurrency } from '@/lib/currency';
import { useTranslations } from 'next-intl';
import type { Deal, PipelineStage } from '@/types';
import { DealCard, dealState, type DealState } from './deal-card';

interface PipelineBoardProps {
  stages: PipelineStage[];
  deals: Deal[];
  onDealMoved: (dealId: string, newStageId: string) => void;
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
}

/**
 * How long the card takes to glide from where it was released into its new
 * slot. Under 300ms, and a strong ease-out so it decelerates into place.
 */
const SETTLE_MS = 220;
const SETTLE_EASE = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** Where a card was released, so the instance that mounts in its new
 *  column can start from there instead of teleporting. */
interface Settle {
  dealId: string;
  left: number;
  top: number;
}

/**
 * The board.
 *
 * Columns are fixed-width panels with a hairline edge, a header that
 * carries the stage colour, the name, a mono count and its total, and a
 * quiet add button in the footer. On lg+ each column caps its own height
 * and scrolls internally, so the stage headers never scroll away from the
 * deals they describe.
 *
 * The rail under each header is that stage's share of the value on the
 * board. It is the only chart on the page: the board is the chart.
 */
export function PipelineBoard({
  stages,
  deals,
  onDealMoved,
  onAddDeal,
  onEditDeal,
}: PipelineBoardProps) {
  const { defaultCurrency } = useAuth();
  const [activeDealId, setActiveDealId] = useState<string | null>(null);
  const [settle, setSettle] = useState<Settle | null>(null);

  // One clock for the whole board rather than one per card, so the health
  // pills stay honest without a board full of intervals. Same 60s cadence
  // the inbox list and dashboard use.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const sortedStages = useMemo(
    () => [...stages].sort((a, b) => a.position - b.position),
    [stages]
  );

  const { dealsByStage, stageTotals } = useMemo(() => {
    const map = new Map<string, Deal[]>();
    const totals = new Map<string, number>();
    for (const stage of sortedStages) {
      map.set(stage.id, []);
      totals.set(stage.id, 0);
    }
    for (const deal of deals) {
      const bucket = map.get(deal.stage_id);
      if (!bucket) continue;
      bucket.push(deal);
      const value = Number(deal.value || 0);
      totals.set(deal.stage_id, (totals.get(deal.stage_id) ?? 0) + value);
    }
    return { dealsByStage: map, stageTotals: totals };
  }, [sortedStages, deals]);

  const sensors = useSensors(
    // Mouse: 5px of travel before a press becomes a drag, so a click still
    // opens the deal.
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    // Touch: a 200ms hold. A plain swipe has to keep scrolling the board,
    // which is why the cards are touch-manipulation and not touch-none.
    useSensor(TouchSensor, {
      activationConstraint: { delay: 200, tolerance: 8 },
    }),
    // Keyboard: focus a card, Space to pick up, arrows to move, Space to
    // drop, Escape to cancel.
    useSensor(KeyboardSensor)
  );

  const activeDeal = activeDealId
    ? (deals.find((d) => d.id === activeDealId) ?? null)
    : null;

  const handleSettled = useCallback((dealId: string) => {
    setSettle((current) => (current?.dealId === dealId ? null : current));
  }, []);

  function handleDragStart(event: DragStartEvent) {
    setActiveDealId(String(event.active.id));
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveDealId(null);
    const { active, over } = event;
    if (!over) return;
    const dealId = String(active.id);
    const targetStageId = String(over.id);

    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stage_id === targetStageId) return;
    if (!sortedStages.some((s) => s.id === targetStageId)) return;

    // Remember where the card was let go. The instance that mounts in the
    // target column reads this and glides from here, which is what makes the
    // move read as one motion instead of a jump.
    const from = active.rect.current.translated ?? active.rect.current.initial;
    if (from) setSettle({ dealId, left: from.left, top: from.top });
    onDealMoved(dealId, targetStageId);
  }

  function handleDragCancel() {
    setActiveDealId(null);
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      {/* snap-x + snap-mandatory on mobile so swipes land the next stage
          cleanly at the viewport edge instead of mid-column. Disabled on
          lg+ where the columns are fixed-width and the board is a plain
          horizontal scroller. */}
      <div className="pipeline-scroll flex snap-x snap-mandatory items-start gap-4 overflow-x-auto pb-4 lg:snap-none">
        {sortedStages.map((stage) => {
          const stageDeals = dealsByStage.get(stage.id) ?? [];
          const totalValue = stageTotals.get(stage.id) ?? 0;
          return (
            <StageColumn
              key={stage.id}
              stage={stage}
              deals={stageDeals}
              totalValue={totalValue}
              currency={defaultCurrency}
              now={now}
              settle={settle}
              onSettled={handleSettled}
              isDragging={activeDealId !== null}
              // Deals carry no ordering column, so a drop back on the column
              // a card already lives in changes nothing. Say so by not
              // lighting it up.
              isOwnColumn={activeDeal?.stage_id === stage.id}
              onAddDeal={onAddDeal}
              onEditDeal={onEditDeal}
            />
          );
        })}
      </div>

      {/* No dnd-kit drop animation: it flies the overlay back to the node's
          original rect, which is the wrong place once the card has already
          moved. The card itself does the gliding instead. */}
      <DragOverlay dropAnimation={null}>
        {activeDeal ? (
          <DealCard
            deal={activeDeal}
            stage={
              sortedStages.find((s) => s.id === activeDeal.stage_id) ?? null
            }
            onEdit={() => {}}
            now={now}
            isOverlay
          />
        ) : null}
      </DragOverlay>

      <style jsx>{`
        .pipeline-scroll {
          scroll-behavior: smooth;
        }
        /* On touch devices the peek/snap layout already signals there is
           more to swipe, so the scrollbar is hidden for a clean look.
           On desktop the board can overflow with many stages and there is
           no peek hint, so keep a thin, themed scrollbar visible to make
           the overflow discoverable and usable. */
        @media (hover: none), (pointer: coarse) {
          .pipeline-scroll::-webkit-scrollbar {
            height: 0;
            display: none;
          }
          .pipeline-scroll {
            scrollbar-width: none;
          }
        }
        @media (hover: hover) and (pointer: fine) {
          .pipeline-scroll {
            scrollbar-width: thin;
            scrollbar-color: var(--border) transparent;
          }
          .pipeline-scroll::-webkit-scrollbar {
            height: 8px;
          }
          .pipeline-scroll::-webkit-scrollbar-track {
            background: transparent;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb {
            background-color: var(--border);
            border-radius: 9999px;
          }
          .pipeline-scroll::-webkit-scrollbar-thumb:hover {
            background-color: var(--muted-foreground);
          }
        }
      `}</style>
    </DndContext>
  );
}

function StageColumn({
  stage,
  deals,
  totalValue,
  currency,
  now,
  settle,
  onSettled,
  isDragging,
  isOwnColumn,
  onAddDeal,
  onEditDeal,
}: {
  stage: PipelineStage;
  deals: Deal[];
  totalValue: number;
  currency: string;
  now: number;
  settle: Settle | null;
  onSettled: (dealId: string) => void;
  isDragging: boolean;
  isOwnColumn: boolean;
  onAddDeal: (stageId: string) => void;
  onEditDeal: (deal: Deal) => void;
}) {
  const t = useTranslations('Pipelines.board');
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  // A column only lights up when dropping there would actually change
  // something.
  const isValidTarget = isOver && !isOwnColumn;

  // Odoo-style progress bar: the column split by schedule state. Clicking
  // a segment narrows the column to that state; clicking it again clears.
  const [stateFilter, setStateFilter] = useState<DealState | null>(null);
  const stateCounts = useMemo(() => {
    const c: Record<DealState, number> = {
      overdue: 0,
      soon: 0,
      planned: 0,
      none: 0,
    };
    for (const d of deals) c[dealState(d, now)] += 1;
    return c;
  }, [deals, now]);
  const shown = stateFilter
    ? deals.filter((d) => dealState(d, now) === stateFilter)
    : deals;
  const shownTotal = stateFilter
    ? shown.reduce((sum, d) => sum + Number(d.value || 0), 0)
    : totalValue;
  const SEGMENTS: { key: DealState; bar: string; label: string }[] = [
    { key: 'planned', bar: 'bg-status-good', label: t('segPlanned') },
    { key: 'soon', bar: 'bg-status-warning', label: t('segSoon') },
    { key: 'overdue', bar: 'bg-status-critical', label: t('segOverdue') },
    { key: 'none', bar: 'bg-border-button-hover', label: t('segNone') },
  ];

  return (
    // On mobile each column is w-[85vw] (capped at the desktop width) so the
    // next column's edge peeks in. On lg+ the columns are a fixed 324px and
    // cap their own height so the header stays with its deals.
    <section
      id={'stage-' + stage.id}
      aria-label={stage.name}
      className={cx(
        'group/col flex w-[85vw] max-w-[324px] min-w-[260px] shrink-0 snap-start flex-col rounded-xl transition-colors duration-150',
        'bg-background-secondary-default',
        'lg:max-h-[calc(100dvh-12rem)] lg:w-[324px] lg:max-w-none lg:snap-none',
        isValidTarget && 'ring-primary/40 ring-2'
      )}
    >
      <header className="flex shrink-0 flex-col gap-2 px-3 pt-3 pb-2">
        <div className="flex items-center gap-2">
          <span
            aria-hidden
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: stage.color }}
          />
          <h3 className="text-text-primary min-w-0 truncate text-sm font-semibold">
            {stage.name}
          </h3>
          <button
            type="button"
            onClick={() => onAddDeal(stage.id)}
            aria-label={t('addDeal')}
            title={t('addDeal')}
            className="text-foreground-icon-secondary hover:bg-background-tertiary-default hover:text-foreground-icon-primary focus-visible:ring-border-focus-ring ms-auto flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-2"
          >
            <RiAddLine className="size-4" aria-hidden />
          </button>
        </div>

        <div className="flex h-1.5 gap-0.5 overflow-hidden rounded-full">
          {deals.length === 0 ? (
            <span className="bg-background-tertiary-default h-full w-full rounded-full" />
          ) : (
            SEGMENTS.filter((sg) => stateCounts[sg.key] > 0).map((sg) => (
              <button
                key={sg.key}
                type="button"
                title={sg.label + ' · ' + stateCounts[sg.key]}
                aria-label={sg.label + ' · ' + stateCounts[sg.key]}
                aria-pressed={stateFilter === sg.key}
                onClick={() =>
                  setStateFilter((cur) => (cur === sg.key ? null : sg.key))
                }
                style={{ flexGrow: stateCounts[sg.key] }}
                className={cx(
                  'h-full min-w-1 cursor-pointer outline-none transition-opacity focus-visible:ring-2 focus-visible:ring-border-focus-ring',
                  sg.bar,
                  stateFilter && stateFilter !== sg.key && 'opacity-30'
                )}
              />
            ))
          )}
        </div>

        <div className="text-text-secondary flex items-baseline justify-between text-xs">
          <span className="tabular-nums">
            {stateFilter ? shown.length + ' / ' + deals.length : deals.length}
          </span>
          <span className="text-text-primary font-medium tabular-nums">
            {formatCurrency(shownTotal, currency)}
          </span>
        </div>
      </header>

      <div
        ref={setNodeRef}
        className="flex min-h-[120px] flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2"
      >
        {shown.map((deal) => (
          <DraggableDealCard
            key={deal.id}
            deal={deal}
            stage={stage}
            now={now}
            settle={settle}
            onSettled={onSettled}
            onEdit={onEditDeal}
          />
        ))}

        {/* Deals have no ordering column, so a drop always appends. */}
        {isValidTarget && (
          <span aria-hidden className="bg-primary my-1 h-1 rounded-full" />
        )}

        {shown.length === 0 && !isValidTarget && (
          <p className="text-text-tertiary px-4 py-8 text-center text-xs">
            {isDragging ? t('dropDealHere') : t('noDeals')}
          </p>
        )}
      </div>
    </section>
  );
}

function DraggableDealCard({
  deal,
  stage,
  now,
  settle,
  onSettled,
  onEdit,
}: {
  deal: Deal;
  stage: PipelineStage;
  now: number;
  settle: Settle | null;
  onSettled: (dealId: string) => void;
  onEdit: (deal: Deal) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: deal.id,
  });
  const nodeRef = useRef<HTMLDivElement | null>(null);

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      nodeRef.current = node;
      setNodeRef(node);
    },
    [setNodeRef]
  );

  // FLIP. This instance mounts in the destination column, so it is already
  // laid out in its new slot when this runs. Measure that, start the card
  // from where it was released, and let the browser carry it home. Runs
  // before paint, so there is never a frame where it sits in both places.
  useLayoutEffect(() => {
    if (!settle || settle.dealId !== deal.id) return;
    const el = nodeRef.current;
    if (!el) {
      onSettled(deal.id);
      return;
    }
    const to = el.getBoundingClientRect();
    const dx = settle.left - to.left;
    const dy = settle.top - to.top;
    const reduce = window.matchMedia(
      '(prefers-reduced-motion: reduce)'
    ).matches;
    // Nothing to carry, or the reader asked for less motion: the card is
    // already where it belongs.
    if (reduce || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) {
      onSettled(deal.id);
      return;
    }
    const animation = el.animate(
      [
        { transform: 'translate(' + dx + 'px, ' + dy + 'px)' },
        { transform: 'translate(0px, 0px)' },
      ],
      { duration: SETTLE_MS, easing: SETTLE_EASE }
    );
    animation.onfinish = () => onSettled(deal.id);
    return () => animation.cancel();
  }, [settle, deal.id, onSettled]);

  return (
    // The ref goes on the wrapper (dnd-kit measures the draggable box) and
    // the listeners go on the card's own title button, so a card has
    // exactly one focusable element that both opens the deal and picks it
    // up. The source card drops back and tilts, the overlay carries the
    // solid copy.
    <div
      ref={setRefs}
      className={cx(
        'transition-[transform,opacity] duration-150 ease-(--ease-ui) motion-reduce:transition-none',
        isDragging && 'scale-[0.98] rotate-1 opacity-40'
      )}
    >
      <DealCard
        deal={deal}
        stage={stage}
        now={now}
        onEdit={onEdit}
        drag={{ attributes, listeners }}
      />
    </div>
  );
}
