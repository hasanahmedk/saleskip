'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { RiAddLine, RiArrowDownSLine, RiBriefcaseLine, RiBroadcastLine, RiFlashlightLine, RiUserAddLine } from '@remixicon/react'
import { useTranslations } from 'next-intl'

import { buttonStyles } from '@/components/boardui/base/buttons/button'
import {
  Dropdown,
  DropdownGroup,
  DropdownItem,
  DropdownPopover,
  DropdownTrigger,
} from '@/components/boardui/base/dropdown/dropdown'
import { SegmentedControl, SegmentedControlItem } from '@/components/boardui/base/segmented-control/segmented-control'
import { PagePosture, type PostureTone } from '@/components/layout/page-posture'
import { cx } from '@/components/boardui/utils/cx'
import {
  OVERVIEW_RANGES,
  minutesBetween,
  needsSetup,
  type DashboardOverview,
  type OverviewRange,
} from '@/lib/dashboard/overview'
import { useFormatDuration } from './use-format-duration'
import { WhatsAppHealthChip } from './whatsapp-health-chip'

const NEW_ITEMS = [
  { key: 'newContact', href: '/contacts', icon: RiUserAddLine },
  { key: 'newDeal', href: '/pipelines', icon: RiBriefcaseLine },
  { key: 'newBroadcast', href: '/broadcasts/new', icon: RiBroadcastLine },
  { key: 'newAutomation', href: '/automations/new', icon: RiFlashlightLine },
] as const

function partOfDay(date: Date): 'morning' | 'afternoon' | 'evening' {
  const h = date.getHours()
  if (h < 12) return 'morning'
  if (h < 18) return 'afternoon'
  return 'evening'
}

export function OverviewHeader({
  data,
  now,
  name,
  range,
  onRangeChange,
}: {
  data: DashboardOverview | null
  now: number
  name: string | null
  range: OverviewRange
  onRangeChange: (range: OverviewRange) => void
}) {
  const t = useTranslations('Dashboard.overview.header')
  const router = useRouter()
  const formatDuration = useFormatDuration()
  const firstName = name?.trim().split(/\s+/)[0] || null

  let context: string | null = null
  if (data) {
    const a = data.attention
    if (needsSetup(data.setup)) context = t('contextSetup')
    else if (a.waiting > 0 && a.oldestWaitingSince)
      context = t('contextWaiting', {
        count: a.waiting,
        wait: formatDuration(minutesBetween(a.oldestWaitingSince, now)),
      })
    else context = t('contextClear')
  }

  const [menuOpen, setMenuOpen] = useState(false)

  // Tone follows how bad the queue is: past the reply target is critical,
  // anyone waiting is a warning, an empty queue is good.
  const a = data?.attention
  const tone: PostureTone = !data
    ? 'idle'
    : needsSetup(data.setup)
      ? 'none'
      : a && a.waitingOverTarget > 0
        ? 'critical'
        : a && a.waiting > 0
          ? 'warning'
          : 'good'

  return (
    <PagePosture
      tone={tone}
      loading={!data}
      title={context ?? ''}
      detail={
        firstName
          ? t(`greeting.${partOfDay(new Date(now))}`, { name: firstName })
          : t(`greetingNoName.${partOfDay(new Date(now))}`)
      }
      secondary={
        <>
          <WhatsAppHealthChip />
          <SegmentedControl
            aria-label={t('rangeLabel')}
            selectedKeys={[String(range)]}
            onSelectionChange={(keys) => {
              const next = [...keys][0]
              if (next != null) onRangeChange(Number(next) as OverviewRange)
            }}
          >
            {OVERVIEW_RANGES.map((r) => (
              <SegmentedControlItem key={r} id={String(r)}>
                {t(`range.${r}`)}
              </SegmentedControlItem>
            ))}
          </SegmentedControl>
        </>
      }
      action={
        <Dropdown isOpen={menuOpen} onOpenChange={setMenuOpen}>
          <DropdownTrigger
            className={cx(buttonStyles.base, buttonStyles.size.small, buttonStyles.variant.primary)}
          >
            <RiAddLine className={buttonStyles.icon.small} aria-hidden />
            <span className={buttonStyles.label.small}>{t('new')}</span>
            <RiArrowDownSLine className={buttonStyles.icon.small} aria-hidden />
          </DropdownTrigger>
          <DropdownPopover aria-label={t('new')} placement="bottom end" variant="compact" className="w-48">
            <DropdownGroup>
              {NEW_ITEMS.map(({ key, href, icon: Icon }) => (
                <DropdownItem
                  key={key}
                  onSelect={() => {
                    setMenuOpen(false)
                    router.push(href)
                  }}
                >
                  <Icon className="size-5 shrink-0 text-foreground-icon-primary" aria-hidden />
                  {t(key)}
                </DropdownItem>
              ))}
            </DropdownGroup>
          </DropdownPopover>
        </Dropdown>
      }
    />
  )
}
