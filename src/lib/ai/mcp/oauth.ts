import { createHash, randomBytes } from 'node:crypto'
import { AiError } from '../types'
import { allowedPrivateHosts } from '../providers/openai-compatible'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { pinnedFetch } from '@/lib/webhooks/pinned-fetch'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'

// ============================================================
// OAuth for remote MCP servers (MCP authorization spec): protected
// resource + authorization server discovery, dynamic client
// registration, authorization code + PKCE, refresh. Every request goes
// through the SSRF guard.
// ============================================================

const TIMEOUT_MS = 10_000
const MAX_BODY = 256 * 1024
/** Refresh a little early so a token never expires mid-conversation. */
const EXPIRY_SKEW_MS = 60_000
const PENDING_TTL_MS = 15 * 60_000

export interface OAuthTokens {
  access_token: string
  refresh_token?: string
  /** Epoch ms; absent when the server did not say. */
  expires_at?: number
}

export interface OAuthData {
  authorization_endpoint: string
  token_endpoint: string
  client_id: string
  client_secret?: string
  /** The MCP server URL, sent as the RFC 8707 `resource`. */
  resource: string
  scope?: string
  pending?: {
    state: string
    verifier: string
    redirect_uri: string
    created_at: number
  }
  tokens?: OAuthTokens
}

export function readOAuthData(blob: string | null): OAuthData | null {
  if (!blob) return null
  try {
    return JSON.parse(decrypt(blob)) as OAuthData
  } catch {
    return null
  }
}

export function sealOAuthData(data: OAuthData): string {
  return encrypt(JSON.stringify(data))
}

export type OAuthStatus = 'none' | 'pending' | 'connected'

export function oauthStatus(data: OAuthData | null): OAuthStatus {
  if (data?.tokens?.access_token) return 'connected'
  if (data?.pending) return 'pending'
  return 'none'
}

function oauthError(message: string, code = 'oauth_error'): AiError {
  return new AiError(message, { code, status: 400 })
}

async function guardedFetch(
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Response> {
  let ok = false
  try {
    ok = await isDeliverableUrl(url, { allowPrivateHosts: allowedPrivateHosts() })
  } catch {
    ok = false
  }
  if (!ok) throw oauthError('That address is not reachable from here', 'blocked_url')
  try {
    return await pinnedFetch(
      url,
      { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) },
      { allowPrivateHosts: allowedPrivateHosts() },
    )
  } catch (err) {
    throw oauthError(
      `Could not reach ${new URL(url).host}: ${err instanceof Error ? err.message : String(err)}`,
    )
  }
}

async function getJson(url: string): Promise<Record<string, unknown> | null> {
  const res = await guardedFetch(url, { headers: { Accept: 'application/json' } })
  if (!res.ok) {
    await res.body?.cancel().catch(() => {})
    return null
  }
  const text = await res.text()
  if (text.length > MAX_BODY) return null
  try {
    const v = JSON.parse(text)
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : null
  } catch {
    return null
  }
}

const str = (v: unknown): string | null =>
  typeof v === 'string' && v ? v : null

/** `.well-known` URL with the resource path inserted (RFC 8414 / 9728). */
function wellKnown(base: string, name: string): string {
  const u = new URL(base)
  const path = u.pathname.replace(/\/+$/, '')
  return `${u.origin}/.well-known/${name}${path}`
}

function httpsOrAllowed(raw: string): string {
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    throw oauthError('The server sent an invalid OAuth address')
  }
  const host = u.hostname.toLowerCase()
  if (u.protocol !== 'https:' && !allowedPrivateHosts().has(host)) {
    throw oauthError('The server sent a non-HTTPS OAuth address')
  }
  return u.toString()
}

interface AuthServerMeta {
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint: string | null
  scopes: string | null
}

/** Find the authorization server for an MCP server URL and read its metadata. */
export async function discover(mcpUrl: string): Promise<AuthServerMeta> {
  const origin = new URL(mcpUrl).origin
  let issuer = origin

  // 1. Ask the MCP server itself; a 401 may point at its resource metadata.
  let metaUrl: string | null = null
  try {
    const probe = await guardedFetch(mcpUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 0, method: 'ping' }),
    })
    const hdr = probe.headers.get('www-authenticate') ?? ''
    await probe.body?.cancel().catch(() => {})
    metaUrl = /resource_metadata="?([^",\s]+)"?/i.exec(hdr)?.[1] ?? null
  } catch {
    // fall through to well-known guesses
  }
  const candidates = [
    metaUrl,
    wellKnown(mcpUrl, 'oauth-protected-resource'),
    `${origin}/.well-known/oauth-protected-resource`,
  ].filter((x): x is string => !!x)
  for (const c of candidates) {
    const prm = await getJson(httpsOrAllowed(c))
    const first = Array.isArray(prm?.authorization_servers)
      ? str(prm.authorization_servers[0])
      : null
    if (first) {
      issuer = first
      break
    }
  }

  // 2. Authorization server metadata.
  const asCandidates = [
    wellKnown(issuer, 'oauth-authorization-server'),
    `${new URL(issuer).origin}/.well-known/oauth-authorization-server`,
    wellKnown(issuer, 'openid-configuration'),
    `${issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`,
  ]
  for (const c of asCandidates) {
    const m = await getJson(httpsOrAllowed(c))
    const auth = str(m?.authorization_endpoint)
    const token = str(m?.token_endpoint)
    if (m && auth && token) {
      const scopes = Array.isArray(m.scopes_supported)
        ? m.scopes_supported.filter((s): s is string => typeof s === 'string').join(' ')
        : ''
      return {
        authorization_endpoint: httpsOrAllowed(auth),
        token_endpoint: httpsOrAllowed(token),
        registration_endpoint: str(m.registration_endpoint)
          ? httpsOrAllowed(str(m.registration_endpoint)!)
          : null,
        scopes: scopes || null,
      }
    }
  }
  throw oauthError(
    'This server does not advertise OAuth sign-in. Use an auth header instead.',
    'oauth_unsupported',
  )
}

