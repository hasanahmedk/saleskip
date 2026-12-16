'use client';

import { useLocale, useTranslations } from 'next-intl';
import { parseISO } from 'date-fns';
import {
  SegmentedControl,
  SegmentedControlItem,
} from '@/components/boardui/base/segmented-control/segmented-control';
import { ProgressTrack } from '@/components/boardui/base/progress/progress';
import {
  Skeleton,
  SkeletonText,
} from '@/components/boardui/base/skeleton/skeleton';
import { BarChart } from '@/components/tremor/bar-chart';
import { formatCompactNumber } from '@/lib/currency';
import type { UsageResponse } from './types';

const WINDOWS = [7, 30, 90] as const;

/**
 * What the agent is costing, and what it is doing the work for.
 *
 * Presentational only — the page owns `days` and the fetched data, so the
 * posture strip above and this panel always describe the same window.
 * Changing the window here moves both.
 */
export function AiUsageCard({
  data,
  loading,
  days,
  onDaysChange,
}: {
  data: UsageResponse | null;
  loading: boolean;
  days: number;
  onDaysChange: (days: number) => void;
}) {
  const t = useTranslations('Agents.usage');
  const locale = useLocale();

  // The category label doubles as the data key so the chart tooltip
  // shows the translated series name.
  const tokensLabel = t('tokens');
  const chartData =
    data?.daily.map((d) => ({
      day: parseISO(d.date).toLocaleDateString(locale, {
        month: 'short',
        day: 'numeric',
      }),
      [tokensLabel]: d.tokens,
    })) ?? [];
  const hasSpend = (data?.totals.total_tokens ?? 0) > 0;

  const autoReplies = data?.by_mode.auto_reply.calls ?? 0;
  const drafts = data?.by_mode.draft.calls ?? 0;
  const totalCalls = autoReplies + drafts;
  const autoShare = totalCalls > 0 ? (autoReplies / totalCalls) * 100 : 0;

  const maxModelTokens = Math.max(
    1,
    ...(data?.by_model.map((m) => m.tokens) ?? [1]),
  );

  return (
    <section className="rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-title-3-medium text-text-primary">
            {t('title')}
          </h2>
          <p className="mt-0.5 max-w-[62ch] text-body-regular text-text-secondary">
            {t('description')}
          </p>
        </div>
        <SegmentedControl
          aria-label={t('windowLabel')}
          selectedKeys={[String(days)]}
          onSelectionChange={(keys) => {
            const next = [...keys][0];
            if (next != null) onDaysChange(Number(next));
          }}
        >
          {WINDOWS.map((w) => (
            <SegmentedControlItem key={w} id={String(w)}>
              {t('window', { days: w })}
            </SegmentedControlItem>
          ))}
        </SegmentedControl>
      </div>

      <div className="px-5 py-5">
        {loading || !data ? (
          <div aria-busy="true" className="space-y-7">
            <div className="flex flex-wrap items-end justify-between gap-8">
              <div className="space-y-2">
                <Skeleton shape="text" className="h-8 w-32" />
                <Skeleton shape="text" className="h-4 w-40" />
              </div>
              <div className="w-full space-y-2 sm:max-w-xs">
                <Skeleton shape="rect" className="h-1.5 w-full rounded-full" />
                <SkeletonText lines={2} lineClassName="h-3.5" />
              </div>
            </div>
            <Skeleton shape="rect" className="h-[200px] w-full" />
          </div>
        ) : !hasSpend ? (
          <div className="max-w-[46ch] py-8">
            <p className="text-body-medium text-text-primary">
              {t('empty', { days: data.window_days })}
            </p>
            <p className="mt-1.5 text-body-regular text-text-secondary">
              {t('emptyHint')}
            </p>
          </div>
        ) : (
          <div className="space-y-7">
            {/* The one number that maps to a bill. Everything else is
                context for it, so it gets the size. */}
            <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
              <div>
                <p className="text-display-4-medium tabular-nums text-text-primary">
                  {formatCompactNumber(data.totals.total_tokens)}
                </p>
                <p className="mt-0.5 text-body-regular text-text-secondary">
                  {t('tokensSpent', { days: data.window_days })}
                </p>
              </div>

              {/* One proportion instead of two identical tiles: the useful
                  read is how much of the work the agent did unattended. */}
              <div className="w-full sm:max-w-xs">
                <ProgressTrack percentage={autoShare} size="sm" />
                <div className="mt-2 flex justify-between gap-4 text-body-regular text-text-secondary">
                  <span>
                    <span className="text-body-medium tabular-nums text-text-primary">
                      {formatCompactNumber(autoReplies)}
                    </span>{' '}
                    {t('autoReply')}
                  </span>
                  <span>
                    <span className="text-body-medium tabular-nums text-text-primary">
                      {formatCompactNumber(drafts)}
                    </span>{' '}
                    {t('drafts')}
                  </span>
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-body-medium text-text-primary">
                {t('tokensPerDay')}
              </h3>
              <BarChart
                data={chartData}
                index="day"
                categories={[tokensLabel]}
                colors={['violet']}
                valueFormatter={(v) => formatCompactNumber(v)}
                showLegend={false}
                yAxisWidth={48}
                className="h-[200px]"
              />
            </div>

            {data.by_model.length > 0 && (
              <div>
                <h3 className="mb-2 text-body-medium text-text-primary">
                  {t('byModel')}
                </h3>
                <ul className="divide-y divide-border">
                  {data.by_model.map((m) => (
                    <li
                      key={`${m.provider}:${m.model}`}
                      className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 py-2.5 sm:grid-cols-[minmax(0,1fr)_8rem_auto]"
                    >
                      <span className="min-w-0 truncate">
                        <span className="font-mono text-caption-1-medium text-text-primary">
                          {m.model}
                        </span>{' '}
                        <span className="text-caption-1-regular text-text-tertiary">
                          {m.provider}
                        </span>
                      </span>
                      <ProgressTrack
                        percentage={(m.tokens / maxModelTokens) * 100}
                        size="sm"
                        className="hidden sm:block"
                      />
                      <span className="flex-shrink-0 text-body-regular tabular-nums text-text-secondary">
                        {t('modelCalls', {
                          tokens: formatCompactNumber(m.tokens),
                          count: m.calls,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {data.truncated && (
              <p className="text-body-regular text-text-secondary">
                {t('partialWindow')}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
