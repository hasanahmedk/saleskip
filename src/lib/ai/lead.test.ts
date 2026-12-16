import { describe, expect, it, vi } from 'vitest'

import {
  applyLead,
  buildLeadPrompt,
  extractLead,
  sanitizeLead,
  sanitizeLeadSettings,
} from './lead'
import { parseGeneration } from './generate'

describe('extractLead', () => {
  it('strips the block from the reply and parses it', () => {
    const { text, lead } = extractLead(
      'Thanks Sam! What is your email?\n[[LEAD {"name":"Sam","qualified":false}]]',
    )
    expect(text).toBe('Thanks Sam! What is your email?')
    expect(lead).toEqual({ name: 'Sam', qualified: false })
  })
  it('drops a malformed block without leaking it to the customer', () => {
    const { text, lead } = extractLead('Hello!\n[[LEAD {name: oops}]]')
    expect(text).toBe('Hello!')
    expect(lead).toBeNull()
  })
  it('is a no-op when there is no block', () => {
    expect(extractLead('Just a reply')).toEqual({ text: 'Just a reply', lead: null })
  })
})

describe('parseGeneration with leads', () => {
  it('keeps lead and handoff handling independent', () => {
    const r = parseGeneration('Sure.\n[[LEAD {"email":"a@b.co"}]]')
    expect(r.text).toBe('Sure.')
    expect(r.handoff).toBe(false)
    expect(r.lead).toEqual({ email: 'a@b.co' })
  })
  it('omits the lead key when absent', () => {
    expect('lead' in parseGeneration('hi')).toBe(false)
  })
})

describe('sanitizeLead', () => {
  it('validates email, trims and caps fields', () => {
    const l = sanitizeLead({
      name: '  Sam\n Lee ',
      email: 'NOT-AN-EMAIL',
      company: 'Acme',
      qualified: true,
    })
    expect(l).toMatchObject({ name: 'Sam Lee', company: 'Acme', qualified: true })
    expect(l?.email).toBeUndefined()
    expect(sanitizeLead({ email: 'Sam@Acme.COM' })?.email).toBe('sam@acme.com')
  })
  it('only accepts custom fields that exist, matched case-insensitively', () => {
    const l = sanitizeLead(
      { custom: { 'lead source': 'ad', Hacked: 'x', Budget: 5000 } },
      ['Lead Source', 'Budget'],
    )
    expect(l?.custom).toEqual({ 'Lead Source': 'ad', Budget: '5000' })
  })
  it('returns null when there is nothing usable', () => {
    expect(sanitizeLead({ qualified: true })).toBeNull()
    expect(sanitizeLead('x')).toBeNull()
    expect(sanitizeLead(null)).toBeNull()
  })
})

describe('sanitizeLeadSettings', () => {
  it('needs a pipeline for deal creation and defaults the tag on', () => {
    expect(sanitizeLeadSettings({ enabled: true, create_deal: true })).toEqual({
      enabled: true,
      create_deal: false,
      pipeline_id: null,
      tag: true,
    })
    expect(
      sanitizeLeadSettings({ enabled: true, create_deal: true, pipeline_id: 'p1', tag: false }),
    ).toEqual({ enabled: true, create_deal: true, pipeline_id: 'p1', tag: false })
    expect(sanitizeLeadSettings(null).enabled).toBe(false)
  })
})

describe('buildLeadPrompt', () => {
  it('lists the custom fields and the block format', () => {
    const p = buildLeadPrompt(['Budget'])
    expect(p).toContain('[[LEAD')
    expect(p).toContain('"Budget"')
  })
})

// A tiny chainable fake: every query resolves to `result(table)`.
function fakeDb(handlers: Record<string, unknown> = {}) {
  const calls: { table: string; op: string; arg?: unknown }[] = []
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {}
      const chain = () => q
      for (const m of ['select', 'eq', 'order', 'limit']) q[m] = chain
      q.insert = (arg: unknown) => {
        calls.push({ table, op: 'insert', arg })
        return q
      }
      q.update = (arg: unknown) => {
        calls.push({ table, op: 'update', arg })
        return q
      }
      q.upsert = (arg: unknown) => {
        calls.push({ table, op: 'upsert', arg })
        return q
      }
      q.maybeSingle = () => Promise.resolve({ data: handlers[table] ?? null })
      q.single = () => Promise.resolve({ data: { id: 'new-id' } })
      q.then = (res: (v: unknown) => unknown) =>
        Promise.resolve({ data: handlers[`${table}[]`] ?? [] }).then(res)
      return q
    },
  }
  return { db: db as never, calls }
}

describe('applyLead', () => {
  const base = {
    accountId: 'a1',
    userId: 'u1',
    contactId: 'c1',
    conversationId: 'v1',
    settings: { enabled: true, create_deal: false, pipeline_id: null, tag: false },
  }

  it('updates built-in fields and writes a note', async () => {
    const { db, calls } = fakeDb({ contacts: { id: 'c1', name: null, phone: '+1' } })
    await applyLead(db, {
      ...base,
      lead: { name: 'Sam', email: 'sam@acme.com', summary: 'wants a quote', qualified: false, custom: {} },
    })
    const upd = calls.find((c) => c.table === 'contacts' && c.op === 'update')
    expect(upd?.arg).toMatchObject({ name: 'Sam', email: 'sam@acme.com' })
    expect(calls.find((c) => c.table === 'contact_notes')?.arg).toMatchObject({
      note_text: 'AI lead: wants a quote',
      account_id: 'a1',
    })
    expect(calls.some((c) => c.table === 'deals')).toBe(false)
  })

  it('does nothing when the contact is not in the account', async () => {
    const { db, calls } = fakeDb({})
    await applyLead(db, {
      ...base,
      lead: { name: 'X', qualified: true, custom: {} },
    })
    expect(calls).toHaveLength(0)
  })

  it('never throws, even when the database fails', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const db = {
      from() {
        throw new Error('boom')
      },
    } as never
    await expect(
      applyLead(db, { ...base, lead: { name: 'X', qualified: false, custom: {} } }),
    ).resolves.toBeUndefined()
    err.mockRestore()
  })
})
