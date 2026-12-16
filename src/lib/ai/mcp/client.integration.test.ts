import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { McpConnection } from './client'
import { buildMcpRuntime } from './runtime'

let server: Server
let url: string
const seen: { auth?: string; session?: string }[] = []

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      const msg = JSON.parse(raw)
      seen.push({
        auth: req.headers['authorization'] as string | undefined,
        session: req.headers['mcp-session-id'] as string | undefined,
      })
      if (msg.id === undefined) {
        res.writeHead(202).end()
        return
      }
      const reply = (result: unknown, sse: boolean) => {
        const body = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result })
        if (sse) {
          res.writeHead(200, { 'content-type': 'text/event-stream' })
          res.end(`event: message\ndata: ${body}\n\n`)
        } else {
          res.writeHead(200, {
            'content-type': 'application/json',
            'mcp-session-id': 'sess-1',
          })
          res.end(body)
        }
      }
      if (msg.method === 'initialize') return reply({ protocolVersion: '2025-03-26' }, false)
      if (msg.method === 'tools/list')
        return reply(
          { tools: [{ name: 'get_order', description: 'Look up an order', inputSchema: { type: 'object' } }] },
          true,
        )
      if (msg.method === 'tools/call')
        return reply({ content: [{ type: 'text', text: `order ${msg.params.arguments.id} shipped` }] }, true)
      res.writeHead(404).end()
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.AI_PROVIDER_ALLOWED_PRIVATE_HOSTS = '127.0.0.1'
})

afterAll(() => {
  server.close()
})

describe('MCP client against a local server', () => {
  it('handshakes, lists and calls tools, sending auth and session headers', async () => {
    const conn = await McpConnection.connect({
      id: 'a', name: 'Orders', url, headerName: 'Authorization', headerValue: 'Bearer k',
    })
    const tools = await conn.listTools()
    expect(tools.map((t) => t.name)).toEqual(['get_order'])
    expect(await conn.callTool('get_order', { id: 42 })).toBe('order 42 shipped')
    expect(seen.every((s) => s.auth === 'Bearer k')).toBe(true)
    expect(seen.at(-1)?.session).toBe('sess-1')
  })

  it('exposes a runtime and skips servers that fail', async () => {
    const rt = await buildMcpRuntime([
      { id: 'a', name: 'Orders', url, headerName: null, headerValue: null },
      { id: 'b', name: 'Down', url: 'http://127.0.0.1:1', headerName: null, headerValue: null },
    ])
    expect(rt?.tools.map((t) => t.name)).toEqual(['s1_get_order'])
    expect(rt?.failed.map((f) => f.name)).toEqual(['Down'])
    expect(await rt!.call('s1_get_order', { id: 7 })).toBe('order 7 shipped')
    expect(await rt!.call('nope', {})).toMatch(/unknown tool/)
  })
})
