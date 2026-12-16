'use client';

import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { formatCompactNumber } from '@/lib/currency';
import {
  derivePosture,
  providerLabel,
  type AiConfigResponse,
  type UsageResponse,
} from './types';

/**
 * The agent's live posture — the one thing on this page that has to be
 * read before anything else.
 *
 * Every other screen in the app opens with an icon and a title. This one
 * opens with what the agent is doing, because the agent acts on the
 * account's customers: "is it answering them right now?" is the question
 * that brings someone here, and it should not cost a click.
 *
 * The dot is the only ambient motion in the app, and only while the agent
 * is live (see src/styles/agent-status.css).
 */
export function AgentPosture({
  config,
  agents = [],
  loading,
  usage,
  usageLoading,
  canViewUsage,
  onConfigure,
}: {
  config: AiConfigResponse | null;
  agents?: { name: string; role?: string; is_active: boolean }[];
  loading: boolean;
  usage: UsageResponse | null;
  usageLoading: boolean;
  canViewUsage: boolean;
  onConfigure: () => void;
}) {
  const t = useTranslations('Agents.posture');
  const responders = agents.filter(
    (a) => a.is_active && (a.role ?? 'responder') === 'responder'
  );
  const specialists = agents.filter(
    (a) => a.is_active && a.role === 'specialist'
  );
  const base = derivePosture(config);
  // Routed agents answer on their own; they count even when no default
  // agent was set up in Setup.
  const posture =
    (base === 'none' || base === 'off') && responders.length > 0
      ? 'live'
      : base;
  const viaAgents = posture === 'live' && base !== 'live';
  const provider = providerLabel(config?.provider);

  if (loading) {
    return (
      <section
        aria-busy="true"
        className="border-border bg-card rounded-2xl border px-5 py-5"
      >
        <div className="flex items-center gap-2.5">
          <span className="bg-muted-foreground/25 size-2.5 shrink-0 rounded-full" />
          <span className="bg-muted h-5 w-48 animate-pulse rounded" />
        </div>
        <p className="text-muted-foreground mt-2 text-sm">{t('loading')}</p>
      </section>
    );
  }

  const title = t(`${posture}Title` as const);
  // `none` and `off` explain the gap and point at the fix. `drafts` and
  // `live` are both working states, so neither gets a body paragraph —
  // the detail line below already says everything that matters.
  const body =
    posture === 'none' || posture === 'off'
      ? t(`${posture}Body` as const)
      : null;
  const action = posture === 'live' ? null : t(`${posture}Action` as const);

  const autoReplies = usage?.by_mode.auto_reply.calls ?? 0;
  const drafts = usage?.by_mode.draft.calls ?? 0;
  const hasActivity = autoReplies + drafts > 0;

  return (
    <section className="border-border-button-default bg-background-secondary-default flex flex-col gap-4 rounded-2xl border p-5 @3xl:flex-row @3xl:items-center @3xl:justify-between @3xl:gap-8">
      <div className="flex min-w-0 items-start gap-3">
        <span className="relative mt-2 flex size-2.5 shrink-0">
          {posture === 'live' && (
            <span className="status-pulse bg-status-good absolute inset-0 rounded-full" />
          )}
          <span
            className={cn(
              'relative size-2.5 rounded-full',
              posture === 'live' && 'bg-status-good',
              posture === 'drafts' && 'bg-status-warning',
              posture === 'off' && 'bg-muted-foreground/40',
              posture === 'none' && 'ring-muted-foreground/40 ring-1 ring-inset'
            )}
          />
        </span>
        <div className="min-w-0">
          <h2 className="text-title-3-semibold text-text-primary">
            {viaAgents ? t('agentsTitle', { count: responders.length }) : title}
          </h2>
          {viaAgents ? (
            <p className="text-text-secondary mt-0.5 text-sm">
              {responders.map((a) => a.name).join(', ')}
              {specialists.length > 0 &&
                ` · ${t('specialistsAside', { count: specialists.length })}`}
            </p>
          ) : (
            <>
              {body && (
                <p className="text-text-secondary mt-0.5 max-w-[60ch] text-sm">
                  {body}
                </p>
              )}
              {posture !== 'none' && (
                <p className="text-text-secondary mt-0.5 flex flex-wrap items-baseline gap-x-1.5 text-sm">
                  {provider && <span>{provider}</span>}
                  {config?.model && (
                    <span className="text-foreground/80 font-mono text-xs">
                      {config.model}
                    </span>
                  )}
                  {posture === 'live' && (
                    <span>
                      {t('cap', {
                        count: config?.auto_reply_max_per_conversation ?? 1,
                      })}
                    </span>
                  )}
                </p>
              )}
            </>
          )}
          {action && !viaAgents && (
            <Button onClick={onConfigure} size="sm" className="mt-3">
              {action}
            </Button>
          )}
        </div>
      </div>

      {canViewUsage && (
        <dl
          className={cn(
            'grid shrink-0 grid-cols-3 gap-2 @3xl:min-w-[26rem]',
            usageLoading && 'opacity-60'
          )}
        >
          <Figure
            label={t('autoReplies')}
            value={formatCompactNumber(autoReplies)}
          />
          <Figure label={t('drafts')} value={formatCompactNumber(drafts)} />
          <Figure
            label={t('tokens')}
            value={formatCompactNumber(usage?.totals.total_tokens ?? 0)}
          />
          <p className="text-text-tertiary col-span-3 text-xs">
            {hasActivity
              ? t('window', { days: usage?.window_days ?? 30 })
              : t('noUsageYet')}
          </p>
        </dl>
      )}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-background-tertiary-default/50 rounded-xl px-3 py-2.5">
      <dd className="text-title-3-semibold text-text-primary tabular-nums">
        {value}
      </dd>
      <dt className="text-text-secondary text-xs">{label}</dt>
    </div>
  );
}
