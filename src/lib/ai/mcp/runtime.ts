import type { SupabaseClient } from '@supabase/supabase-js'
import type { AiConfig } from '../types'
import type { ToolRuntime } from '../providers/shared'
import { McpConnection, type McpTool } from './client'
import { loadAssignedServers, type McpServerConfig } from './servers'

const MAX_TOTAL_TOOLS = 30
const MAX_TOOL_ROUNDS = 4
const MAX_RESULT_CHARS = 8_000

/** Providers only accept `[a-zA-Z0-9_-]{1,64}` as a tool name. */
export function wireToolName(serverIndex: number, tool: string): string {
  const clean = tool.replace(/[^a-zA-Z0-9_-]/g, '_')
  return `s${serverIndex + 1}_${clean}`.slice(0, 64)
}

export interface McpRuntime extends ToolRuntime {
  /** Servers that failed to connect (skipped, reply still goes out). */
  failed: { name: string; message: string }[]
}

/**
 * Connect to every server in parallel and expose their tools as one
 * runtime. A server that is down is skipped, not fatal: the agent still
 * answers, just without that server's tools.
 */
export async function buildMcpRuntime(
  servers: McpServerConfig[],
): Promise<McpRuntime | null> {
  if (servers.length === 0) return null
  const failed: McpRuntime['failed'] = []
  const settled = await Promise.all(
    servers.map(async (server, index) => {
      try {
        const conn = await McpConnection.connect(server)
        const tools = await conn.listTools()
        return { index, server, conn, tools }
      } catch (err) {
        failed.push({
          name: server.name,
          message: err instanceof Error ? err.message : String(err),
        })
        return null
      }
    }),
  )

  const routes = new Map<string, { conn: McpConnection; tool: McpTool }>()
  const defs: ToolRuntime['tools'] = []
  for (const s of settled) {
    if (!s) continue
    for (const tool of s.tools) {
      if (defs.length >= MAX_TOTAL_TOOLS) break
      const name = wireToolName(s.index, tool.name)
      if (routes.has(name)) continue
      routes.set(name, { conn: s.conn, tool })
      defs.push({
        name,
        description: tool.description || `${tool.name} (${s.server.name})`,
        inputSchema: tool.inputSchema,
      })
    }
  }
  if (defs.length === 0) return null

  return {
    tools: defs,
    maxRounds: MAX_TOOL_ROUNDS,
    failed,
    async call(name, input) {
      const route = routes.get(name)
      if (!route) return `Error: unknown tool ${name}`
      try {
        const out = await route.conn.callTool(route.tool.name, input)
        return out.length > MAX_RESULT_CHARS
          ? `${out.slice(0, MAX_RESULT_CHARS)}\n[truncated]`
          : out
      } catch (err) {
        return `Error: ${err instanceof Error ? err.message : String(err)}`
      }
    },
  }
}

/**
 * Resolve an agent's assigned MCP server ids into connectable servers.
 * Failures to load degrade to "no tools" so a reply still goes out.
 */
export async function withMcpServers<T extends AiConfig>(
  db: SupabaseClient,
  accountId: string,
  config: T,
): Promise<T> {
  try {
    const mcpServers = await loadAssignedServers(db, accountId, config.mcpServerIds)
    return { ...config, mcpServers }
  } catch (err) {
    console.error('[ai mcp] could not load assigned servers:', err)
    return config
  }
}
