import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type PostureTone = 'good' | 'warning' | 'critical' | 'idle' | 'none';

export interface PostureFigure {
  label: string;
  value: string;
}

/**
 * The opening block of a page: what state is this thing in right now?
 *
 * It is the page-level sibling of the agents page's posture (see
 * src/components/agents/agent-posture.tsx) and follows the same shape:
 * one state dot, one line that says the state, two to four key numbers,
 * one next action. It replaces the generic "description + toolbar" row,
 * which told you what the page *is* (you already know, you navigated
 * here) instead of what it is *doing*.
 *
 * `pulse` is the shared status-pulse and is only for a thing that is
 * running right now (a broadcast mid-send). It is never decoration, and
 * it is the only ambient motion in the app.
 *
 * While data loads the block keeps its shape (placeholder title, dashes
 * for figures), so numbers arriving do not push the page content down.
 */
export function PagePosture({
  tone,
  pulse = false,
  title,
  detail,
  figures = [],
  action,
  secondary,
  loading = false,
  compact = false,
  className,
}: {
  tone: PostureTone;
  pulse?: boolean;
  title: string;
  detail?: ReactNode;
  figures?: PostureFigure[];
  /** The one next action: a primary button. */
  action?: ReactNode;
  /** Quiet follow-ups that live beside the action, never louder than it. */
  secondary?: ReactNode;
  loading?: boolean;
  /**
   * Tighter block for work surfaces that need the screen (the inbox): the
   * action stays beside the title on phones and the figures sit closer.
   */
  compact?: boolean;
  className?: string;
}) {
  return (
    <section
      aria-busy={loading || undefined}
      className={cn(
        'rounded-2xl border border-border bg-card px-5 py-5',
        compact && 'px-4 py-3 sm:px-5 sm:py-4',
        className,
      )}
    >
      <div
        className={cn(
          'flex gap-4 sm:items-start sm:justify-between',
          compact ? 'items-start' : 'flex-col sm:flex-row',
        )}
      >
        <div
          className={cn(
            'flex min-w-0 items-start gap-2.5',
            compact && 'flex-1 sm:flex-none',
          )}
        >
          <span className="relative mt-1.5 flex size-2.5 shrink-0" aria-hidden>
            {pulse && !loading && (
              <span className="status-pulse absolute inset-0 rounded-full bg-status-good" />
            )}
            <span
              className={cn(
                'relative size-2.5 rounded-full',
                loading && 'bg-muted-foreground/25',
                !loading && tone === 'good' && 'bg-status-good',
                !loading && tone === 'warning' && 'bg-status-warning',
                !loading && tone === 'critical' && 'bg-status-critical',
                !loading && tone === 'idle' && 'bg-muted-foreground/40',
                !loading &&
                  tone === 'none' &&
                  'ring-1 ring-inset ring-muted-foreground/40',
              )}
            />
          </span>
          <div className="min-w-0">
            {loading ? (
              <span className="block h-6 w-48 rounded bg-muted" />
            ) : (
              <h2 className="text-lg font-medium leading-6 tracking-tight text-foreground [overflow-wrap:anywhere]">
                {title}
              </h2>
            )}
            {detail &&
              (loading ? (
                <span className="mt-1 block h-5 w-64 max-w-full rounded bg-muted/60" />
              ) : (
                <p className="mt-1 max-w-[60ch] text-sm text-muted-foreground [overflow-wrap:anywhere]">
                  {detail}
                </p>
              ))}
          </div>
        </div>

        {(action || secondary) && (
          // While loading the real controls are laid out invisibly, so the
          // block has exactly the height they will have (they wrap on
          // phones) and nothing moves when the data lands.
          <div
            className={cn(
              'flex shrink-0 flex-wrap items-center gap-2',
              loading && 'invisible',
            )}
            inert={loading || undefined}
          >
            {secondary}
            {action}
          </div>
        )}
      </div>

      {figures.length > 0 && (
        <dl
          className={cn(
            'mt-4 grid grid-cols-2 items-baseline gap-x-6 gap-y-2 border-t border-border pt-3.5 text-sm',
            'sm:flex sm:flex-wrap',
            compact && 'mt-3 gap-x-4 pt-3 sm:mt-4 sm:gap-x-6 sm:pt-3.5',
            loading && 'opacity-60',
          )}
        >
          {figures.map((f, i) => (
            <div key={`${f.label}-${i}`} className="flex min-w-0 flex-wrap items-baseline gap-x-1.5">
              <dd className="text-base font-medium tabular-nums text-foreground">
                {loading ? '-' : <bdi>{f.value}</bdi>}
              </dd>
              <dt className="text-muted-foreground">{f.label}</dt>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
