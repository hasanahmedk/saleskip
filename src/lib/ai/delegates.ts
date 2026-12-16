import type { SupabaseClient } from '@supabase/supabase-js'
import { AGENT_COLUMNS, agentToConfig, type AiAgentRow } from './agents'
import type { DelegateSpec } from './delegate-runtime'
import { generateReply } from './generate'
import { withMcpServers } from './mcp/runtime'
import { logAiUsage } from './usage'
import type { AiConfig } from './types'

import { MAX_DELEGATES_PER_AGENT } from './delegate-limits'

export { MAX_DELEGATES_PER_AGENT }

const INTERNAL_BRIEF =
  'You are being asked by another agent, not by a customer. Answer only what was asked, ' +
  'in plain concise text with the facts. Do not address a customer, do not use any handoff ' +
  'marker, and never make anything up. If you cannot find it, say so.'

/**
 * Resolve everything an agent may use while answering: its MCP servers
 * and the specialists it may ask. Specialists get their own MCP servers
 * but cannot ask anyone else, so a chain can never loop. Failures
 * degrade to "no tools"; the reply still goes out.
 */
export async function withAgentTools<T extends AiConfig>(
  db: SupabaseClient,
  accountId: string,
  config: T,
  ctx: { conversationId?: string | null } = {},
): Promise<T> {
  const withMcp = await withMcpServers(db, accountId, config)
  const ids = (config.delegateAgentIds ?? []).slice(0, MAX_DELEGATES_PER_AGENT)
  if (ids.length === 0) return withMcp
  try {
    const { data, error } = await db
      .from('ai_agents')
      .select(AGENT_COLUMNS)
      .eq('account_id', accountId)
      .eq('is_active', true)
      .eq('role', 'specialist')
      .in('id', ids)
    if (error) throw error
    const delegates: DelegateSpec[] = []
    for (const row of (data ?? []) as unknown as AiAgentRow[]) {
      let specCfg: AiConfig
      try {
        specCfg = await withMcpServers(db, accountId, {
          ...agentToConfig(row, null),
          delegateAgentIds: [],
        })
      } catch {
        continue // undecryptable key: skip this specialist
      }
      delegates.push({
        id: row.id,
        name: row.name,
        description: row.description ?? '',
        async ask(question) {
          const r = await generateReply({
            config: specCfg,
            systemPrompt: [specCfg.systemPrompt, INTERNAL_BRIEF]
              .filter(Boolean)
              .join('\n\n'),
            messages: [{ role: 'user', content: question }],
          })
          void logAiUsage(db, {
            accountId,
            conversationId: ctx.conversationId ?? null,
            mode: 'auto_reply',
            provider: specCfg.provider,
            model: specCfg.model,
            usage: r.usage,
            agentId: row.id,
          })
          return r.text
        },
      })
    }
    return { ...withMcp, delegates }
  } catch (err) {
    console.error('[ai delegates] could not load specialists:', err)
    return withMcp
  }
}
