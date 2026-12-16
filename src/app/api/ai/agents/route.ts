import { ownedNumberIds } from '@/lib/whatsapp/numbers'
import { NextResponse } from 'next/server'
import {
  getCurrentAccount,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt } from '@/lib/whatsapp/encryption'
import { validateAiCredentials } from '@/lib/ai/validate'
import { AiError, isCompatibleProvider } from '@/lib/ai/types'
import { assertCompatibleBaseUrl } from '@/lib/ai/providers/validate-url'
import {
  MAX_AGENTS_PER_ACCOUNT,
  parseAgentInput,
  type AgentInputError,
} from '@/lib/ai/agent-input'
import { ownedServerIds, sanitizeServerIds } from '@/lib/ai/mcp/servers'
import { ownedSpecialistIds } from '@/lib/ai/delegate-ids'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const INPUT_ERRORS: Record<AgentInputError, string> = {
  name_required: 'ai.agentNameRequired',
  provider_invalid: 'ai.providerInvalid',
  model_required: 'ai.modelRequired',
  base_url_required: 'ai.baseUrlRequired',
}

/**
 * GET /api/ai/agents — any member. Keys are never returned, only
 * `has_key`.
 */
export async function GET() {
  try {
    const { supabase, accountId } = await getCurrentAccount()
    const { data, error } = await supabase
      .from('ai_agents')
      .select(
        'id, name, description, provider, model, base_url, system_prompt, is_active, auto_reply_max_per_conversation, priority, rules, lead_capture, mcp_server_ids, number_ids, role, delegate_agent_ids, api_key',
      )
      .eq('account_id', accountId)
      .order('priority', { ascending: true })
      .order('created_at', { ascending: true })
    if (error) {
      console.error('[ai/agents GET] error:', error)
      return NextResponse.json({ error: t('ai.loadConfigFailed') }, { status: 500 })
    }
    const agents = (data ?? []).map(({ api_key, ...rest }) => ({
      ...rest,
      has_key: !!api_key,
    }))
    return NextResponse.json({ agents })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** POST /api/ai/agents — admin+. Verifies the key with the provider first. */
export async function POST(request: Request) {
  try {
    const { supabase, accountId, userId } = await requireRole('admin')
    const limit = checkRateLimit(`ai-config:${userId}`, RATE_LIMITS.adminAction)
    if (!limit.success) return rateLimitResponse(limit)

    const body = await request.json().catch(() => null)
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: t('common.invalidRequestBody') }, { status: 400 })
    }
    const parsed = parseAgentInput(body as Record<string, unknown>)
    if (!parsed.ok) {
      return NextResponse.json({ error: t(INPUT_ERRORS[parsed.error]) }, { status: 400 })
    }
    const v = parsed.value
    if (!v.rawKey) {
      return NextResponse.json({ error: t('ai.apiKeyRequired') }, { status: 400 })
    }
    if (isCompatibleProvider(v.provider)) {
      try {
        assertCompatibleBaseUrl(v.provider, v.baseUrl ?? '')
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof AiError ? err.message : t('ai.baseUrlInvalid') },
          { status: 400 },
        )
      }
    }

    const { count } = await supabase
      .from('ai_agents')
      .select('id', { count: 'exact', head: true })
      .eq('account_id', accountId)
    if ((count ?? 0) >= MAX_AGENTS_PER_ACCOUNT) {
      return NextResponse.json(
        { error: t('ai.agentLimit', { max: MAX_AGENTS_PER_ACCOUNT }) },
        { status: 400 },
      )
    }

    try {
      await validateAiCredentials({
        provider: v.provider,
        model: v.model,
        apiKey: v.rawKey,
        baseUrl: v.baseUrl,
        systemPrompt: v.systemPrompt,
        isActive: v.isActive,
        autoReplyEnabled: true,
        autoReplyMaxPerConversation: v.maxPer,
        handoffAgentId: null,
        embeddingsApiKey: null,
      })
    } catch (err) {
      if (err instanceof AiError) {
        return NextResponse.json({ error: err.message, code: err.code }, { status: 400 })
      }
      console.error('[ai/agents POST] validation error:', err)
      return NextResponse.json({ error: t('ai.validateWithProviderFailed') }, { status: 400 })
    }

    const { data, error } = await supabase
      .from('ai_agents')
      .insert({
        account_id: accountId,
        created_by: userId,
        name: v.name,
        description: v.description,
        provider: v.provider,
        model: v.model,
        base_url: v.baseUrl,
        api_key: encrypt(v.rawKey),
        system_prompt: v.systemPrompt,
        is_active: v.isActive,
        auto_reply_max_per_conversation: v.maxPer,
        priority: v.priority,
        rules: v.rules,
        lead_capture: v.leadCapture,
        role: v.role,
        delegate_agent_ids:
          v.role === 'specialist'
            ? []
            : await ownedSpecialistIds(
                supabase,
                accountId,
                (body as Record<string, unknown>).delegate_agent_ids,
              ),
        number_ids: await ownedNumberIds(
          supabase,
          accountId,
          (body as Record<string, unknown>).number_ids,
        ),
        mcp_server_ids: await ownedServerIds(
          supabase,
          accountId,
          sanitizeServerIds((body as Record<string, unknown>).mcp_server_ids),
        ),
      })
      .select('id')
      .single()
    if (error) {
      console.error('[ai/agents POST] insert error:', error)
      return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true, id: data.id })
  } catch (err) {
    return toErrorResponse(err)
  }
}
