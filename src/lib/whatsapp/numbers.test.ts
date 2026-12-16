import { describe, expect, it } from 'vitest'
import { conversationNumberId, selectNumber } from './numbers'

type Call = { col: string; val: unknown }

/** A chainable fake: rows are returned for the first matching `id`, else the default row. */
function fakeDb(rows: Array<{ id: string; is_default: boolean }>, convNumber: string | null = null) {
  const make = (table: string) => {
    const filters: Call[] = []
    const chain: Record<string, unknown> = {}
    chain.select = () => chain
    chain.eq = (col: string, val: unknown) => {
      filters.push({ col, val })
      return chain
    }
    const resolve = () => {
      if (table === 'conversations') {
        return { data: { whatsapp_config_id: convNumber }, error: null }
      }
      const id = filters.find((f) => f.col === 'id')?.val
      const wantDefault = filters.some((f) => f.col === 'is_default')
      const row = id
        ? rows.find((r) => r.id === id)
        : wantDefault
          ? rows.find((r) => r.is_default)
          : undefined
      return row ? { data: row, error: null } : { data: null, error: { message: 'none' } }
    }
    chain.maybeSingle = async () => {
      const r = resolve()
      return { data: r.data, error: null }
    }
    chain.single = async () => resolve()
    return chain
  }
  return { from: make } as never
}

describe('selectNumber', () => {
  const rows = [
    { id: 'a', is_default: true },
    { id: 'b', is_default: false },
  ]

  it('uses the preferred number when it exists', async () => {
    const { data } = await selectNumber<{ id: string }>(fakeDb(rows), 'acc', 'id', 'b')
    expect(data?.id).toBe('b')
  })

  it('falls back to the default when the preferred number is gone', async () => {
    const { data } = await selectNumber<{ id: string }>(fakeDb(rows), 'acc', 'id', 'zzz')
    expect(data?.id).toBe('a')
  })

  it('uses the default with no preference', async () => {
    const { data } = await selectNumber<{ id: string }>(fakeDb(rows), 'acc')
    expect(data?.id).toBe('a')
  })

  it('returns null without error when maybe is set and there are no numbers', async () => {
    const { data, error } = await selectNumber(fakeDb([]), 'acc', '*', null, true)
    expect(data).toBeNull()
    expect(error).toBeNull()
  })

  it('reports an error when required and there are no numbers', async () => {
    const { data, error } = await selectNumber(fakeDb([]), 'acc')
    expect(data).toBeNull()
    expect(error).not.toBeNull()
  })
})

describe('conversationNumberId', () => {
  it('returns the conversation number', async () => {
    expect(await conversationNumberId(fakeDb([], 'n1'), 'c1')).toBe('n1')
  })
  it('returns null without a conversation', async () => {
    expect(await conversationNumberId(fakeDb([], 'n1'), null)).toBeNull()
  })
})

import { agentServesNumber } from './numbers'
import { pickAgent } from '@/lib/ai/agents'

describe('agent number assignment', () => {
  it('an agent with no numbers serves every number', () => {
    expect(agentServesNumber([], 'n1')).toBe(true)
    expect(agentServesNumber(null, null)).toBe(true)
  })
  it('an agent with numbers serves only those', () => {
    expect(agentServesNumber(['n1'], 'n1')).toBe(true)
    expect(agentServesNumber(['n1'], 'n2')).toBe(false)
    expect(agentServesNumber(['n1'], null)).toBe(false)
  })
  it('routing skips agents that do not serve the conversation number', () => {
    const agents = [
      { id: 'sales', is_active: true, priority: 1, rules: null, number_ids: ['n1'] },
      { id: 'support', is_active: true, priority: 2, rules: null, number_ids: ['n2'] },
    ]
    const ctx = { text: 'hi', tagIds: [] }
    expect(pickAgent(agents, { ...ctx, numberId: 'n2' })?.id).toBe('support')
    expect(pickAgent(agents, { ...ctx, numberId: 'n3' })).toBeNull()
  })
})
