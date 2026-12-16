/**
 * Shapes returned by the two AI endpoints this page reads. Kept here so
 * the page, the posture panel and the usage panel agree on one contract
 * instead of each re-declaring a partial copy.
 */

/** `GET /api/ai/config` — never includes the key itself, only `has_key`. */
export interface AiConfigResponse {
  configured: boolean;
  has_key?: boolean;
  has_embeddings_key?: boolean;
  provider?: 'openai' | 'anthropic' | 'openai_compatible';
  model?: string;
  base_url?: string | null;
  system_prompt?: string | null;
  /** Master switch. Off means no drafts and no auto-reply. */
  is_active?: boolean;
  /** Auto-reply specifically. Off while `is_active` is on means drafts only. */
  auto_reply_enabled?: boolean;
  auto_reply_max_per_conversation?: number;
  handoff_agent_id?: string | null;
}

/** `GET /api/ai/usage` */
export interface UsageResponse {
  window_days: number;
  truncated: boolean;
  totals: {
    calls: number;
    prompt_tokens: number;
    completion_tokens: number;
    total_tokens: number;
  };
  by_mode: {
    auto_reply: { calls: number; tokens: number };
    draft: { calls: number; tokens: number };
  };
  by_model: {
    model: string;
    provider: string;
    calls: number;
    tokens: number;
  }[];
  daily: { date: string; tokens: number; calls: number }[];
}

/**
 * What the agent is actually doing right now, derived from the config.
 *
 * `none`   — no config row at all
 * `off`    — configured but the master switch is off: nothing runs
 * `drafts` — drafting for the team, never answers a customer by itself
 * `live`   — answering customers on its own, up to the per-thread cap
 */
export type AgentPosture = 'none' | 'off' | 'drafts' | 'live';

export function derivePosture(config: AiConfigResponse | null): AgentPosture {
  if (!config?.configured) return 'none';
  if (!config.is_active) return 'off';
  if (!config.auto_reply_enabled) return 'drafts';
  return 'live';
}

/** Display name for a provider id. `openai_compatible` is a self-hosted base URL. */
export function providerLabel(
  provider: AiConfigResponse['provider'],
): string | null {
  switch (provider) {
    case 'openai':
      return 'OpenAI';
    case 'anthropic':
      return 'Anthropic';
    case 'openai_compatible':
      return 'Custom endpoint';
    default:
      return null;
  }
}
