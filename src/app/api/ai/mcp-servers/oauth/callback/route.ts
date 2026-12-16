import { NextResponse } from 'next/server'
import { requireRole } from '@/lib/auth/account'
import {
  completeAuthorization,
  readOAuthData,
  sealOAuthData,
} from '@/lib/ai/mcp/oauth'
import { appOrigin } from '@/lib/ai/mcp/origin'

/**
 * GET /api/ai/mcp-servers/oauth/callback — the redirect target after the
 * admin signs in at the MCP server. Verifies `state`, swaps the code for
 * tokens, and sends the admin back to Settings.
 */
export async function GET(request: Request) {
  const origin = appOrigin(request)
  const back = (status: 'ok' | 'error') =>
    NextResponse.redirect(`${origin}/settings?tab=mcp&oauth=${status}`)

  try {
    const url = new URL(request.url)
    const code = url.searchParams.get('code')
    const state = url.searchParams.get('state')
    if (url.searchParams.get('error') || !code || !state) return back('error')

    const { supabase, accountId } = await requireRole('admin')
    const serverId = state.split('.')[0]
    const { data: server } = await supabase
      .from('ai_mcp_servers')
      .select('id, oauth_data')
      .eq('id', serverId)
      .eq('account_id', accountId)
      .maybeSingle()
    const data = readOAuthData(server?.oauth_data ?? null)
    if (!server || !data) return back('error')

    const next = await completeAuthorization(data, state, code)
    const { error } = await supabase
      .from('ai_mcp_servers')
      .update({ oauth_data: sealOAuthData(next) })
      .eq('id', server.id)
      .eq('account_id', accountId)
    return back(error ? 'error' : 'ok')
  } catch (err) {
    console.error('[ai/mcp oauth callback] error:', err)
    return back('error')
  }
}
