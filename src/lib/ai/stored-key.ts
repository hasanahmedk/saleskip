import { isCompatibleProvider, type AiProvider } from './types'
import { normalizeAnthropicCompatibleBaseUrl } from './providers/anthropic-compatible'
import { normalizeOpenAiCompatibleBaseUrl } from './providers/openai-compatible'

export interface StoredAiCredentials {
  provider: AiProvider
  base_url: string | null
}

function sameEndpoint(
  provider: AiProvider,
  a: string | null,
  b: string | null,
): boolean {
  const normalize =
    provider === 'anthropic_compatible'
      ? normalizeAnthropicCompatibleBaseUrl
      : normalizeOpenAiCompatibleBaseUrl
  try {
    return normalize(a ?? '') === normalize(b ?? '')
  } catch {
    return false
  }
}

export function canReuseStoredAiKey(
  stored: StoredAiCredentials | null | undefined,
  provider: AiProvider,
  baseUrl: string | null,
): boolean {
  if (!stored || stored.provider !== provider) return false
  if (!isCompatibleProvider(provider)) return true
  return sameEndpoint(provider, stored.base_url, baseUrl)
}
