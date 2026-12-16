import { sanitizeLeadSettings, type LeadCaptureSettings } from './lead'
import { sanitizeRules, type AgentRules } from './agents'
import { isCompatibleProvider, type AiProvider } from './types'
import { isAiProvider } from './providers/validate-url'

export const MAX_AGENTS_PER_ACCOUNT = 20

export interface ParsedAgentInput {
  name: string
  description: string | null
  provider: AiProvider
  model: string
  baseUrl: string | null
  baseUrlProvided: boolean
  systemPrompt: string | null
  isActive: boolean
  maxPer: number
  priority: number
  rules: AgentRules
  rawKey: string
  leadCapture: LeadCaptureSettings
  role: 'responder' | 'specialist'
}

export type AgentInputError =
  | 'name_required'
  | 'provider_invalid'
  | 'model_required'
  | 'base_url_required'

/** Parse + clamp a create/update body. Pure, so it's unit-testable. */
export function parseAgentInput(
  body: Record<string, unknown>,
): { ok: true; value: ParsedAgentInput } | { ok: false; error: AgentInputError } {
  const name = typeof body.name === 'string' ? body.name.trim().slice(0, 80) : ''
  if (!name) return { ok: false, error: 'name_required' }
  if (!isAiProvider(body.provider)) return { ok: false, error: 'provider_invalid' }
  const provider = body.provider
  const model = typeof body.model === 'string' ? body.model.trim() : ''
  if (!model) return { ok: false, error: 'model_required' }

  const baseUrlProvided = 'base_url' in body
  const requested = typeof body.base_url === 'string' ? body.base_url.trim() : ''
  const baseUrl = isCompatibleProvider(provider) ? requested || null : null
  if (isCompatibleProvider(provider) && baseUrlProvided && !baseUrl) {
    return { ok: false, error: 'base_url_required' }
  }

  const description =
    typeof body.description === 'string' && body.description.trim()
      ? body.description.trim().slice(0, 300)
      : null
  const systemPrompt =
    typeof body.system_prompt === 'string' && body.system_prompt.trim()
      ? body.system_prompt.trim()
      : null

  let maxPer = Number(body.auto_reply_max_per_conversation)
  if (!Number.isFinite(maxPer)) maxPer = 3
  maxPer = Math.min(20, Math.max(1, Math.floor(maxPer)))

  let priority = Number(body.priority)
  if (!Number.isFinite(priority)) priority = 100
  priority = Math.min(1000, Math.max(0, Math.floor(priority)))

  return {
    ok: true,
    value: {
      name,
      description,
      provider,
      model,
      baseUrl,
      baseUrlProvided,
      systemPrompt,
      isActive: body.is_active === true,
      maxPer,
      priority,
      rules: sanitizeRules(body.rules),
      leadCapture: sanitizeLeadSettings(body.lead_capture),
      role: body.role === 'specialist' ? 'specialist' : 'responder',
      rawKey: typeof body.api_key === 'string' ? body.api_key.trim() : '',
    },
  }
}
