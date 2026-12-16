import { decrypt } from './encryption'
import { parseAppSecrets, signatureMatches } from './webhook-signature'
import { isTemplateWebhookField } from './template-webhook'

/**
 * Ownership-scoped webhook signature verification.
 *
 * Meta signs the whole POST body with the App Secret of the app the WABA
 * is subscribed to. Because accounts may now store their own App Secret,
 * "accept any known secret" would let the admin of tenant A save a secret
 * they know and then forge deliveries naming tenant B's phone_number_id.
 *
 * So the signature is checked PER CHANGE against the secrets acceptable
 * for the account(s) that own that change's content:
 *
 *   - owner of a change = the account whose whatsapp_config.phone_number_id
 *     matches `value.metadata.phone_number_id`; failing that, the account
 *     whose whatsapp_config.waba_id matches `entry.id`. Template events
 *     (`message_template_*`, ...) are consumed by WABA id only, so they are
 *     owned by `entry.id` alone.
 *   - owner WITH its own app_secret: only that secret is acceptable.
 *   - owner WITHOUT one, or no owner at all: only the env secrets
 *     (META_APP_SECRET, comma list). Empty env list => nothing verifies.
 *   - a change that references several accounts must verify under a secret
 *     acceptable to ALL of them (set intersection), so a forger cannot
 *     pair their own phone id with a victim's WABA (or vice versa).
 *   - a stored secret that cannot be decrypted makes its owner unverifiable
 *     (fail closed — never falls back to the env secrets).
 *
 * Only changes whose signature verified are processed. Nothing is cached
 * across requests: every call re-reads whatsapp_config, so a rotated or
 * cleared secret takes effect on the very next delivery.
 */

export interface OwnerRow {
  account_id: string
  phone_number_id: string | null
  waba_id: string | null
  /** Ciphertext, as stored. */
  app_secret: string | null
}

interface WebhookChange {
  field?: unknown
  value?: { metadata?: { phone_number_id?: unknown } } | null
}
interface WebhookEntry {
  id?: unknown
  changes?: unknown
}

// PostgREST `in.(...)` is comma/paren-delimited: only plain digit ids may
// be interpolated. Anything else cannot match a stored (digits-only) id.
const ID_RE = /^\d{1,32}$/
const IN_CHUNK = 100

function digitId(v: unknown): string | null {
  return typeof v === 'string' && ID_RE.test(v) ? v : null
}

function asEntries(body: unknown): WebhookEntry[] | null {
  if (!body || typeof body !== 'object') return null
  const entry = (body as { entry?: unknown }).entry
  return Array.isArray(entry) ? (entry as WebhookEntry[]) : null
}

function changesOf(entry: WebhookEntry): WebhookChange[] {
  return Array.isArray(entry?.changes) ? (entry.changes as WebhookChange[]) : []
}

function phoneIdOf(change: WebhookChange): string | null {
  return digitId(change?.value?.metadata?.phone_number_id)
}

/** Every lookup key referenced by the body (deduped, digits only). */
export function collectIds(body: unknown): { phoneIds: string[]; wabaIds: string[] } {
  const phones = new Set<string>()
  const wabas = new Set<string>()
  for (const entry of asEntries(body) ?? []) {
    const waba = digitId(entry?.id)
    if (waba) wabas.add(waba)
    for (const change of changesOf(entry)) {
      const phone = phoneIdOf(change)
      if (phone) phones.add(phone)
    }
  }
  return { phoneIds: [...phones], wabaIds: [...wabas] }
}

// Minimal structural type for the supabase client (service role).
interface ConfigDb {
  from(table: 'whatsapp_config'): {
    select(columns: string): {
      in(
        column: string,
        values: string[],
      ): PromiseLike<{ data: OwnerRow[] | null; error: unknown }>
    }
  }
}

/** Load owning rows for the ids in the body. Throws on a DB error. */
export async function loadOwnerRows(
  db: ConfigDb,
  ids: { phoneIds: string[]; wabaIds: string[] },
): Promise<OwnerRow[]> {
  const rows: OwnerRow[] = []
  const run = async (column: 'phone_number_id' | 'waba_id', values: string[]) => {
    for (let i = 0; i < values.length; i += IN_CHUNK) {
      const { data, error } = await db
        .from('whatsapp_config')
        .select('account_id, phone_number_id, waba_id, app_secret')
        .in(column, values.slice(i, i + IN_CHUNK))
      if (error) throw new Error(`whatsapp_config owner lookup failed (${column})`)
      rows.push(...(data ?? []))
    }
  }
  await run('phone_number_id', ids.phoneIds)
  await run('waba_id', ids.wabaIds)
  return rows
}

/** Acceptable secrets for one owning account row. */
function secretsForRow(row: OwnerRow, envSecrets: string[]): string[] {
  if (!row.app_secret) return envSecrets
  try {
    const own = decrypt(row.app_secret).trim()
    return own ? [own] : []
  } catch {
    return [] // fail closed
  }
}

