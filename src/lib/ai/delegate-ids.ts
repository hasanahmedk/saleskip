import type { SupabaseClient } from '@supabase/supabase-js'
import { MAX_DELEGATES_PER_AGENT } from './delegates'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * Clean a `delegate_agent_ids` body field and keep only active-or-not
 * specialists of this account (never the agent itself).
 */
export async function ownedSpecialistIds(
  db: SupabaseClient,
  accountId: string,
  input: unknown,
  selfId: string | null = null,
): Promise<string[]> {
  if (!Array.isArray(input)) return []
  const ids = Array.from(
    new Set(input.filter((x): x is string => typeof x === 'string' && UUID.test(x))),
  )
    .filter((id) => id !== selfId)
    .slice(0, MAX_DELEGATES_PER_AGENT)
  if (ids.length === 0) return []
  const { data } = await db
    .from('ai_agents')
    .select('id')
    .eq('account_id', accountId)
    .eq('role', 'specialist')
    .in('id', ids)
  const ok = new Set((data ?? []).map((r) => (r as { id: string }).id))
  return ids.filter((id) => ok.has(id))
}
