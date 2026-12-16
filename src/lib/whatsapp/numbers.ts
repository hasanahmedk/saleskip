import type { SupabaseClient } from '@supabase/supabase-js'

/** A whatsapp_config row as the untyped client returns it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type WaConfig = Record<string, any>

/** Most numbers one workspace may connect. */
export const MAX_NUMBERS_PER_ACCOUNT = 10

/**
 * Pick one WhatsApp number for an account.
 *
 * `preferredId` is the number a conversation lives on. When it is unset
 * or no longer exists, the account's default number answers; failing
 * that, the oldest one. Returns the same `{ data, error }` shape the
 * single-row queries it replaces did, so callers keep their handling.
 */
export async function selectNumber<T = Record<string, unknown>>(
  db: SupabaseClient,
  accountId: string,
  columns = '*',
  preferredId?: string | null,
  /** Return null instead of an error when the account has no number. */
  maybe = false,
): Promise<{ data: T | null; error: { message: string } | null }> {
  if (preferredId) {
    const { data } = await db
      .from('whatsapp_config')
      .select(columns)
      .eq('account_id', accountId)
      .eq('id', preferredId)
      .maybeSingle()
    if (data) return { data: data as T, error: null }
  }
  // Exactly one row per account is the default (partial unique index,
  // set by trigger), so this is a single-row read.
  const q = db
    .from('whatsapp_config')
    .select(columns)
    .eq('account_id', accountId)
    .eq('is_default', true)
  const { data, error } = maybe ? await q.maybeSingle() : await q.single()
  return { data: (data as T | null) ?? null, error }
}

/** The number a conversation lives on, or null. */
export async function conversationNumberId(
  db: SupabaseClient,
  conversationId: string | null | undefined,
): Promise<string | null> {
  if (!conversationId) return null
  const { data } = await db
    .from('conversations')
    .select('whatsapp_config_id')
    .eq('id', conversationId)
    .maybeSingle()
  return (data as { whatsapp_config_id: string | null } | null)?.whatsapp_config_id ?? null
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Keep only well-formed ids that are numbers of this account. */
export async function ownedNumberIds(
  db: SupabaseClient,
  accountId: string,
  input: unknown,
): Promise<string[]> {
  if (!Array.isArray(input)) return []
  const ids = Array.from(
    new Set(input.filter((x): x is string => typeof x === 'string' && UUID.test(x))),
  ).slice(0, MAX_NUMBERS_PER_ACCOUNT)
  if (ids.length === 0) return []
  const { data } = await db
    .from('whatsapp_config')
    .select('id')
    .eq('account_id', accountId)
    .in('id', ids)
  const owned = new Set((data ?? []).map((r: { id: string }) => r.id))
  return ids.filter((id) => owned.has(id))
}

/** An agent with no numbers chosen answers on all of them. */
export function agentServesNumber(
  numberIds: string[] | null | undefined,
  conversationNumberId: string | null | undefined,
): boolean {
  if (!numberIds || numberIds.length === 0) return true
  return !!conversationNumberId && numberIds.includes(conversationNumberId)
}
