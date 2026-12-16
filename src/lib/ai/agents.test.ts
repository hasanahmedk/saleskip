import { describe, expect, it } from 'vitest'

import { agentMatches, pickAgent, sanitizeRules } from './agents'

const agent = (
  over: Partial<{
    id: string
    is_active: boolean
    priority: number
    rules: { keywords?: string[]; tag_ids?: string[] } | null
  }>,
) => ({ id: 'a', is_active: true, priority: 100, rules: null, ...over })

describe('agentMatches', () => {
  it('treats empty rules as a catch-all', () => {
    expect(agentMatches(null, { text: 'hi', tagIds: [] })).toBe(true)
    expect(agentMatches({}, { text: 'hi', tagIds: [] })).toBe(true)
  })
  it('matches keywords case-insensitively as substrings', () => {
    const rules = { keywords: ['Refund'] }
    expect(agentMatches(rules, { text: 'I want a REFUNDS please', tagIds: [] })).toBe(true)
    expect(agentMatches(rules, { text: 'hello', tagIds: [] })).toBe(false)
  })
  it('matches on a contact tag', () => {
    const rules = { tag_ids: ['t1'] }
    expect(agentMatches(rules, { text: 'x', tagIds: ['t2', 't1'] })).toBe(true)
    expect(agentMatches(rules, { text: 'x', tagIds: ['t2'] })).toBe(false)
  })
  it('lets either a keyword or a tag qualify', () => {
    const rules = { keywords: ['price'], tag_ids: ['vip'] }
    expect(agentMatches(rules, { text: 'price?', tagIds: [] })).toBe(true)
    expect(agentMatches(rules, { text: 'hi', tagIds: ['vip'] })).toBe(true)
    expect(agentMatches(rules, { text: 'hi', tagIds: [] })).toBe(false)
  })
})

describe('pickAgent', () => {
  it('returns the lowest-priority-number match', () => {
    const picked = pickAgent(
      [
        agent({ id: 'catch', priority: 200 }),
        agent({ id: 'sales', priority: 10, rules: { keywords: ['price'] } }),
        agent({ id: 'support', priority: 20, rules: { keywords: ['broken'] } }),
      ],
      { text: 'what is the price', tagIds: [] },
    )
    expect(picked?.id).toBe('sales')
  })
  it('falls through to the catch-all when no rule matches', () => {
    const picked = pickAgent(
      [
        agent({ id: 'sales', priority: 10, rules: { keywords: ['price'] } }),
        agent({ id: 'catch', priority: 200 }),
      ],
      { text: 'hello', tagIds: [] },
    )
    expect(picked?.id).toBe('catch')
  })
  it('skips inactive agents and returns null when none match', () => {
    expect(
      pickAgent([agent({ is_active: false })], { text: 'x', tagIds: [] }),
    ).toBeNull()
    expect(
      pickAgent([agent({ rules: { keywords: ['zzz'] } })], { text: 'x', tagIds: [] }),
    ).toBeNull()
  })
})

describe('sanitizeRules', () => {
  it('trims, dedupes, drops junk and empty fields', () => {
    expect(
      sanitizeRules({ keywords: [' a ', 'a', '', 5, 'b'], tag_ids: [] }),
    ).toEqual({ keywords: ['a', 'b'] })
    expect(sanitizeRules(null)).toEqual({})
    expect(sanitizeRules('x')).toEqual({})
  })
})
