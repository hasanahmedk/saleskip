import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { AiError } from '@/lib/ai/types'
import { validateCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import {
  MAX_MCP_SERVERS_PER_ACCOUNT,
  MCP_ERRORS,
  MCP_SERVER_COLUMNS,
  nextHeaderValue,
  parseServerInput,
  toPublicServer,
  type McpServerRow,
} from '@/lib/ai/mcp/servers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

/** GET /api/ai/mcp-servers — admin+. Secrets are never returned. */
export async function GET() {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const { data, error } = await supabase
      .from('ai_mcp_servers')
      .select(MCP_SERVER_COLUMNS)
      .eq('account_id', accountId)
      .order('created_at', { ascending: true })
    if (error) {
      console.error('[ai/mcp-servers GET] error:', error)
      return NextResponse.json({ error: t('ai.loadConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({
      servers: ((data ?? []) as McpServerRow[]).map(toPublicServer),
    })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/ai/mcp-servers — admin+. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const parsed = parseServerInput(body as Record<string, unknown>)
    if (!parsed.ok) {
      return NextResponse.json({ error: t(MCP_ERRORS[parsed.error]) }, { status: 400 })
    }
    const v = parsed.value
    try {
      validateCompatibleBaseUrl(v.url)
    } catch (err) {
      return NextResponse.json(
        { error: err instanceof AiError ? err.message : t('ai.baseUrlInvalid') },
        { status: 400 },
      )
    }

    const { count } = await supabase
      .from('ai_mcp_servers')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
    if ((count ?? 0) >= MAX_MCP_SERVERS_PER_ACCOUNT) {
      return NextResponse.json(
        { error: t('ai.mcpLimit', { max: MAX_MCP_SERVERS_PER_ACCOUNT }) },
        { status: 400 },
      )
    }

    const { data, error } = await supabase
      .from('ai_mcp_servers')
      .insert({
        account_id: accountId,
        created_by: userId,
        name: v.name,
        url: v.url,
        header_name: v.headerName,
        header_value: nextHeaderValue(v, null),
        is_active: v.isActive,
        auth_type: v.authType,
        icon: v.icon ?? null,
      })
      .select('id')
      .single()
    if (error) {
      console.error('[ai/mcp-servers POST] error:', error)
      return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true, id: data.id })
  } catch (err) {
    return toErrorResponse(err)
  }
}
