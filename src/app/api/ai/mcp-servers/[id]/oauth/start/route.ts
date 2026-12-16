import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { AiError } from '@/lib/ai/types'
import { startAuthorization, sealOAuthData } from '@/lib/ai/mcp/oauth'
import { MCP_OAUTH_CALLBACK_PATH, appOrigin } from '@/lib/ai/mcp/origin'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

type Ctx = { params: Promise<{ id: string }> }

/**
 * POST /api/ai/mcp-servers/:id/oauth/start — admin+.
 * Discovers the server's OAuth endpoints, registers WACRM as a client and
 * returns the URL to send the admin to. The callback finishes the sign-in.
 */
export async function POST(request: Request, { params }: Ctx) {
  try {
    const { id } = await params
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-mcp-oauth:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const { data: server } = await supabase
      .from('ai_mcp_servers')
      .select('id, url, auth_type')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!server) {
      return NextResponse.json({ error: t('ai.mcpNotFound') }, { status: 404 })
    }
    if (server.auth_type !== 'oauth') {
      return NextResponse.json({ error: t('ai.mcpNotOauth') }, { status: 400 })
    }

    try {
      const { data, authUrl } = await startAuthorization(
        server.id,
        server.url,
        `${appOrigin(request)}${MCP_OAUTH_CALLBACK_PATH}`,
      )
      const { error } = await supabase
        .from('ai_mcp_servers')
        .update({ oauth_data: sealOAuthData(data) })
        .eq('id', id)
        .eq('account_id', accountId)
      if (error) {
        console.error('[ai/mcp oauth start] save error:', error)
        return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
      }
      return NextResponse.json({ url: authUrl })
    } catch (err) {
      if (err instanceof AiError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
      }
      console.error('[ai/mcp oauth start] error:', err)
      return NextResponse.json({ error: t('ai.mcpOauthFailed') }, { status: 400 })
    }
  } catch (err) {
    return toErrorResponse(err)
  }
}
