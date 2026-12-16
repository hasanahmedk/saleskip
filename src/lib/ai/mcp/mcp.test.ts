import { describe, expect, it, vi, beforeAll } from 'vitest'
import { parseRpcBody } from './client'
import { wireToolName } from './runtime'
import {
  nextHeaderValue,
  parseServerInput,
  sanitizeServerIds,
  toPublicServer,
  toServerConfig,
} from './servers'
import { runAnthropicToolLoop, runOpenAiToolLoop } from '../providers/tool-loop'
import type { ToolRuntime } from '../providers/shared'

beforeAll(() => {
  process.env.WHATSAPP_ENCRYPTION_KEY ??= 'a'.repeat(64)
})

describe('parseRpcBody', () => {
  it('reads plain JSON', () => {
    const m = parseRpcBody('{"jsonrpc":"2.0","id":2,"result":{"ok":1}}', 'application/json', 2)
    expect(m?.result).toEqual({ ok: 1 })
  })
  it('picks the matching message out of an SSE stream', () => {
    const body =
      'event: message\ndata: {"jsonrpc":"2.0","method":"ping"}\n\n' +
      'event: message\ndata: {"jsonrpc":"2.0","id":5,"result":{"x":true}}\n\n'
    expect(parseRpcBody(body, 'text/event-stream', 5)?.result).toEqual({ x: true })
  })
  it('returns null when nothing matches', () => {
    expect(parseRpcBody('nope', 'application/json', 1)).toBeNull()
  })
})

describe('wireToolName', () => {
  it('prefixes, sanitizes and caps at 64', () => {
    expect(wireToolName(0, 'get order!')).toBe('s1_get_order_')
    expect(wireToolName(1, 'x'.repeat(100))).toHaveLength(64)
  })
})

describe('mcp servers input', () => {
  it('requires a url and defaults the name to the host', () => {
    expect(parseServerInput({ name: 'x', url: ' ' })).toEqual({
      ok: false,
      error: 'mcp_url_required',
    })
    const r = parseServerInput({ url: 'https://api.example.com/mcp' })
    expect(r.ok && r.value.name).toBe('api.example.com')
  })
  it('rejects reserved header names', () => {
    expect(
      parseServerInput({ url: 'https://a.example.com', header_name: 'Host' }),
    ).toEqual({ ok: false, error: 'mcp_header_invalid' })
  })
  it('encrypts the secret, hides it publicly, and keeps it when blank', () => {
    const first = parseServerInput({
      name: 'Orders',
      url: 'https://a.example.com/mcp',
      header_name: 'Authorization',
      header_value: 'Bearer s3cret',
    })
    if (!first.ok) throw new Error('expected ok')
    const stored = nextHeaderValue(first.value, null)!
    expect(stored).not.toContain('s3cret')
    const row = {
      id: 'i', name: 'Orders', url: 'https://a.example.com/mcp',
      header_name: 'Authorization', header_value: stored, is_active: true,
      auth_type: 'header' as const, oauth_data: null, icon: null,
    }
    expect(JSON.stringify(toPublicServer(row))).not.toContain('s3cret')
    expect(toServerConfig(row)?.headerValue).toBe('Bearer s3cret')

    const blank = parseServerInput({
      name: 'Orders', url: 'https://a.example.com/mcp', header_name: 'Authorization',
    })
    if (!blank.ok) throw new Error('expected ok')
    expect(nextHeaderValue(blank.value, stored)).toBe(stored)
    const cleared = parseServerInput({ name: 'Orders', url: 'https://a.example.com/mcp' })
    if (!cleared.ok) throw new Error('expected ok')
    expect(nextHeaderValue(cleared.value, stored)).toBeNull()
  })
  it('sanitizes assigned ids', () => {
    const id = '11111111-1111-4111-8111-111111111111'
    expect(sanitizeServerIds([id, id, 'nope', 5])).toEqual([id])
    expect(sanitizeServerIds('x')).toEqual([])
  })
})

function runtime(call: ToolRuntime['call'], maxRounds = 2): ToolRuntime {
  return {
    tools: [{ name: 's1_lookup', description: 'd', inputSchema: { type: 'object' } }],
    call,
    maxRounds,
  }
}

describe('runAnthropicToolLoop', () => {
  it('runs a tool then returns the final answer with summed usage', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({
        content: [{ type: 'tool_use', id: 't1', name: 's1_lookup', input: { q: 1 } }],
        usage: { input_tokens: 10, output_tokens: 2 },
      })
      .mockResolvedValueOnce({
        content: [{ type: 'text', text: 'done' }],
        usage: { input_tokens: 20, output_tokens: 3 },
      })
    const call = vi.fn().mockResolvedValue('result')
    const out = await runAnthropicToolLoop({
      post,
      model: 'm',
      systemPrompt: 's',
      messages: [{ role: 'user', content: 'hi' }],
      tools: runtime(call),
    })
    expect(call).toHaveBeenCalledWith('s1_lookup', { q: 1 })
    expect(out.content[0].text).toBe('done')
    expect(out.usage).toEqual({ input_tokens: 30, output_tokens: 5 })
    const second = post.mock.calls[1][0].messages
    expect(second.at(-1).content[0]).toMatchObject({ type: 'tool_result', tool_use_id: 't1', content: 'result' })
  })

  it('stops calling tools once the round limit is hit', async () => {
    const use = { content: [{ type: 'tool_use', id: 'x', name: 's1_lookup', input: {} }] }
    const post = vi.fn().mockResolvedValue(use)
    const call = vi.fn().mockResolvedValue('r')
    await runAnthropicToolLoop({
      post,
      model: 'm',
      systemPrompt: 's',
      messages: [{ role: 'user', content: 'hi' }],
      tools: runtime(call, 1),
    })
    expect(post).toHaveBeenCalledTimes(2)
    expect(call).toHaveBeenCalledTimes(1)
  })
})

describe('runOpenAiToolLoop', () => {
  it('feeds tool results back as tool messages', async () => {
    const post = vi
      .fn()
      .mockResolvedValueOnce({
        choices: [
          {
            message: {
              content: null,
              tool_calls: [{ id: 'c1', function: { name: 's1_lookup', arguments: '{"a":2}' } }],
            },
          },
        ],
        usage: { prompt_tokens: 5, completion_tokens: 1 },
      })
      .mockResolvedValueOnce({
        choices: [{ message: { content: 'hello' } }],
        usage: { prompt_tokens: 7, completion_tokens: 2 },
      })
    const call = vi.fn().mockResolvedValue('res')
    const out = await runOpenAiToolLoop({
      post,
      model: 'm',
      messages: [{ role: 'user', content: 'hi' }],
      tools: runtime(call),
    })
    expect(call).toHaveBeenCalledWith('s1_lookup', { a: 2 })
    expect(out.choices[0].message.content).toBe('hello')
    expect(out.usage.total_tokens).toBe(15)
    expect(post.mock.calls[1][0].messages.at(-1)).toEqual({
      role: 'tool',
      tool_call_id: 'c1',
      content: 'res',
    })
  })
})