/** Secrets under which a signature for this change is acceptable. */
export function acceptableSecretsForChange(
  entry: WebhookEntry,
  change: WebhookChange,
  rows: OwnerRow[],
  envSecrets: string[],
): string[] {
  const phone = phoneIdOf(change)
  const waba = digitId(entry?.id)

  let owners: OwnerRow[] = []
  if (isTemplateWebhookField(change?.field as string)) {
    if (waba) owners = rows.filter((r) => r.waba_id === waba)
  } else {
    if (phone) owners = rows.filter((r) => r.phone_number_id === phone)
    if (owners.length === 0 && waba) owners = rows.filter((r) => r.waba_id === waba)
  }

  if (owners.length === 0) return envSecrets

  // Intersection across every distinct owning account.
  const byAccount = new Map<string, string[]>()
  for (const row of owners) {
    const set = secretsForRow(row, envSecrets)
    const prev = byAccount.get(row.account_id)
    byAccount.set(row.account_id, prev ? prev.filter((s) => set.includes(s)) : set)
  }
  const sets = [...byAccount.values()]
  return sets.reduce((acc, set) => acc.filter((s) => set.includes(s)))
}

export interface ScopedVerification {
  /** Body containing ONLY the verified changes (entries with none dropped). */
  body: { entry: unknown[] }
  verifiedChanges: number
  droppedChanges: number
}

/**
 * Pure core: filter `body` down to the changes whose signature verified.
 * `signatureHeader` must already be a well-formed `sha256=...` value.
 */
export function scopeBodyBySignature(
  body: unknown,
  rawBody: string,
  signatureHeader: string,
  rows: OwnerRow[],
  envSecrets: string[],
): ScopedVerification {
  const entries = asEntries(body)
  const out: unknown[] = []
  let verified = 0
  let dropped = 0

  // HMAC is computed once per distinct candidate secret per request.
  const memo = new Map<string, boolean>()
  const matches = (secret: string) => {
    let r = memo.get(secret)
    if (r === undefined) {
      r = signatureMatches(rawBody, signatureHeader, secret)
      memo.set(secret, r)
    }
    return r
  }

  for (const entry of entries ?? []) {
    const keep: unknown[] = []
    const changes = changesOf(entry)
    for (const change of changes) {
      const candidates = acceptableSecretsForChange(entry, change, rows, envSecrets)
      // Check every candidate (no early exit) — cost depends only on
      // configured secrets, not on which one matched.
      let ok = false
      for (const secret of candidates) if (matches(secret)) ok = true
      if (ok) keep.push(change)
      else dropped++
    }
    verified += keep.length
    if (keep.length > 0) out.push({ ...entry, changes: keep })
  }
  return { body: { entry: out }, verifiedChanges: verified, droppedChanges: dropped }
}

export type WebhookVerifyResult =
  | { ok: true; body: { entry: unknown[] }; verifiedChanges: number; droppedChanges: number }
  | { ok: false; status: 401 | 503; reason: string }

/**
 * Full pipeline used by POST: header shape check, owner lookup, scoped
 * verification. A body without any `entry[].changes[]` has no owner, so
 * it is checked against the env secrets only (and yields an empty,
 * harmless body).
 */
export async function verifyWebhookScoped(
  db: ConfigDb,
  rawBody: string,
  signatureHeader: string | null,
  body: unknown,
): Promise<WebhookVerifyResult> {
  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) {
    return { ok: false, status: 401, reason: 'missing or malformed signature header' }
  }
  const envSecrets = parseAppSecrets(process.env.META_APP_SECRET)

  let rows: OwnerRow[] = []
  try {
    rows = await loadOwnerRows(db, collectIds(body))
  } catch (err) {
    // Fail closed, but 503 so Meta retries instead of dropping the event.
    console.error('[webhook] owner lookup failed:', err instanceof Error ? err.message : 'unknown')
    return { ok: false, status: 503, reason: 'owner lookup failed' }
  }

  const entries = asEntries(body)
  const hasChanges = (entries ?? []).some((e) => changesOf(e).length > 0)
  if (!hasChanges) {
    if (envSecrets.length === 0) {
      console.error('[webhook] META_APP_SECRET is not set and no account secret applies — rejecting.')
      return { ok: false, status: 401, reason: 'no secret configured' }
    }
    const ok = envSecrets.some((s) => signatureMatches(rawBody, signatureHeader, s))
    return ok
      ? { ok: true, body: { entry: [] }, verifiedChanges: 0, droppedChanges: 0 }
      : { ok: false, status: 401, reason: 'invalid signature' }
  }

  const scoped = scopeBodyBySignature(body, rawBody, signatureHeader, rows, envSecrets)
  if (scoped.droppedChanges > 0) {
    console.warn(
      `[webhook] dropped ${scoped.droppedChanges} change(s) whose signature did not verify for their owning account`,
    )
  }
  if (scoped.verifiedChanges === 0) {
    return { ok: false, status: 401, reason: 'invalid signature' }
  }
  return { ok: true, ...scoped }
}
