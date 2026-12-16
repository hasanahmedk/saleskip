import { AiError, type ProviderResult } from '../types'
import { MAX_OUTPUT_TOKENS } from '../defaults'
import {
  normalizeUsage,
  providerHttpError,
  toNetworkError,
  type ProviderArgs,
} from './shared'
import { normalizeForAnthropic } from './anthropic'
import {
  allowedPrivateHosts,
  blockedUrlError,
  validateCompatibleBaseUrl,
} from './openai-compatible'
import { isDeliverableUrl } from '@/lib/webhooks/ssrf'
import { isBlockedDestinationError, pinnedFetch } from '@/lib/webhooks/pinned-fetch'
import { runAnthropicToolLoop } from './tool-loop'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')
const ANTHROPIC_VERSION = '2023-06-01'

/**
 * `https://gw.example.com`, `https://gw.example.com/v1` and the full
 * `.../v1/messages` all resolve to the Messages endpoint.
 */
export function normalizeAnthropicCompatibleBaseUrl(baseUrl: string): string {
  const value = validateCompatibleBaseUrl(baseUrl)
  if (value.endsWith('/messages')) return value
  if (value.endsWith('/v1')) return `${value}/messages`
  return `${value}/v1/messages`
}

interface AnthropicResponse {
  content?: { type?: string; text?: string }[]
  usage?: { input_tokens?: number; output_tokens?: number }
}

/**
 * Anthropic Messages format against a custom base URL (LiteLLM,
 * OpenRouter's Anthropic route, Bedrock/Vertex proxies, self-hosted
 * gateways). Sends the key as both `x-api-key` and a Bearer token so
 * either style of gateway accepts it. Same SSRF guard as the
 * OpenAI-compatible adapter.
 */
export async function generateAnthropicCompatible(
  args: ProviderArgs,
): Promise<ProviderResult> {
  const { apiKey, model, systemPrompt, messages, timeoutMs, baseUrl, tools } = args
  const endpoint = normalizeAnthropicCompatibleBaseUrl(baseUrl ?? '')

  let deliverable = false
  try {
    deliverable = await isDeliverableUrl(endpoint, {
      allowPrivateHosts: allowedPrivateHosts(),
    })
  } catch {
    deliverable = false
  }
  if (!deliverable) throw blockedUrlError()

  const post = async (payload: Record<string, unknown>) => {
    let res: Response
    try {
      res = await pinnedFetch(
        endpoint,
        {
          method: 'POST',
          redirect: 'manual',
          headers: {
            'x-api-key': apiKey,
            Authorization: `Bearer ${apiKey}`,
            'anthropic-version': ANTHROPIC_VERSION,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        },
        { allowPrivateHosts: allowedPrivateHosts() },
      )
    } catch (err) {
      if (isBlockedDestinationError(err)) throw blockedUrlError()
      throw toNetworkError(err)
    }
    if (!res.ok) throw await providerHttpError('Anthropic-compatible provider', res)
    return (await res.json().catch(() => null)) as Record<string, unknown> | null
  }

  const normalized = normalizeForAnthropic(messages)
  const data = (
    tools && tools.tools.length > 0
      ? await runAnthropicToolLoop({
          post: async (p) => (await post(p)) ?? {},
          model,
          systemPrompt,
          messages: normalized,
          tools,
        })
      : await post({
          model,
          system: systemPrompt,
          max_tokens: MAX_OUTPUT_TOKENS,
          messages: normalized,
        })
  ) as AnthropicResponse | null

  const text = data?.content
    ?.filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim()
  if (!text) {
    throw new AiError(
      t('ai.emptyResponse', { provider: 'Anthropic-compatible provider' }),
      { code: 'empty_response' },
    )
  }
  return {
    text,
    usage: normalizeUsage({
      prompt: data?.usage?.input_tokens,
      completion: data?.usage?.output_tokens,
    }),
  }
}
