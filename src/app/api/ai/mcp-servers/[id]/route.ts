import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { AiError } from '@/lib/ai/types'
import { validateCompatibleBaseUrl } from '@/lib/ai/providers/openai-compatible'
import {
  MCP_ERRORS,
  nextHeaderValue,
  parseServerInput,
} from '@/lib/ai/mcp/servers'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

type Ctx = { params: Promise<{ id: string }> }

/** PUT /api/ai/mcp-servers/:id — admin+. Blank `header_value` keeps the secret. */
export async function PUT(request: Request, { params }: Ctx) {
  try {
    const { id } = await params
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

    const { data: existing } = await supabase
      .from('ai_mcp_servers')
      .select('id, url, header_value, auth_type, oauth_data')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!existing) {
      return NextResponse.json({ error: t('ai.mcpNotFound') }, { status: 404 })
    }

    const { error } = await supabase
      .from('ai_mcp_servers')
      .update({
        name: v.name,
        url: v.url,
        header_name: v.headerName,
        header_value: nextHeaderValue(v, existing.header_value),
        is_active: v.isActive,
        auth_type: v.authType,
        ...(v.icon !== undefined ? { icon: v.icon } : {}),
        // A different address or auth method invalidates any stored sign-in.
        oauth_data:
          v.authType === 'oauth' && existing.url === v.url
            ? existing.oauth_data
            : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      console.error('[ai/mcp-servers PUT] error:', error)
      return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/**
 * DELETE /api/ai/mcp-servers/:id — admin+. Also drops the id from every
 * agent that used it, so no assignment is left dangling.
 */
export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const { id } = await params
    const { supabase, accountId } = await requireRole('admin')
    const { error } = await supabase
      .from('ai_mcp_servers')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      console.error('[ai/mcp-servers DELETE] error:', error)
      return NextResponse.json({ error: t('ai.deleteConfigFailed') }, { status: 500 })
    }
    for (const table of ['ai_agents', 'ai_configs'] as const) {
      const { data } = await supabase
        .from(table)
        .select(table === 'ai_agents' ? 'id, mcp_server_ids' : 'account_id, mcp_server_ids')
        .eq('account_id', accountId)
        .contains('mcp_server_ids', [id])
      for (const row of (data ?? []) as unknown as {
        id?: string
        mcp_server_ids: string[]
      }[]) {
        const next = row.mcp_server_ids.filter((x) => x !== id)
        const q = supabase.from(table).update({ mcp_server_ids: next }).eq('account_id', accountId)
        await (row.id ? q.eq('id', row.id) : q)
      }
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
