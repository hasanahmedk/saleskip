'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { RiContactsLine, RiMoneyDollarCircleLine, RiRobot2Line, RiTimerFlashLine } from '@remixicon/react'
import { useFormatter, useTranslations } from 'next-intl'

import { Button } from '@/components/boardui/base/buttons/button'
import { createClient } from '@/lib/supabase/client'
import { formatCurrency } from '@/lib/currency'
import { loadAnalytics, num, type DashboardAnalytics } from '@/lib/dashboard/analytics'
import { browserTimeZone, compare, type OverviewRange } from '@/lib/dashboard/overview'
import {
  ActivityHeatmapCard,
  BroadcastFunnelCard,
  ConversationStatusCard,
  TemplatePerformanceCard,
} from './analytics-breakdowns'
import { AiUsageCard, DealsValueCard, ResponseTimeCard, Sparkline } from './lazy-charts'
import { KpiTile, KpiTileSkeleton } from './kpi-tile'
import { useFormatDuration } from './use-format-duration'

const POLL_MS = 120_000

export function AnalyticsSection({ range, currency }: { range: OverviewRange; currency: string }) {
  const t = useTranslations('Dashboard.analytics')
  const [data, setData] = useState<DashboardAnalytics | null>(null)
  const [failed, setFailed] = useState(false)
  const requestRef = useRef(0)

  const refresh = useCallback((days: OverviewRange) => {
    const request = ++requestRef.current
    loadAnalytics(createClient(), days, browserTimeZone())
      .then((next) => {
        if (request !== requestRef.current) return
        setData(next)
        setFailed(false)
      })
      .catch((err) => {
        if (request !== requestRef.current) return
        console.error('[dashboard] analytics failed:', err)
        setFailed(true)
      })
  }, [])

  useEffect(() => {
    refresh(range)
  }, [range, refresh])

  useEffect(() => {
    const tick = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh(range)
    }, POLL_MS)
    return () => window.clearInterval(tick)
  }, [range, refresh])

  const current = data?.days === range ? data : null

  if (failed && !current) {
    return (
      <section className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border-button-default py-12 text-center">
        <p className="text-body-regular text-text-secondary">{t('loadFailed')}</p>
        <Button variant="secondary" size="small" onClick={() => refresh(range)}>
          {t('retry')}
        </Button>
      </section>
    )
  }

  return (
    <section className="space-y-4" aria-labelledby="dashboard-analytics-heading">
      <div>
        <h2 id="dashboard-analytics-heading" className="text-title-3-semibold text-text-primary">
          {t('title')}
        </h2>
        <p className="text-body-2-regular text-text-secondary">{t('description')}</p>
      </div>

      <AnalyticsKpis data={current} currency={currency} range={range} />

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        <ResponseTimeCard data={current} />
        <DealsValueCard data={current} currency={currency} />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        <ConversationStatusCard data={current} />
        <ActivityHeatmapCard data={current} />
        <div className="lg:col-span-2 2xl:col-span-1">
          <BroadcastFunnelCard data={current} />
        </div>
      </div>

      <div className={current?.ai || !current ? 'grid grid-cols-1 gap-4 xl:grid-cols-2' : 'grid grid-cols-1 gap-4'}>
        <TemplatePerformanceCard data={current} />
        {current && !current.ai ? null : <AiUsageCard data={current} />}
      </div>
    </section>
  )
}

function AnalyticsKpis({
  data,
  currency,
  range,
}: {
  data: DashboardAnalytics | null
  currency: string
  range: OverviewRange
}) {
  const t = useTranslations('Dashboard.analytics.kpi')
  const format = useFormatter()
  const formatDuration = useFormatDuration()

  if (!data) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <KpiTileSkeleton key={i} />
        ))}
      </div>
    )
  }

  const comparisonLabel = t(`vsPrevious.${range}`)
  const compact = (v: number) => format.number(v, { notation: 'compact', maximumFractionDigits: 1 })
  const { response, contacts, deals, ai } = data
  const firstResponse = response.firstResponse == null ? null : num(response.firstResponse)
  const firstResponsePrevious = response.firstResponsePrevious == null ? null : num(response.firstResponsePrevious)
  const newContacts = contacts.series.reduce((sum, p) => sum + num(p.n), 0)
  const lostValue = num(deals.lostValue)

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <KpiTile
        icon={RiTimerFlashLine}
        tone="orange"
        title={t('firstResponse')}
        info={t('firstResponseInfo')}
        value={firstResponse == null ? t('none') : formatDuration(firstResponse)}
        change={compare(firstResponse, firstResponsePrevious, true)}
        comparisonLabel={comparisonLabel}
        footer={<Spacer>{t('firstResponseHint')}</Spacer>}
      />
      <KpiTile
        icon={RiContactsLine}
        tone="blue"
        title={t('newContacts')}
        info={t('newContactsInfo')}
        value={format.number(newContacts)}
        unit={t('ofTotal', { total: format.number(num(contacts.total)) })}
        change={compare(newContacts, num(contacts.previous))}
        comparisonLabel={comparisonLabel}
        footer={<Sparkline values={contacts.series.map((p) => num(p.n))} />}
      />
      <KpiTile
        icon={RiMoneyDollarCircleLine}
        tone="pink"
        title={t('lostValue')}
        info={t('lostValueInfo')}
        value={formatCurrency(lostValue, currency)}
        change={compare(lostValue, num(deals.lostValuePrevious), true)}
        comparisonLabel={comparisonLabel}
        footer={<Sparkline values={deals.series.map((p) => num(p.lostValue))} />}
      />
      {ai ? (
        <KpiTile
          icon={RiRobot2Line}
          tone="purple"
          title={t('aiTokens')}
          info={t('aiTokensInfo')}
          value={compact(num(ai.tokens))}
          unit={t('aiCalls', { calls: format.number(num(ai.calls)) })}
          change={compare(num(ai.tokens), num(ai.tokensPrevious), true)}
          comparisonLabel={comparisonLabel}
          footer={<Sparkline values={ai.series.map((p) => num(p.tokens))} />}
        />
      ) : null}
    </div>
  )
}

function Spacer({ children }: { children: React.ReactNode }) {
  return <p className="pt-3 text-body-2-regular text-text-secondary">{children}</p>
}
