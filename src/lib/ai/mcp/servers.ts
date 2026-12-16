import type { SupabaseClient } from '@supabase/supabase-js'
import { encrypt, decrypt } from '@/lib/whatsapp/encryption'
import { sanitizeIcon } from './icon'
import {
  ensureAccessToken,
  oauthStatus,
  readOAuthData,
  sealOAuthData,
  type OAuthStatus,
} from './oauth'

/** Account-wide cap; agents pick from these. */
export const MAX_MCP_SERVERS_PER_ACCOUNT = 20
export { MAX_MCP_SERVERS_PER_AGENT } from './limits'
import { MAX_MCP_SERVERS_PER_AGENT } from './limits'

/** A row of `ai_mcp_servers`. The header value is encrypted. */
export interface McpServerRow {
  id: string
  name: string
  url: string
  header_name: string | null
  header_value: string | null
  is_active: boolean
  auth_type: 'header' | 'oauth'
  oauth_data: string | null
  icon: string | null
}

export const MCP_SERVER_COLUMNS =
  'id, name, url, header_name, header_value, is_active, auth_type, oauth_data, icon'

/** What the browser sees: never the secret. */
export interface PublicMcpServer {
  id: string
  name: string
  url: string
  header_name: string | null
  has_secret: boolean
  is_active: boolean
  auth_type: 'header' | 'oauth'
  oauth_status: OAuthStatus
  icon: string | null
}

/** Decrypted, ready to connect. */
export interface McpServerConfig {
  id: string
  name: string
  url: string
  headerName: string | null
  headerValue: string | null
}

export function toPublicServer(row: McpServerRow): PublicMcpServer {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    header_name: row.header_name,
    has_secret: !!row.header_value,
    is_active: row.is_active,
    auth_type: row.auth_type,
    icon: row.icon ?? null,
    oauth_status:
      row.auth_type === 'oauth' ? oauthStatus(readOAuthData(row.oauth_data)) : 'none',
  }
}

/** Decrypt for use; null when the stored secret can't be decrypted. */
export function toServerConfig(row: McpServerRow): McpServerConfig | null {
  if (row.auth_type === 'oauth') return null
  let headerValue: string | null = null
  if (row.header_value) {
    try {
      headerValue = decrypt(row.header_value)
    } catch {
      return null
    }
  }
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    headerName: row.header_name,
    headerValue,
  }
}

/**
 * The servers an agent may use right now: only the ids it lists, only
 * active ones, capped. Works with the service-role client.
 */
export async function loadAssignedServers(
  db: SupabaseClient,
  accountId: string,
  ids: string[] | null | undefined,
): Promise<McpServerConfig[]> {
  const wanted = (ids ?? []).slice(0, MAX_MCP_SERVERS_PER_AGENT)
  if (wanted.length === 0) return []
  const { data, error } = await db
    .from('ai_mcp_servers')
    .select(MCP_SERVER_COLUMNS)
    .eq('account_id', accountId)
    .eq('is_active', true)
    .in('id', wanted)
  if (error) throw error
  const byId = new Map(
    ((data ?? []) as McpServerRow[]).map((r) => [r.id, r]),
  )
  // Keep the agent's own order so tool names (s1_, s2_) stay stable.
  const rows = wanted
    .map((id) => byId.get(id))
    .filter((r): r is McpServerRow => !!r)
  const configs = await Promise.all(rows.map((r) => resolveServerConfig(db, r)))
  return configs.filter((c): c is McpServerConfig => !!c)
}

/**
 * Ready-to-connect config for any auth type. OAuth servers get a fresh
 * bearer token (refreshed and persisted when needed); null when the
 * server has not been signed in or the refresh failed.
 */
