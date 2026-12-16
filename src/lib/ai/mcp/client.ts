import { AiError } from '../types'
import {
  allowedPrivateHosts,
  validateCompatibleBaseUrl,
} from '../providers/openai-compatible'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { pinnedFetch } from '@/lib/webhooks/pinned-fetch'
import type { McpServerConfig } from './servers'

// ============================================================
// Minimal MCP client over Streamable HTTP (JSON-RPC 2.0). Only what an
// agent needs: initialize, tools/list, tools/call. Every request goes
// through `pinnedFetch` behind the shared SSRF guard.
// ============================================================

// Offered at initialize; the server answers with the version it speaks,
// and that one goes in the MCP-Protocol-Version header afterwards.
const PROTOCOL_VERSION = '2025-11-25'
const MAX_BODY_BYTES = 1024 * 1024
const MAX_TOOLS_PER_SERVER = 20
const MAX_LIST_PAGES = 3
export const CONNECT_TIMEOUT_MS = 8_000
export const CALL_TIMEOUT_MS = 15_000

export interface McpTool {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

function mcpError(message: string, code = 'mcp_error'): AiError {
  return new AiError(message, { code, status: 502 })
}

/** Read a response body, refusing anything over the cap. */
async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {})
      throw mcpError('MCP server response is too large', 'mcp_too_large')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, total).toString('utf8')
}

/** Pull the JSON-RPC message with `id` out of a JSON or SSE body. */
export function parseRpcBody(
  body: string,
  contentType: string,
  id: number,
): { result?: unknown; error?: { message?: string } } | null {
  const pick = (v: unknown) => {
    const list = Array.isArray(v) ? v : [v]
    return (
      (list.find(
        (m) => m && typeof m === 'object' && (m as { id?: unknown }).id === id,
      ) as { result?: unknown; error?: { message?: string } } | undefined) ??
      null
    )
  }
  if (contentType.includes('text/event-stream')) {
    for (const block of body.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n')
      if (!data) continue
      try {
        const hit = pick(JSON.parse(data))
        if (hit) return hit
      } catch {
        // not a JSON event; keep scanning
      }
    }
    return null
  }
  try {
    return pick(JSON.parse(body))
  } catch {
    return null
  }
}

export class McpConnection {
  private sessionId: string | null = null
  /** Negotiated at initialize; sent as a header only once known. */
  private protocolVersion: string | null = null
  private nextId = 1

  private constructor(
    private readonly url: string,
    private readonly headers: Record<string, string>,
  ) {}

  /** Validate the URL, pass the SSRF guard, and run the handshake. */
  static async connect(server: McpServerConfig): Promise<McpConnection> {
    let url: string
    try {
      url = validateCompatibleBaseUrl(server.url)
    } catch (err) {
      throw err instanceof AiError ? err : mcpError('Invalid MCP server URL')
    }
    let ok = false
    try {
      ok = await isDeliverableUrl(url, { allowPrivateHosts: allowedPrivateHosts() })
    } catch {
      ok = false
    }
    if (!ok) {
      throw new AiError(
        'That MCP server address is not reachable from here. Private and local addresses are blocked.',
        { code: 'blocked_url', status: 400 },
      )
    }
    const headers: Record<string, string> = {}
    if (server.headerName && server.headerValue) {
      headers[server.headerName] = server.headerValue
    }
    const conn = new McpConnection(url, headers)
    const init = (await conn.rpc(
      'initialize',
      {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'SaleSkip', version: '1.0.0' },
      },
      CONNECT_TIMEOUT_MS,
    )) as { protocolVersion?: unknown } | undefined
    if (typeof init?.protocolVersion === 'string') {
      conn.protocolVersion = init.protocolVersion
    }
    await conn.notify('notifications/initialized')
    return conn
  }

  private async post(
    payload: unknown,
    timeoutMs: number,
  ): Promise<Response> {
    const res = await pinnedFetch(
      this.url,
      {
        method: 'POST',
        redirect: 'manual',
        headers: {
          ...this.headers,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...(this.protocolVersion
            ? { 'MCP-Protocol-Version': this.protocolVersion }
            : {}),
          ...(this.sessionId ? { 'Mcp-Session-Id': this.sessionId } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(timeoutMs),
      },
      { allowPrivateHosts: allowedPrivateHosts() },
    ).catch((err: unknown) => {
      const timeout = err instanceof DOMException && err.name === 'TimeoutError'
      throw mcpError(
        timeout
          ? 'MCP server timed out'
          : `MCP server unreachable: ${err instanceof Error ? err.message : String(err)}`,
        timeout ? 'mcp_timeout' : 'mcp_unreachable',
      )
    })
    const sid = res.headers.get('mcp-session-id')
    if (sid) this.sessionId = sid
    return res
  }

  private async notify(method: string): Promise<void> {
    const res = await this.post({ jsonrpc: '2.0', method }, CONNECT_TIMEOUT_MS)
    await res.body?.cancel().catch(() => {})
  }

  private async rpc(
    method: string,
    params: unknown,
    timeoutMs: number,
  ): Promise<unknown> {
    const id = this.nextId++
    const res = await this.post({ jsonrpc: '2.0', id, method, params }, timeoutMs)
    if (res.status === 401 || res.status === 403) {
      await res.body?.cancel().catch(() => {})
      throw mcpError('MCP server rejected the credentials', 'mcp_auth')
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {})
      throw mcpError(`MCP server returned ${res.status}`)
    }
    const body = await readCapped(res)
    const msg = parseRpcBody(body, res.headers.get('content-type') ?? '', id)
    if (!msg) throw mcpError('MCP server sent no usable response')
    if (msg.error) throw mcpError(msg.error.message ?? 'MCP server error')
    return msg.result
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = []
    let cursor: string | undefined
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const result = (await this.rpc(
        'tools/list',
        cursor ? { cursor } : {},
        CONNECT_TIMEOUT_MS,
      )) as { tools?: unknown[]; nextCursor?: string } | undefined
      for (const t of result?.tools ?? []) {
        if (!t || typeof t !== 'object') continue
        const o = t as Record<string, unknown>
        if (typeof o.name !== 'string' || !o.name) continue
        tools.push({
          name: o.name,
          description:
            typeof o.description === 'string' ? o.description.slice(0, 1000) : '',
          inputSchema:
            o.inputSchema && typeof o.inputSchema === 'object'
              ? (o.inputSchema as Record<string, unknown>)
              : { type: 'object', properties: {} },
        })
        if (tools.length >= MAX_TOOLS_PER_SERVER) return tools
      }
      cursor = result?.nextCursor
      if (!cursor) break
    }
    return tools
  }

  /** Call a tool and flatten its text content. Never throws on tool-level errors. */
  async callTool(name: string, args: unknown): Promise<string> {
    const result = (await this.rpc(
      'tools/call',
      { name, arguments: args && typeof args === 'object' ? args : {} },
      CALL_TIMEOUT_MS,
    )) as
      | { content?: { type?: string; text?: string }[]; isError?: boolean }
      | undefined
    const text = (result?.content ?? [])
      .map((c) => (c?.type === 'text' && typeof c.text === 'string' ? c.text : ''))
      .filter(Boolean)
      .join('\n')
    const out = text || '(no text returned)'
    return result?.isError ? `Error: ${out}` : out
  }
}
