import { describe, expect, it, vi } from 'vitest'
import {
  broadcastFunnel,
  buildHeatmap,
  busiestCell,
  hasDealsData,
  hasResponseData,
  heatLevel,
  loadAnalytics,
  num,
  rate,
  statusSegments,
  templateRows,
  type DashboardAnalytics,
} from './analytics'

describe('buildHeatmap', () => {
  it('fills a 7x24 grid and tracks max and total', () => {
    const map = buildHeatmap([
      [0, 9, 4],
      [0, 9, 2],
      [6, 23, 5],
    ])
    expect(map.rows).toHaveLength(7)
    expect(map.rows[0]).toHaveLength(24)
    expect(map.rows[0][9]).toBe(6)
    expect(map.max).toBe(6)
    expect(map.total).toBe(11)
  })

  it('ignores out-of-range cells', () => {
    const map = buildHeatmap([
      [7, 1, 3],
      [1, 24, 3],
      [-1, 0, 3],
    ])
    expect(map.total).toBe(0)
    expect(busiestCell(map)).toBeNull()
  })

  it('finds the busiest cell', () => {
    expect(busiestCell(buildHeatmap([[2, 14, 3], [4, 10, 8]]))).toEqual({ day: 4, hour: 10, count: 8 })
  })
})

describe('heatLevel', () => {
  it('buckets by share of the max', () => {
    expect(heatLevel(0, 10)).toBe(0)
    expect(heatLevel(1, 10)).toBe(1)
    expect(heatLevel(3, 10)).toBe(2)
    expect(heatLevel(6, 10)).toBe(3)
    expect(heatLevel(10, 10)).toBe(4)
    expect(heatLevel(5, 0)).toBe(0)
  })
})

describe('broadcastFunnel', () => {
  it('computes step rates and bar shares', () => {
    const steps = broadcastFunnel({ sent: 200, delivered: 180, read: 90, replied: 18 })
    expect(steps.map((s) => s.count)).toEqual([200, 180, 90, 18])
    expect(steps[1].rateOfPrevious).toBeCloseTo(0.9)
    expect(steps[2].rateOfPrevious).toBeCloseTo(0.5)
    expect(steps[3].share).toBeCloseTo(0.09)
  })

  it('never lets a later step exceed the previous one', () => {
    const steps = broadcastFunnel({ sent: 10, delivered: 12, read: 11, replied: 0 })
    expect(steps.map((s) => s.count)).toEqual([10, 10, 10, 0])
  })

  it('handles an empty period', () => {
    const steps = broadcastFunnel({ sent: 0, delivered: 0, read: 0, replied: 0 })
    expect(steps.every((s) => s.share === 0)).toBe(true)
    expect(steps[0].rateOfPrevious).toBeNull()
    expect(steps[1].rateOfPrevious).toBeNull()
  })
})

describe('templateRows', () => {
  it('derives delivery, read and failure rates', () => {
    const [row] = templateRows([{ name: 'a', sent: 10, delivered: 8, read: 4, failed: 1 }])
    expect(row.deliveryRate).toBeCloseTo(0.8)
    expect(row.readRate).toBeCloseTo(0.5)
    expect(row.failureRate).toBeCloseTo(0.1)
  })

  it('returns null rates when nothing was delivered', () => {
    const [row] = templateRows([{ name: 'a', sent: 0, delivered: 0, read: 0, failed: 0 }])
    expect(row.deliveryRate).toBeNull()
    expect(row.readRate).toBeNull()
  })
})

describe('statusSegments', () => {
  it('returns shares that sum to 1', () => {
    const segs = statusSegments({ open: 2, pending: 1, closed: 1 })
    expect(segs.map((s) => s.share)).toEqual([0.5, 0.25, 0.25])
  })

  it('is all zero with no conversations', () => {
    expect(statusSegments({ open: 0, pending: 0, closed: 0 }).every((s) => s.share === 0)).toBe(true)
  })
})

describe('helpers', () => {
  it('num normalises numeric strings and garbage', () => {
    expect(num('6056.00')).toBe(6056)
    expect(num(null)).toBe(0)
    expect(num(undefined)).toBe(0)
    expect(num('x')).toBe(0)
  })

  it('rate guards against zero denominators', () => {
    expect(rate(1, 0)).toBeNull()
    expect(rate(1, 4)).toBe(0.25)
  })

  it('detects empty response and deals series', () => {
    expect(
      hasResponseData({
        series: [{ t: 'a', median: null, firstResponse: null, replies: 0 }],
        median: null,
        medianPrevious: null,
        firstResponse: null,
        firstResponsePrevious: null,
      }),
    ).toBe(false)
    expect(
      hasResponseData({
        series: [{ t: 'a', median: 3, firstResponse: null, replies: 1 }],
        median: 3,
        medianPrevious: null,
        firstResponse: null,
        firstResponsePrevious: null,
      }),
    ).toBe(true)
    expect(
      hasDealsData({
        series: [{ t: 'a', won: 0, lost: 0, wonValue: 0, lostValue: 0 }],
        wonValuePrevious: 0,
        lostValue: 0,
        lostValuePrevious: 0,
      }),
    ).toBe(false)
  })
})

describe('loadAnalytics', () => {
  it('calls the RPC with range and time zone', async () => {
    const payload = { days: 7 } as unknown as DashboardAnalytics
    const rpc = vi.fn().mockResolvedValue({ data: payload, error: null })
    const out = await loadAnalytics({ rpc } as never, 7, 'UTC')
    expect(rpc).toHaveBeenCalledWith('dashboard_analytics', { p_days: 7, p_tz: 'UTC' })
    expect(out).toBe(payload)
  })

  it('throws the RPC error', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: new Error('boom') })
    await expect(loadAnalytics({ rpc } as never, 7, 'UTC')).rejects.toThrow('boom')
  })
})
