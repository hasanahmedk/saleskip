export interface AiAccountStatus {
  autoReplyOn: boolean
}

export const AI_ACCOUNT_STATUS_TTL_MS = 30_000

const statusCache = new Map<string, { status: AiAccountStatus; expiresAt: number }>()

export function invalidateAiAccountStatus(accountId?: string): void {
  if (accountId) {
    statusCache.delete(accountId)
    namesCache.delete(accountId)
  } else {
    statusCache.clear()
    namesCache.clear()
  }
}

export async function fetchAiAccountStatus(
  accountId: string,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<AiAccountStatus> {
  const cached = statusCache.get(accountId)
  if (cached && cached.expiresAt > now()) return cached.status
  try {
    const res = await fetchImpl('/api/ai/config', { cache: 'no-store' })
    if (!res.ok) return { autoReplyOn: false }
    const j = await res.json()
    let autoReplyOn = !!(j?.configured && j?.is_active && j?.auto_reply_enabled)
    // Routed agents answer on their own: any active one means the bot is
    // live even with no default agent configured.
    if (!autoReplyOn) {
      try {
        const ar = await fetchImpl('/api/ai/agents', { cache: 'no-store' })
        if (ar?.ok) {
          const aj = await ar.json()
          autoReplyOn =
            Array.isArray(aj?.agents) &&
            aj.agents.some((a: { is_active?: boolean }) => a.is_active)
        }
      } catch {
        // keep the default-agent answer
      }
    }
    const status = { autoReplyOn }
    statusCache.set(accountId, { status, expiresAt: now() + AI_ACCOUNT_STATUS_TTL_MS })
    return status
  } catch {
    return { autoReplyOn: false }
  }
}

const namesCache = new Map<
  string,
  { names: Record<string, string>; expiresAt: number }
>()

/** Routed agents by id → name, cached briefly. Empty on any failure. */
export async function fetchAiAgentNames(
  accountId: string,
  fetchImpl: typeof fetch = fetch,
  now: () => number = Date.now,
): Promise<Record<string, string>> {
  const cached = namesCache.get(accountId)
  if (cached && cached.expiresAt > now()) return cached.names
  try {
    const res = await fetchImpl('/api/ai/agents', { cache: 'no-store' })
    if (!res?.ok) return {}
    const j = await res.json()
    const names = Object.fromEntries(
      ((j?.agents ?? []) as { id: string; name: string }[]).map((a) => [a.id, a.name]),
    )
    namesCache.set(accountId, { names, expiresAt: now() + AI_ACCOUNT_STATUS_TTL_MS })
    return names
  } catch {
    return {}
  }
}
