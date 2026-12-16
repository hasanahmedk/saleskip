import type { ToolRuntime } from './providers/shared'

/** A specialist another agent may ask. `ask` runs it and returns text. */
export interface DelegateSpec {
  id: string
  name: string
  description: string
  ask(question: string): Promise<string>
}

export const DELEGATE_TOOL = 'ask_specialist'
const MAX_QUESTION_CHARS = 2000

/** One tool, `ask_specialist`, whose `agent` argument is the specialist's name. */
export function buildDelegateRuntime(specs: DelegateSpec[]): ToolRuntime | null {
  if (specs.length === 0) return null
  const byName = new Map(specs.map((s) => [s.name.toLowerCase(), s]))
  const list = specs
    .map((s) => `- ${s.name}${s.description ? `: ${s.description}` : ''}`)
    .join('\n')
  return {
    tools: [
      {
        name: DELEGATE_TOOL,
        description:
          'Ask a specialist agent for information you do not have. Put everything it needs in the question, ' +
          'because it cannot see the customer chat. It answers with facts only.\nSpecialists:\n' +
          list,
        inputSchema: {
          type: 'object',
          properties: {
            agent: { type: 'string', enum: specs.map((s) => s.name) },
            question: { type: 'string' },
          },
          required: ['agent', 'question'],
        },
      },
    ],
    maxRounds: 3,
    async call(_name, input) {
      const o = (input ?? {}) as Record<string, unknown>
      const spec = byName.get(String(o.agent ?? '').toLowerCase())
      const question =
        typeof o.question === 'string' ? o.question.trim().slice(0, MAX_QUESTION_CHARS) : ''
      if (!spec) return `Error: unknown specialist. Choose one of: ${specs.map((s) => s.name).join(', ')}`
      if (!question) return 'Error: the question is empty'
      try {
        return await spec.ask(question)
      } catch (err) {
        return `Error: ${err instanceof Error ? err.message : String(err)}`
      }
    },
  }
}

/** Merge runtimes: all tools, calls routed by tool name. */
export function composeRuntimes(
  runtimes: (ToolRuntime | null | undefined)[],
): ToolRuntime | null {
  const live = runtimes.filter((r): r is ToolRuntime => !!r && r.tools.length > 0)
  if (live.length === 0) return null
  if (live.length === 1) return live[0]
  const route = new Map<string, ToolRuntime>()
  for (const r of live) for (const t of r.tools) route.set(t.name, r)
  return {
    tools: live.flatMap((r) => r.tools),
    maxRounds: Math.max(...live.map((r) => r.maxRounds)),
    async call(name, input) {
      const r = route.get(name)
      return r ? r.call(name, input) : `Error: unknown tool ${name}`
    },
  }
}
