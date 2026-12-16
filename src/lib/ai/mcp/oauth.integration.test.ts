import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  completeAuthorization,
  ensureAccessToken,
  oauthStatus,
  readOAuthData,
  sealOAuthData,
  startAuthorization,
} from './oauth'

let server: Server
let base: string
const seen: { path: string; body: string }[] = []
let tokenCalls = 0

beforeAll(async () => {
  process.env.WHATSAPP_ENCRYPTION_KEY ??= 'a'.repeat(64)
  server = createServer((req, res) => {
    let raw = ''
    req.on('data', (c) => (raw += c))
    req.on('end', () => {
      seen.push({ path: req.url ?? '', body: raw })
      const json = (code: number, v: unknown, h: Record<string, string> = {}) => {
        res.writeHead(code, { 'content-type': 'application/json', ...h })
        res.end(JSON.stringify(v))
      }
      const url = req.url ?? ''
      if (url === '/mcp') {
        return json(401, {}, {
          'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"`,
        })
      }
      if (url === '/.well-known/oauth-protected-resource/mcp')
        return json(200, { resource: `${base}/mcp`, authorization_servers: [base] })
      if (url.startsWith('/.well-known/oauth-authorization-server'))
        return json(200, {
          authorization_endpoint: `${base}/authorize`,
          token_endpoint: `${base}/token`,
          registration_endpoint: `${base}/register`,
          scopes_supported: ['read', 'write'],
        })
      if (url === '/register') return json(201, { client_id: 'client-1' })
      if (url === '/token') {
        tokenCalls++
        const p = new URLSearchParams(raw)
        if (p.get('grant_type') === 'refresh_token')
          return json(200, { access_token: 'access-2', expires_in: 3600 })
        return json(200, {
          access_token: 'access-1',
          refresh_token: 'refresh-1',
          expires_in: 1,
        })
      }
      json(404, {})
    })
  })
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  process.env.AI_PROVIDER_ALLOWED_PRIVATE_HOSTS = '127.0.0.1'
})

afterAll(() => {
  server.close()
})

describe('MCP OAuth', () => {
  it('discovers, registers, signs in with PKCE and refreshes', async () => {
    const redirect = 'https://app.example.com/api/ai/mcp-servers/oauth/callback'
    const { data, authUrl } = await startAuthorization('srv-1', `${base}/mcp`, redirect)

    const u = new URL(authUrl)
    expect(u.origin + u.pathname).toBe(`${base}/authorize`)
    expect(u.searchParams.get('client_id')).toBe('client-1')
    expect(u.searchParams.get('code_challenge_method')).toBe('S256')
    expect(u.searchParams.get('resource')).toBe(`${base}/mcp`)
    expect(u.searchParams.get('scope')).toBe('read write')
    expect(u.searchParams.get('state')).toBe(data.pending!.state)
    expect(oauthStatus(data)).toBe('pending')

    // Wrong state is refused before any token request.
    await expect(completeAuthorization(data, 'srv-1.nope', 'c')).rejects.toThrow(/expired/)
    expect(tokenCalls).toBe(0)

    const signedIn = await completeAuthorization(data, data.pending!.state, 'code-1')
    expect(oauthStatus(signedIn)).toBe('connected')
    expect(signedIn.pending).toBeUndefined()
    const tokenBody = new URLSearchParams(seen.find((s) => s.path === '/token')!.body)
    expect(tokenBody.get('code_verifier')).toBe(data.pending!.verifier)

    // Survives encryption round trip.
    expect(readOAuthData(sealOAuthData(signedIn))?.tokens?.access_token).toBe('access-1')

    // Token expired (1s) → refresh and flag for persisting.
    const expired = { ...signedIn, tokens: { ...signedIn.tokens!, expires_at: Date.now() - 1000 } }
    const got = await ensureAccessToken(expired)
    expect(got?.token).toBe('access-2')
    expect(got?.updated?.tokens?.refresh_token).toBe('refresh-1')
  })
})
