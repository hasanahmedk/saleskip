// ============================================================
// POST /api/mcp — this workspace as an MCP server (Streamable HTTP,
// stateless JSON). Auth: `Authorization: Bearer wacrm_live_…`, an API
// key created in Settings → Data & developer. What a client can do is
// exactly the scopes on that key.
// ============================================================

import { NextResponse } from 'next/server'

import { requireApiKey } from '@/lib/auth/api-context'
import { toApiErrorResponse } from '@/lib/api/v1/respond'
import {
  negotiateVersion,
  rpcError,
  rpcResult,
  textResult,
  type RpcRequest,
} from '@/lib/mcp-server/rpc'
import { runTool, visibleTools } from '@/lib/mcp-server/tools'

export const maxDuration = 60

const INSTRUCTIONS =
  'This is a WhatsApp CRM. Call get_setup_guide first, then use the list_/create_/update_ tools to set up ' +
  'automations, flows and AI agents. Drafts may be incomplete; activation is validated and returns issues to fix.'

export async function POST(request: Request) {
  let ctx
  try {
    ctx = await requireApiKey(request)
  } catch (err) {
    return toApiErrorResponse(err)
  }

  const body = (await request.json().catch(() => null)) as RpcRequest | RpcRequest[] | null
  if (!body) return NextResponse.json(rpcError(null, -32700, 'Parse error'), { status: 400 })

  const handle = async (msg: RpcRequest) => {
    const { id, method } = msg
    // Notifications carry no id and get no reply.
    if (id === undefined) return null
    switch (method) {
      case 'initialize':
        return rpcResult(id, {
          protocolVersion: negotiateVersion(msg.params?.protocolVersion),
          capabilities: { tools: {} },
          serverInfo: { name: 'SaleSkip', version: '1.0.0' },
          instructions: INSTRUCTIONS,
        })
      case 'ping':
        return rpcResult(id, {})
      case 'tools/list':
        return rpcResult(id, {
          tools: visibleTools(ctx.scopes).map((t) => ({
            name: t.name,
            description: t.description,
            inputSchema: t.inputSchema,
          })),
        })
      case 'tools/call': {
        const name = String(msg.params?.name ?? '')
        const args = (msg.params?.arguments ?? {}) as Record<string, unknown>
        const r = await runTool(
          { db: ctx.supabase, accountId: ctx.accountId, userId: ctx.createdBy, scopes: ctx.scopes },
          name,
          args,
        )
        return rpcResult(id, r.ok ? textResult(r.value) : textResult(r.message, true))
      }
      default:
        return rpcError(id, -32601, `Method not found: ${method}`)
    }
  }

  if (Array.isArray(body)) {
    const out = (await Promise.all(body.map(handle))).filter(Boolean)
    return out.length ? NextResponse.json(out) : new NextResponse(null, { status: 202 })
  }
  const out = await handle(body)
  return out ? NextResponse.json(out) : new NextResponse(null, { status: 202 })
}

// Streaming (SSE) is not offered; the spec lets a server answer 405.
export async function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
