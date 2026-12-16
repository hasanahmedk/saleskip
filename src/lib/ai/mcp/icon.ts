/** Largest stored logo, as text. A 64px PNG is a few KB. */
export const MCP_ICON_MAX_CHARS = 60000

const DATA_URL = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/

/**
 * Validate a logo coming from the browser. A small raster data URL or an
 * https address; anything else (SVG, scripts, http) is rejected. `''` and
 * null mean "use the site's own favicon".
 */
export function sanitizeIcon(v: unknown): string | null | 'invalid' {
  if (v === null || v === '') return null
  if (typeof v !== 'string') return 'invalid'
  const s = v.trim()
  if (s.length > MCP_ICON_MAX_CHARS) return 'invalid'
  if (DATA_URL.test(s)) return s
  if (s.length <= 500) {
    try {
      const u = new URL(s)
      if (u.protocol === 'https:') return s
    } catch {
      /* fall through */
    }
  }
  return 'invalid'
}