export async function resolveServerConfig(
  db: SupabaseClient,
  row: McpServerRow,
): Promise<McpServerConfig | null> {
  if (row.auth_type !== 'oauth') return toServerConfig(row)
  const data = readOAuthData(row.oauth_data)
  if (!data) return null
  const got = await ensureAccessToken(data)
  if (!got) return null
  if (got.updated) {
    await db
      .from('ai_mcp_servers')
      .update({ oauth_data: sealOAuthData(got.updated) })
      .eq('id', row.id)
  }
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    headerName: 'Authorization',
    headerValue: `Bearer ${got.token}`,
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Clean a `mcp_server_ids` body field: uuids only, deduped, capped. */
export function sanitizeServerIds(input: unknown): string[] {
  if (!Array.isArray(input)) return []
  return Array.from(
    new Set(
      input.filter((x): x is string => typeof x === 'string' && UUID.test(x)),
    ),
  ).slice(0, MAX_MCP_SERVERS_PER_AGENT)
}

const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/
const RESERVED_HEADERS = new Set([
  'host',
  'content-length',
  'content-type',
  'accept',
  'connection',
  'transfer-encoding',
  'mcp-session-id',
  'mcp-protocol-version',
])

export type McpInputError =
  | 'mcp_name_required'
  | 'mcp_url_required'
  | 'mcp_header_invalid'
  | 'mcp_icon_invalid'

/** Api.* message keys for each input error. */
export const MCP_ERRORS: Record<McpInputError, string> = {
  mcp_name_required: 'ai.mcpNameRequired',
  mcp_url_required: 'ai.mcpUrlRequired',
  mcp_header_invalid: 'ai.mcpHeaderInvalid',
  mcp_icon_invalid: 'ai.mcpIconInvalid',
}

export interface ParsedServerInput {
  name: string
  url: string
  headerName: string | null
  /** New plaintext secret, or '' to keep/clear per `headerName`. */
  rawValue: string
  isActive: boolean
  authType: 'header' | 'oauth'
  /** undefined = leave as is; null = use the site's favicon. */
  icon: string | null | undefined
}

/** Parse + clamp a create/update body. Pure, so it's unit-testable. */
export function parseServerInput(
  body: Record<string, unknown>,
): { ok: true; value: ParsedServerInput } | { ok: false; error: McpInputError } {
  const url = typeof body.url === 'string' ? body.url.trim() : ''
  if (!url) return { ok: false, error: 'mcp_url_required' }
  let name = typeof body.name === 'string' ? body.name.trim().slice(0, 60) : ''
  if (!name) {
    try {
      name = new URL(url).hostname
    } catch {
      return { ok: false, error: 'mcp_name_required' }
    }
  }
  const authType = body.auth_type === 'oauth' ? 'oauth' : 'header'
  let icon: string | null | undefined
  if ('icon' in body) {
    const clean = sanitizeIcon(body.icon)
    if (clean === 'invalid') return { ok: false, error: 'mcp_icon_invalid' }
    icon = clean
  }
  const headerName =
    authType === 'oauth' || typeof body.header_name !== 'string'
      ? ''
      : body.header_name.trim()
  if (
    headerName &&
    (!HEADER_NAME.test(headerName) ||
      RESERVED_HEADERS.has(headerName.toLowerCase()))
  ) {
    return { ok: false, error: 'mcp_header_invalid' }
  }
  return {
    ok: true,
    value: {
      name,
      url,
      headerName: headerName || null,
      rawValue:
        typeof body.header_value === 'string' ? body.header_value.trim() : '',
      isActive: body.is_active !== false,
      authType,
      icon,
    },
  }
}

/** The stored secret for a row being saved. */
export function nextHeaderValue(
  parsed: ParsedServerInput,
  existing: string | null,
): string | null {
  if (!parsed.headerName) return null
  return parsed.rawValue ? encrypt(parsed.rawValue) : existing
}

/** Keep only the ids that belong to this account (RLS-scoped client OK for admins). */
export async function ownedServerIds(
  db: SupabaseClient,
  accountId: string,
  ids: string[],
): Promise<string[]> {
  if (ids.length === 0) return []
  const { data } = await db
    .from('ai_mcp_servers')
    .select('id')
    .eq('account_id', accountId)
    .in('id', ids)
  const owned = new Set((data ?? []).map((r) => (r as { id: string }).id))
  return ids.filter((id) => owned.has(id))
}