/** Register SaleSkip as an OAuth client (RFC 7591). */
async function registerClient(
  endpoint: string,
  redirectUri: string,
): Promise<{ client_id: string; client_secret?: string }> {
  const res = await guardedFetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      client_name: 'SaleSkip',
      redirect_uris: [redirectUri],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  })
  const text = await res.text()
  if (!res.ok) {
    throw oauthError('The server refused to register SaleSkip as an OAuth client')
  }
  try {
    const j = JSON.parse(text) as Record<string, unknown>
    const id = str(j.client_id)
    if (!id) throw new Error('no client_id')
    return { client_id: id, client_secret: str(j.client_secret) ?? undefined }
  } catch {
    throw oauthError('The server sent an invalid client registration')
  }
}

const b64url = (b: Buffer) => b.toString('base64url')

/**
 * Begin sign-in: discover, register, and return the sealed state to
 * store plus the URL to send the user to.
 */
export async function startAuthorization(
  serverId: string,
  mcpUrl: string,
  redirectUri: string,
): Promise<{ data: OAuthData; authUrl: string }> {
  const meta = await discover(mcpUrl)
  if (!meta.registration_endpoint) {
    throw oauthError(
      'This server needs a pre-registered OAuth client, which is not supported. Use an auth header instead.',
      'oauth_no_registration',
    )
  }
  const client = await registerClient(meta.registration_endpoint, redirectUri)

  const verifier = b64url(randomBytes(32))
  const state = `${serverId}.${b64url(randomBytes(16))}`
  const data: OAuthData = {
    authorization_endpoint: meta.authorization_endpoint,
    token_endpoint: meta.token_endpoint,
    client_id: client.client_id,
    client_secret: client.client_secret,
    resource: mcpUrl,
    scope: meta.scopes ?? undefined,
    pending: { state, verifier, redirect_uri: redirectUri, created_at: Date.now() },
  }
  const u = new URL(meta.authorization_endpoint)
  u.searchParams.set('response_type', 'code')
  u.searchParams.set('client_id', client.client_id)
  u.searchParams.set('redirect_uri', redirectUri)
  u.searchParams.set('state', state)
  u.searchParams.set('code_challenge', b64url(createHash('sha256').update(verifier).digest()))
  u.searchParams.set('code_challenge_method', 'S256')
  u.searchParams.set('resource', mcpUrl)
  if (data.scope) u.searchParams.set('scope', data.scope)
  return { data, authUrl: u.toString() }
}

function toTokens(j: Record<string, unknown>, prev?: OAuthTokens): OAuthTokens {
  const access = str(j.access_token)
  if (!access) throw oauthError('The server did not return an access token')
  const expiresIn = Number(j.expires_in)
  return {
    access_token: access,
    refresh_token: str(j.refresh_token) ?? prev?.refresh_token,
    expires_at: Number.isFinite(expiresIn) && expiresIn > 0
      ? Date.now() + expiresIn * 1000
      : undefined,
  }
}

async function tokenRequest(
  data: OAuthData,
  params: Record<string, string>,
): Promise<Record<string, unknown>> {
  const body = new URLSearchParams({
    ...params,
    client_id: data.client_id,
    resource: data.resource,
    ...(data.client_secret ? { client_secret: data.client_secret } : {}),
  })
  const res = await guardedFetch(data.token_endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: body.toString(),
  })
  const text = await res.text()
  if (!res.ok) throw oauthError('The server rejected the sign-in', 'oauth_rejected')
  try {
    return JSON.parse(text) as Record<string, unknown>
  } catch {
    throw oauthError('The server sent an invalid token response')
  }
}

/** Finish sign-in with the `code` from the callback. */
export async function completeAuthorization(
  data: OAuthData,
  state: string,
  code: string,
): Promise<OAuthData> {
  const p = data.pending
  if (!p || p.state !== state || Date.now() - p.created_at > PENDING_TTL_MS) {
    throw oauthError('This sign-in link expired. Start again.', 'oauth_expired')
  }
  const j = await tokenRequest(data, {
    grant_type: 'authorization_code',
    code,
    redirect_uri: p.redirect_uri,
    code_verifier: p.verifier,
  })
  return { ...data, pending: undefined, tokens: toTokens(j) }
}

/**
 * A usable access token, refreshing when it is about to expire.
 * `updated` is set when the stored data changed and must be persisted.
 */
export async function ensureAccessToken(
  data: OAuthData,
): Promise<{ token: string; updated: OAuthData | null } | null> {
  const t = data.tokens
  if (!t?.access_token) return null
  const fresh = !t.expires_at || t.expires_at - EXPIRY_SKEW_MS > Date.now()
  if (fresh) return { token: t.access_token, updated: null }
  if (!t.refresh_token) return null
  try {
    const j = await tokenRequest(data, {
      grant_type: 'refresh_token',
      refresh_token: t.refresh_token,
    })
    const tokens = toTokens(j, t)
    return { token: tokens.access_token, updated: { ...data, tokens } }
  } catch {
    return null
  }
}
