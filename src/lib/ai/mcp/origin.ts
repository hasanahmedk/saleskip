/** Public origin of this app, for OAuth redirect URIs. */
export function appOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim()
  if (configured) return configured.replace(/\/+$/, '')
  const host =
    request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto =
    request.headers.get('x-forwarded-proto') ??
    (host?.startsWith('localhost') || host?.startsWith('127.') ? 'http' : 'https')
  return host ? `${proto}://${host}` : new URL(request.url).origin
}

export const MCP_OAUTH_CALLBACK_PATH = '/api/ai/mcp-servers/oauth/callback'
