import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { AiError } from '@/lib/ai/types'
import { McpConnection } from '@/lib/ai/mcp/client'
import {
  MCP_SERVER_COLUMNS,
  resolveServerConfig,
  type McpServerRow,
} from '@/lib/ai/mcp/servers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/**
 * POST /api/ai/mcp-servers/test — admin+.
 * Body: { url, header_name?, header_value?, server_id? }. A blank
 * `header_value` falls back to the stored secret of `server_id`.
 */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-mcp-test:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = (await request.json().catch(() => null)) as Record<
      string,
      unknown
    > | null
    const url = typeof body?.url === 'string' ? body.url.trim() : ''
    if (!url) {
      return NextResponse.json({ error: t('ai.mcpUrlRequired') }, { status: 400 })
    }
    const headerName =
      typeof body?.header_name === 'string' ? body.header_name.trim() : ''
    let headerValue =
      typeof body?.header_value === 'string' ? body.header_value.trim() : ''

    let useHeaderName = headerName
    if (
      body?.auth_type === 'oauth' &&
      typeof body?.server_id === 'string'
    ) {
      const { data } = await supabase
        .from('ai_mcp_servers')
        .select(MCP_SERVER_COLUMNS)
        .eq('id', body.server_id)
        .eq('account_id', accountId)
        .maybeSingle()
      const stored = data
        ? await resolveServerConfig(supabase, data as McpServerRow)
        : null
      if (!stored) {
        return NextResponse.json({ error: t('ai.mcpNotSignedIn') }, { status: 400 })
      }
      useHeaderName = 'Authorization'
      headerValue = stored.headerValue ?? ''
    } else if (headerName && !headerValue && typeof body?.server_id === 'string') {
      const { data } = await supabase
        .from('ai_mcp_servers')
        .select(MCP_SERVER_COLUMNS)
        .eq('id', body.server_id)
        .eq('account_id', accountId)
        .maybeSingle()
      const stored = data
        ? await resolveServerConfig(supabase, data as McpServerRow)
        : null
      headerValue = stored?.headerValue ?? ''
    }

    try {
      const conn = await McpConnection.connect({
        id: 'test',
        name: 'test',
        url,
        headerName: useHeaderName || null,
        headerValue: headerValue || null,
      })
      const tools = await conn.listTools()
      return NextResponse.json({
        tools: tools.map((x) => ({ name: x.name, description: x.description })),
      })
    } catch (err) {
      if (err instanceof AiError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
      }
      return NextResponse.json({ error: t('ai.mcpTestFailed') }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
