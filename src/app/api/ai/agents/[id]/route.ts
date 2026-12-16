import { ownedNumberIds } from '@/lib/whatsapp/numbers'
import { NextResponse } from 'next/server'
import { requireRole, toErrorResponse } from '@/lib/auth/account'
import { checkRateLimit, rateLimitResponse, RATE_LIMITS } from '@/lib/rate-limit'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'
import { validateAiCredentials } from '@/lib/ai/validate'
import { AiError, isCompatibleProvider, type AiProvider } from '@/lib/ai/types'
import { assertCompatibleBaseUrl } from '@/lib/ai/providers/validate-url'
import { canReuseStoredAiKey } from '@/lib/ai/stored-key'
import { parseAgentInput, type AgentInputError } from '@/lib/ai/agent-input'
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

type Ctx = { params: Promise<{ id: string }> }

/**
 * PUT /api/ai/agents/:id — admin+. Omit `api_key` to keep the stored one.
 * The provider is only called when credentials/endpoint/model changed.
 */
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
    const parsed = parseAgentInput(body as Record<string, unknown>)
    if (!parsed.ok) {
      return NextResponse.json({ error: t(INPUT_ERRORS[parsed.error]) }, { status: 400 })
    }
    const v = parsed.value

    const { data: existing } = await supabase
      .from('ai_agents')
      .select('id, provider, model, base_url, api_key')
      .eq('id', id)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!existing) {
      return NextResponse.json({ error: t('ai.agentNotFound') }, { status: 404 })
    }

    let baseUrl = v.baseUrl
    if (isCompatibleProvider(v.provider)) {
      if (!v.baseUrlProvided && existing.provider === v.provider) {
        baseUrl = existing.base_url
      }
      if (!baseUrl) {
        return NextResponse.json({ error: t('ai.baseUrlRequired') }, { status: 400 })
      }
      try {
        assertCompatibleBaseUrl(v.provider, baseUrl)
      } catch (err) {
        return NextResponse.json(
          { error: err instanceof AiError ? err.message : t('ai.baseUrlInvalid') },
          { status: 400 },
        )
      }
    }

    let apiKeyPlain: string
    if (v.rawKey) {
      apiKeyPlain = v.rawKey
    } else if (
      canReuseStoredAiKey(
        { provider: existing.provider as AiProvider, base_url: existing.base_url },
        v.provider,
        baseUrl,
      )
    ) {
      try {
        apiKeyPlain = decrypt(existing.api_key)
      } catch {
        return NextResponse.json({ error: t('ai.storedKeyReenter') }, { status: 400 })
      }
    } else {
      return NextResponse.json({ error: t('ai.apiKeyRequired') }, { status: 400 })
    }

    const credentialsChanged =
      v.rawKey !== '' ||
      v.provider !== existing.provider ||
      v.model !== existing.model ||
      baseUrl !== (existing.base_url ?? null)
    if (credentialsChanged) {
      try {
        await validateAiCredentials({
          provider: v.provider,
          model: v.model,
          apiKey: apiKeyPlain,
          baseUrl,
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
        console.error('[ai/agents PUT] validation error:', err)
        return NextResponse.json({ error: t('ai.validateWithProviderFailed') }, { status: 400 })
      }
    }

    const update: Record<string, unknown> = {
      name: v.name,
      description: v.description,
      provider: v.provider,
      model: v.model,
      base_url: baseUrl,
      system_prompt: v.systemPrompt,
      is_active: v.isActive,
      auto_reply_max_per_conversation: v.maxPer,
      priority: v.priority,
      rules: v.rules,
      lead_capture: v.leadCapture,
    }
    update.role = v.role
    if (v.role === 'specialist') {
      update.delegate_agent_ids = []
    } else if ('delegate_agent_ids' in (body as Record<string, unknown>)) {
      update.delegate_agent_ids = await ownedSpecialistIds(
        supabase,
        accountId,
        (body as Record<string, unknown>).delegate_agent_ids,
        id,
      )
    }
    // Only touch the assignment when the client sent it.
    if ('number_ids' in (body as Record<string, unknown>)) {
      update.number_ids = await ownedNumberIds(
        supabase,
        accountId,
        (body as Record<string, unknown>).number_ids,
      )
    }
    if ('mcp_server_ids' in (body as Record<string, unknown>)) {
      update.mcp_server_ids = await ownedServerIds(
        supabase,
        accountId,
        sanitizeServerIds((body as Record<string, unknown>).mcp_server_ids),
      )
    }
    if (v.rawKey) update.api_key = encrypt(v.rawKey)

    const { error } = await supabase
      .from('ai_agents')
      .update(update)
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      console.error('[ai/agents PUT] update error:', error)
      return NextResponse.json({ error: t('ai.saveConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}

/** DELETE /api/ai/agents/:id — admin+. */
export async function DELETE(_request: Request, { params }: Ctx) {
  try {
    const { id } = await params
    const { supabase, accountId } = await requireRole('admin')
    const { error } = await supabase
      .from('ai_agents')
      .delete()
      .eq('id', id)
      .eq('account_id', accountId)
    if (error) {
      console.error('[ai/agents DELETE] error:', error)
      return NextResponse.json({ error: t('ai.deleteConfigFailed') }, { status: 500 })
    }
    return NextResponse.json({ success: true })
  } catch (err) {
    return toErrorResponse(err)
  }
}
