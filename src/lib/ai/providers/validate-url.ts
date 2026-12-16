import { isCompatibleProvider, type AiProvider } from '../types'
import { normalizeAnthropicCompatibleBaseUrl } from './anthropic-compatible'
import { normalizeOpenAiCompatibleBaseUrl } from './openai-compatible'

export const ALL_PROVIDERS: readonly AiProvider[] = [
  'openai',
  'anthropic',
  'openai_compatible',
  'anthropic_compatible',
]

export function isAiProvider(value: unknown): value is AiProvider {
  return ALL_PROVIDERS.includes(value as AiProvider)
}

/** Throws `AiError` when the base URL is unusable for this provider. */
export function assertCompatibleBaseUrl(
  provider: AiProvider,
  baseUrl: string,
): void {
  if (!isCompatibleProvider(provider)) return
  if (provider === 'anthropic_compatible') {
    normalizeAnthropicCompatibleBaseUrl(baseUrl)
  } else {
    normalizeOpenAiCompatibleBaseUrl(baseUrl)
  }
}
