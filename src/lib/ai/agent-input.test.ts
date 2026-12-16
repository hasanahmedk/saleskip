import { describe, expect, it } from 'vitest'

import { parseAgentInput } from './agent-input'

const base = { name: 'Sales', provider: 'openai', model: 'gpt-x' }

describe('parseAgentInput', () => {
  it('accepts a minimal agent and applies defaults', () => {
    const r = parseAgentInput(base)
    expect(r.ok && r.value).toMatchObject({
      name: 'Sales',
      maxPer: 3,
      priority: 100,
      isActive: false,
      baseUrl: null,
      rules: {},
    })
  })
  it('rejects a missing name, bad provider and missing model', () => {
    expect(parseAgentInput({ ...base, name: ' ' })).toEqual({ ok: false, error: 'name_required' })
    expect(parseAgentInput({ ...base, provider: 'x' })).toEqual({ ok: false, error: 'provider_invalid' })
    expect(parseAgentInput({ ...base, model: '' })).toEqual({ ok: false, error: 'model_required' })
  })
  it('requires a base URL for both compatible providers when one is sent', () => {
    for (const provider of ['openai_compatible', 'anthropic_compatible']) {
      expect(parseAgentInput({ ...base, provider, base_url: '' })).toEqual({
        ok: false,
        error: 'base_url_required',
      })
      const r = parseAgentInput({ ...base, provider, base_url: ' https://x.io ' })
      expect(r.ok && r.value.baseUrl).toBe('https://x.io')
    }
  })
  it('drops the base URL for native providers and clamps numbers', () => {
    const r = parseAgentInput({
      ...base,
      base_url: 'https://x.io',
      auto_reply_max_per_conversation: 99,
      priority: -5,
    })
    expect(r.ok && r.value).toMatchObject({ baseUrl: null, maxPer: 20, priority: 0 })
  })
})
