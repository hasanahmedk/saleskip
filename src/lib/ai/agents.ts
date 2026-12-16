import type { SupabaseClient } from '@supabase/supabase-js'
import { decrypt } from '@/lib/whatsapp/encryption'
import type { AiConfig, AiProvider } from './types'
import { sanitizeLeadSettings } from './lead'
import { agentServesNumber } from '@/lib/whatsapp/numbers'

/** Routing rules. An empty rule set matches every message. */
export interface AgentRules {
  /** Case-insensitive substrings; any one in the customer's message matches. */
  keywords?: string[]
  /** Contact tag ids; the contact carrying any one of them matches. */
  tag_ids?: string[]
}

export interface AiAgentRow {
  id: string
  name: string
  description: string | null
  provider: AiProvider
  model: string
  base_url: string | null
  api_key: string
  system_prompt: string | null
  is_active: boolean
  auto_reply_max_per_conversation: number
  priority: number
  rules: AgentRules | null
  lead_capture: unknown
  mcp_server_ids: string[] | null
  number_ids: string[] | null
  role: 'responder' | 'specialist'
  delegate_agent_ids: string[] | null
}

export const AGENT_COLUMNS =
  'id, name, description, provider, model, base_url, api_key, system_prompt, is_active, auto_reply_max_per_conversation, priority, rules, lead_capture, mcp_server_ids, number_ids, role, delegate_agent_ids'

export const MAX_KEYWORDS = 20
export const MAX_TAG_RULES = 20

/** Coerce arbitrary input into well-formed rules (trimmed, deduped, capped). */
export function sanitizeRules(input: unknown): AgentRules {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const strings = (v: unknown, max: number): string[] =>
    Array.isArray(v)
      ? Array.from(
          new Set(
            v
              .filter((x): x is string => typeof x === 'string')
              .map((x) => x.trim())
              .filter((x) => x.length > 0 && x.length <= 80),
          ),
        ).slice(0, max)
      : []
  const keywords = strings(raw.keywords, MAX_KEYWORDS)
  const tag_ids = strings(raw.tag_ids, MAX_TAG_RULES)
  return {
    ...(keywords.length ? { keywords } : {}),
    ...(tag_ids.length ? { tag_ids } : {}),
  }
}

export interface RoutingContext {
  /** The customer's latest message text. */
  text: string
  /** Tag ids on the conversation's contact. */
  tagIds: string[]
  /** The WhatsApp number the conversation is on. */
  numberId?: string | null
}

/**
 * Does one agent's rule set accept this conversation? Keywords and tags
 * are alternatives (either can qualify the agent); a rule set with
 * neither is a catch-all.
 */
export function agentMatches(
  rules: AgentRules | null | undefined,
  ctx: RoutingContext,
): boolean {
  const keywords = rules?.keywords ?? []
  const tagIds = rules?.tag_ids ?? []
  if (keywords.length === 0 && tagIds.length === 0) return true
  const text = ctx.text.toLowerCase()
  if (keywords.some((k) => text.includes(k.toLowerCase()))) return true
  if (tagIds.some((id) => ctx.tagIds.includes(id))) return true
  return false
}

/** First active agent (priority ascending, then oldest) whose rules match. */
export function pickAgent<
  T extends {
    is_active: boolean
    priority: number
    rules: AgentRules | null
    number_ids?: string[] | null
  },
>(agents: T[], ctx: RoutingContext): T | null {
  return (
    agents
      .filter((a) => a.is_active && agentServesNumber(a.number_ids, ctx.numberId))
      .sort((a, b) => a.priority - b.priority)
      .find((a) => agentMatches(a.rules, ctx)) ?? null
  )
}

/** Active agents for an account, in routing order. */
export async function loadActiveAgents(
  db: SupabaseClient,
  accountId: string,
): Promise<AiAgentRow[]> {
  const { data, error } = await db
    .from('ai_agents')
    .select(AGENT_COLUMNS)
    .eq('account_id', accountId)
    .eq('is_active', true)
    // Specialists never answer customers; other agents ask them.
    .eq('role', 'responder')
    .order('priority', { ascending: true })
    .order('created_at', { ascending: true })
  if (error) throw error
  return (data ?? []) as unknown as AiAgentRow[]
}

/**
 * Turn a routed agent into the `AiConfig` the generator consumes.
 * Account-level settings (handoff target, embeddings key) come from the
 * default config when there is one. Throws if the stored key can't be
 * decrypted.
 */
export function agentToConfig(
  agent: AiAgentRow,
  base: Pick<AiConfig, 'handoffAgentId' | 'embeddingsApiKey'> | null,
): AiConfig {
  return {
    provider: agent.provider,
    model: agent.model,
    baseUrl: agent.base_url,
    apiKey: decrypt(agent.api_key),
    systemPrompt: agent.system_prompt,
    isActive: agent.is_active,
    autoReplyEnabled: true,
    autoReplyMaxPerConversation: agent.auto_reply_max_per_conversation,
    handoffAgentId: base?.handoffAgentId ?? null,
    embeddingsApiKey: base?.embeddingsApiKey ?? null,
    agentId: agent.id,
    agentName: agent.name,
    leadCapture: sanitizeLeadSettings(agent.lead_capture),
    mcpServerIds: agent.mcp_server_ids ?? [],
    numberIds: agent.number_ids ?? [],
    delegateAgentIds: agent.role === 'specialist' ? [] : (agent.delegate_agent_ids ?? []),
  }
}
