import { describe, expect, it } from 'vitest'

import { normalizeAnthropicCompatibleBaseUrl } from './anthropic-compatible'

describe('normalizeAnthropicCompatibleBaseUrl', () => {
  it('resolves host, /v1 and full endpoint to the Messages URL', () => {
    const want = 'https://gw.example.com/v1/messages'
    expect(normalizeAnthropicCompatibleBaseUrl('https://gw.example.com')).toBe(want)
    expect(normalizeAnthropicCompatibleBaseUrl('https://gw.example.com/')).toBe(want)
    expect(normalizeAnthropicCompatibleBaseUrl('https://gw.example.com/v1')).toBe(want)
    expect(normalizeAnthropicCompatibleBaseUrl(want)).toBe(want)
  })
  it('keeps a gateway prefix', () => {
    expect(normalizeAnthropicCompatibleBaseUrl('https://x.io/anthropic')).toBe(
      'https://x.io/anthropic/v1/messages',
    )
  })
  it('rejects plain http, credentials and query strings', () => {
    expect(() => normalizeAnthropicCompatibleBaseUrl('http://gw.example.com')).toThrow()
    expect(() => normalizeAnthropicCompatibleBaseUrl('https://u:p@gw.example.com')).toThrow()
    expect(() => normalizeAnthropicCompatibleBaseUrl('https://gw.example.com?a=1')).toThrow()
    expect(() => normalizeAnthropicCompatibleBaseUrl('')).toThrow()
  })
})
