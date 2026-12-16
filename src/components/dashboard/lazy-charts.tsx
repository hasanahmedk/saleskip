'use client'

import dynamic from 'next/dynamic'

import { Skeleton } from '@/components/boardui/base/skeleton/skeleton'

/**
 * recharts is ~600 KB uncompressed. Every chart consumer imports through
 * here so the library lands in async chunks instead of the dashboard's
 * first-load bundle. Charts need a measured container anyway, so there is
 * nothing useful to server-render.
 */
const cardFallback = () => <Skeleton className="h-72 w-full rounded-xl" />

export const MessageVolumeCard = dynamic(
  () => import('./message-volume-card').then((m) => m.MessageVolumeCard),
  { ssr: false, loading: cardFallback },
)
export const ResponseTimeCard = dynamic(
  () => import('./analytics-charts').then((m) => m.ResponseTimeCard),
  { ssr: false, loading: cardFallback },
)
export const DealsValueCard = dynamic(
  () => import('./analytics-charts').then((m) => m.DealsValueCard),
  { ssr: false, loading: cardFallback },
)
export const AiUsageCard = dynamic(
  () => import('./analytics-charts').then((m) => m.AiUsageCard),
  { ssr: false, loading: cardFallback },
)
export const Sparkline = dynamic(
  () => import('./sparkline').then((m) => m.Sparkline),
  { ssr: false, loading: () => <div className="h-9 w-full" aria-hidden /> },
)
