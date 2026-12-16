import { describe, expect, it, vi } from 'vitest'
import { buildDelegateRuntime, composeRuntimes, DELEGATE_TOOL } from './delegate-runtime'
import type { ToolRuntime } from './providers/shared'

const spec = (name: string, reply = 'ok') => ({
  id: name,
  name,
  description: `${name} desc`,
  ask: vi.fn(async () => reply),
})

describe('buildDelegateRuntime', () => {
  it('returns null with no specialists', () => {
    expect(buildDelegateRuntime([])).toBeNull()
  })

  it('exposes one tool listing the specialists', () => {
    const rt = buildDelegateRuntime([spec('Orders'), spec('Stock')])!
    expect(rt.tools).toHaveLength(1)
    expect(rt.tools[0].name).toBe(DELEGATE_TOOL)
    expect(rt.tools[0].description).toContain('Orders')
    expect(rt.tools[0].description).toContain('Stock')
  })

  it('routes a call by name, case-insensitively', async () => {
    const orders = spec('Orders', 'S00001 delivered')
    const rt = buildDelegateRuntime([orders, spec('Stock')])!
    const out = await rt.call(DELEGATE_TOOL, { agent: 'orders', question: ' where is S00001? ' })
    expect(out).toBe('S00001 delivered')
    expect(orders.ask).toHaveBeenCalledWith('where is S00001?')
  })

  it('rejects unknown specialists and empty questions without calling', async () => {
    const orders = spec('Orders')
    const rt = buildDelegateRuntime([orders])!
    expect(await rt.call(DELEGATE_TOOL, { agent: 'Nope', question: 'x' })).toMatch(/unknown specialist/)
    expect(await rt.call(DELEGATE_TOOL, { agent: 'Orders', question: '  ' })).toMatch(/empty/)
    expect(orders.ask).not.toHaveBeenCalled()
  })

  it('turns a thrown ask into an error string', async () => {
    const bad = { ...spec('Orders'), ask: vi.fn(async () => { throw new Error('boom') }) }
    const rt = buildDelegateRuntime([bad])!
    expect(await rt.call(DELEGATE_TOOL, { agent: 'Orders', question: 'q' })).toBe('Error: boom')
  })
})

describe('composeRuntimes', () => {
  const mk = (tool: string, reply: string, rounds: number): ToolRuntime => ({
    tools: [{ name: tool, description: '', inputSchema: {} }],
    maxRounds: rounds,
    call: async () => reply,
  })

  it('returns null / the single runtime unchanged', () => {
    expect(composeRuntimes([null, undefined])).toBeNull()
    const a = mk('a', 'A', 2)
    expect(composeRuntimes([null, a])).toBe(a)
  })

  it('merges tools, routes by name and takes the larger round cap', async () => {
    const rt = composeRuntimes([mk('a', 'A', 2), mk('b', 'B', 5)])!
    expect(rt.tools.map((t) => t.name)).toEqual(['a', 'b'])
    expect(rt.maxRounds).toBe(5)
    expect(await rt.call('b', {})).toBe('B')
    expect(await rt.call('zzz', {})).toMatch(/unknown tool/)
  })
})
