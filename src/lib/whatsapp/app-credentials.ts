import { encrypt } from './encryption'

/**
 * Per-account Meta App credentials (whatsapp_config.app_id / app_secret).
 *
 * `app_id` is public and stored as plain text. `app_secret` is encrypted
 * at rest exactly like access_token / verify_token and is NEVER returned
 * by any API — callers see only `has_app_secret`.
 */

/** Meta App ids are decimal digit strings (15-17 digits today). */
const APP_ID_RE = /^\d{5,32}$/
/** Meta issues App Secrets as 32 lowercase hex characters. */
const APP_SECRET_RE = /^[0-9a-fA-F]{32}$/

export interface AppCredentialsInput {
  /** undefined = keep stored. */
  appId: string | undefined
  /** undefined = keep stored. Plaintext; encrypt before storing. */
  appSecret: string | undefined
  /** Explicit "remove both" request. */
  clear: boolean
}

export type ParsedAppCredentials =
  | { ok: true; value: AppCredentialsInput }
  | { ok: false; field: 'app_id' | 'app_secret' | 'clear_app_credentials'; code: 'appIdDigits' | 'appSecretFormat' | 'clearConflict' }

function blank(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'string' && v.trim() === '')
}

/**
 * Validate the optional `app_id`, `app_secret` and `clear_app_credentials`
 * request fields. Blank / omitted values mean "keep what is stored" (the
 * settings form never receives the secret, so it arrives blank on every
 * save that did not deliberately change it). Removing the credentials is
 * only possible through `clear_app_credentials: true`.
 */
export function parseAppCredentialsInput(body: {
  app_id?: unknown
  app_secret?: unknown
  clear_app_credentials?: unknown
}): ParsedAppCredentials {
  const clear = body.clear_app_credentials === true

  let appId: string | undefined
  if (!blank(body.app_id)) {
    if (typeof body.app_id !== 'string' && typeof body.app_id !== 'number') {
      return { ok: false, field: 'app_id', code: 'appIdDigits' }
    }
    const s = String(body.app_id).trim()
    if (!APP_ID_RE.test(s)) return { ok: false, field: 'app_id', code: 'appIdDigits' }
    appId = s
  }

  let appSecret: string | undefined
  if (!blank(body.app_secret)) {
    // Not trimmed-and-accepted: a secret with embedded whitespace or a
    // stray quote is a paste mistake and would silently never verify.
    if (typeof body.app_secret !== 'string') {
      return { ok: false, field: 'app_secret', code: 'appSecretFormat' }
    }
    const s = body.app_secret.trim()
    if (!APP_SECRET_RE.test(s)) {
      return { ok: false, field: 'app_secret', code: 'appSecretFormat' }
    }
    appSecret = s
  }

  if (clear && (appId !== undefined || appSecret !== undefined)) {
    return { ok: false, field: 'clear_app_credentials', code: 'clearConflict' }
  }

  return { ok: true, value: { appId, appSecret, clear } }
}

export interface StoredAppCredentials {
  app_id: string | null
  /** Ciphertext as stored. */
  app_secret: string | null
}

/** Decide the values to persist given the request and the existing row. */
export function resolveAppCredentialsForSave(
  input: AppCredentialsInput,
  existing: StoredAppCredentials | null,
): StoredAppCredentials {
  if (input.clear) return { app_id: null, app_secret: null }
  return {
    app_id: input.appId ?? existing?.app_id ?? null,
    app_secret: input.appSecret ? encrypt(input.appSecret) : (existing?.app_secret ?? null),
  }
}

/** What GET exposes: the id, and only the *presence* of the secret. */
export function appCredentialsView(config: {
  app_id?: string | null
  app_secret?: string | null
}): { app_id: string | null; has_app_secret: boolean } {
  return {
    app_id: config.app_id ?? null,
    has_app_secret: Boolean(config.app_secret),
  }
}

/** The account's own app id, else the deployment's META_APP_ID. */
export function resolveAppId(accountAppId: string | null | undefined): string | undefined {
  const own = accountAppId?.trim()
  if (own) return own
  const env = process.env.META_APP_ID?.trim()
  return env || undefined
}
