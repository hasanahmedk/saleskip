import { MAX_OUTPUT_TOKENS } from '../defaults'
import type { ChatMessage } from '../types'
import type { ToolRuntime } from './shared'

// Provider-agnostic tool-use loops. Each takes a `post(payload)` that
// sends one request to the adapter's endpoint and returns the parsed
// JSON, and returns the FINAL response with token usage summed across
// every round, so the adapter's normal parsing code runs unchanged.

type Json = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
type Post = (payload: Json) => Promise<Json>

const LIMIT_NOTE =
  'Tool limit reached. Answer the customer now with what you already have.'

export async function runAnthropicToolLoop(args: {
  post: Post
  model: string
  systemPrompt: string
  messages: ChatMessage[]
  tools: ToolRuntime
}): Promise<Json> {
  const { post, model, systemPrompt, tools } = args
  const messages: Json[] = args.messages.map((m) => ({ ...m }))
  const toolDefs = tools.tools.map((t) => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }))
  let input = 0
  let output = 0
  let data: Json = {}
  for (let round = 0; round <= tools.maxRounds; round++) {
    if (round === tools.maxRounds && round > 0) {
      // Last pass: tell the model plainly to answer instead of asking again.
      const last = messages[messages.length - 1]
      if (Array.isArray(last?.content)) {
        last.content = [...last.content, { type: 'text', text: LIMIT_NOTE }]
      }
    }
    data = await post({
      model,
      system: systemPrompt,
      max_tokens: MAX_OUTPUT_TOKENS,
      messages,
      tools: toolDefs,
    })
    input += Number(data.usage?.input_tokens) || 0
    output += Number(data.usage?.output_tokens) || 0
    const content: Json[] = Array.isArray(data.content) ? data.content : []
    const uses = content.filter((b) => b?.type === 'tool_use')
    if (uses.length === 0) break
    messages.push({ role: 'assistant', content })
    const over = round >= tools.maxRounds
    const results = await Promise.all(
      uses.map(async (u) => ({
        type: 'tool_result',
        tool_use_id: u.id,
        content: over ? LIMIT_NOTE : await tools.call(String(u.name), u.input),
      })),
    )
    messages.push({ role: 'user', content: results })
  }
  return { ...data, usage: { input_tokens: input, output_tokens: output } }
}

export async function runOpenAiToolLoop(args: {
  post: Post
  model: string
  messages: Json[]
  tools: ToolRuntime
}): Promise<Json> {
  const { post, model, tools } = args
  const messages = [...args.messages]
  const toolDefs = tools.tools.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }))
  let prompt = 0
  let completion = 0
  let data: Json = {}
  for (let round = 0; round <= tools.maxRounds; round++) {
    data = await post({ model, messages, tools: toolDefs })
    prompt += Number(data.usage?.prompt_tokens) || 0
    completion += Number(data.usage?.completion_tokens) || 0
    const msg: Json | undefined = data.choices?.[0]?.message
    const calls: Json[] = Array.isArray(msg?.tool_calls) ? msg!.tool_calls : []
    if (calls.length === 0) break
    messages.push({
      role: 'assistant',
      content: msg?.content ?? null,
      tool_calls: calls,
    })
    const over = round >= tools.maxRounds
    const results = await Promise.all(
      calls.map(async (c) => {
        let parsed: unknown = {}
        try {
          parsed = JSON.parse(c.function?.arguments || '{}')
        } catch {
          parsed = {}
        }
        return {
          role: 'tool',
          tool_call_id: c.id,
          content: over ? LIMIT_NOTE : await tools.call(String(c.function?.name), parsed),
        }
      }),
    )
    messages.push(...results)
  }
  return {
    ...data,
    usage: {
      prompt_tokens: prompt,
      completion_tokens: completion,
      total_tokens: prompt + completion,
    },
  }
}
