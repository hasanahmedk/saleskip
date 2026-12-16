import type { SupabaseClient } from '@supabase/supabase-js'

import type { ApiScope } from '@/lib/api-keys/scopes'
import { hasScope } from '@/lib/api-keys/scopes'
import { AUTOMATION_TEMPLATES, getTemplate } from '@/lib/automations/templates'
import {
  loadStepsTree,
  insertSteps,
  replaceSteps,
  type BuilderStepInput,
} from '@/lib/automations/steps-tree'
import {
  validateStepsForActivation,
  validateTriggerForActivation,
} from '@/lib/automations/validate'
import { getFlowTemplate, listFlowTemplates } from '@/lib/flows/templates'
import { validateFlowForActivation } from '@/lib/flows/validate'
import { sanitizeRules } from '@/lib/ai/agents'
import { toPublicServer, MCP_SERVER_COLUMNS, type McpServerRow } from '@/lib/ai/mcp/servers'
import { GUIDE, GUIDE_ALL } from './guide'

export interface ToolContext {
  db: SupabaseClient
  accountId: string
  userId: string | null
  scopes: string[]
}

type Args = Record<string, unknown>

export interface ToolDef {
  name: string
  description: string
  scope: ApiScope | null
  inputSchema: Record<string, unknown>
  run(ctx: ToolContext, args: Args): Promise<unknown>
}

class ToolError extends Error {}
const fail = (m: string): never => {
  throw new ToolError(m)
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const needUser = (c: ToolContext) =>
  c.userId ?? fail('This API key has no owner, so it cannot create records. Create a new key.')
const needId = (a: Args) => str(a.id) || fail('id is required')

const schema = (
  properties: Record<string, unknown> = {},
  required: string[] = [],
) => ({ type: 'object', properties, required, additionalProperties: false })

const ID = { id: { type: 'string', description: 'The record id (uuid)' } }
const ANY_OBJ = { type: 'object' }

export const TOOLS: ToolDef[] = [
  {
    name: 'get_setup_guide',
    description:
      'READ THIS FIRST. Returns the exact trigger, step and node formats for automations, flows and AI agents.',
    scope: null,
    inputSchema: schema({
      topic: { type: 'string', enum: ['automations', 'flows', 'agents', 'all'] },
    }),
    async run(_c, a) {
      const t = str(a.topic) || 'all'
      return t === 'all' ? GUIDE_ALL : (GUIDE[t] ?? fail('Unknown topic'))
    },
  },

  // ---------------- tags ----------------
  {
    name: 'list_tags',
    description: 'List the workspace tags (id, name, colour). Tag ids are used by triggers and steps.',
    scope: 'tags:manage',
    inputSchema: schema(),
    async run(c) {
      const { data, error } = await c.db
        .from('tags')
        .select('id, name, color')
        .eq('account_id', c.accountId)
        .order('name')
      if (error) fail(error.message)
      return { tags: data ?? [] }
    },
  },
  {
    name: 'create_tag',
    description: 'Create a tag. Returns the existing one when the name is already taken.',
    scope: 'tags:manage',
    inputSchema: schema(
      { name: { type: 'string' }, color: { type: 'string', description: '#rrggbb' } },
      ['name'],
    ),
    async run(c, a) {
      const name = str(a.name).slice(0, 40) || fail('name is required')
      const { data: existing } = await c.db
        .from('tags')
        .select('id, name, color')
        .eq('account_id', c.accountId)
        .ilike('name', name)
        .maybeSingle()
      if (existing) return { tag: existing, created: false }
      const color = /^#[0-9a-fA-F]{6}$/.test(str(a.color)) ? str(a.color) : '#3b82f6'
      const { data, error } = await c.db
        .from('tags')
        .insert({ account_id: c.accountId, user_id: needUser(c), name, color })
        .select('id, name, color')
        .single()
      if (error) fail(error.message)
      return { tag: data, created: true }
    },
  },

  // ---------------- automations ----------------
  {
    name: 'list_automation_templates',
    description: 'Ready-made automations. Pass a slug to create_automation as `template`.',
    scope: 'automations:manage',
    inputSchema: schema(),
    async run() {
      return {
        templates: Object.values(AUTOMATION_TEMPLATES).map((t) => ({
          slug: t.slug,
          name: t.name,
          description: t.description,
          trigger_type: t.trigger_type,
          steps: t.steps.length,
        })),
      }
    },
  },
  {
    name: 'list_automations',
    description: 'List automations with their trigger and whether they are active.',
    scope: 'automations:manage',
    inputSchema: schema(),
    async run(c) {
      const { data, error } = await c.db
        .from('automations')
        .select('id, name, description, trigger_type, trigger_config, is_active, created_at')
        .eq('account_id', c.accountId)
        .order('created_at', { ascending: false })
      if (error) fail(error.message)
      return { automations: data ?? [] }
    },
  },
  {
    name: 'get_automation',
    description: 'One automation with its full step tree.',
    scope: 'automations:manage',
    inputSchema: schema(ID, ['id']),
    async run(c, a) {
      const id = needId(a)
      const { data } = await c.db
        .from('automations')
        .select('*')
        .eq('id', id)
        .eq('account_id', c.accountId)
        .maybeSingle()
      if (!data) fail('Automation not found')
      return { automation: data, steps: await loadStepsTree(id) }
    },
  },
  {
    name: 'create_automation',
    description:
      'Create an automation. Give name + trigger_type (+ trigger_config) + steps, or just `template`. ' +
      'It is saved as a draft unless is_active is true; activation validates it and reports issues.',
    scope: 'automations:manage',
    inputSchema: schema({
      name: { type: 'string' },
      description: { type: 'string' },
      trigger_type: { type: 'string' },
      trigger_config: ANY_OBJ,
      steps: { type: 'array', items: ANY_OBJ },
      template: { type: 'string' },
      is_active: { type: 'boolean' },
    }),
    async run(c, a) {
      let name = str(a.name)
      let description = str(a.description) || null
      let triggerType = str(a.trigger_type)
      let triggerConfig = obj(a.trigger_config)
      let steps = (Array.isArray(a.steps) ? a.steps : []) as BuilderStepInput[]
      const slug = str(a.template)
      if (slug && steps.length === 0) {
        const tpl = getTemplate(slug) ?? fail(`Unknown template '${slug}'`)
        name ||= tpl.name
        description ||= tpl.description
        triggerType ||= tpl.trigger_type
        if (Object.keys(triggerConfig).length === 0)
          triggerConfig = tpl.trigger_config as Record<string, unknown>
        steps = tpl.steps as unknown as BuilderStepInput[]
      }
      if (!name || !triggerType) fail('name and trigger_type are required')
      const active = a.is_active === true
      if (active) {
        const issues = [
          ...validateTriggerForActivation(triggerType, triggerConfig),
          ...validateStepsForActivation(steps as never),
        ]
        if (issues.length) return { created: false, issues }
      }
      const { data, error } = await c.db
        .from('automations')
        .insert({
          user_id: needUser(c),
          account_id: c.accountId,
          name,
          description,
          trigger_type: triggerType,
          trigger_config: triggerConfig,
          is_active: active,
        })
        .select('id, name, trigger_type, is_active')
        .single()
      if (error || !data) return fail(error?.message ?? 'Insert failed')
      if (steps.length) {
        const err = await insertSteps(data.id, steps)
        if (err) {
          await c.db.from('automations').delete().eq('id', data.id)
          fail(err)
        }
      }
      return { created: true, automation: data }
    },
  },
  {
    name: 'update_automation',
    description:
      'Change an automation. Any of name, description, trigger_type, trigger_config, is_active, and steps ' +
      '(steps REPLACES the whole tree, so send all of them).',
    scope: 'automations:manage',
    inputSchema: schema(
      {
        ...ID,
        name: { type: 'string' },
        description: { type: 'string' },
        trigger_type: { type: 'string' },
        trigger_config: ANY_OBJ,
        is_active: { type: 'boolean' },
        steps: { type: 'array', items: ANY_OBJ },
      },
      ['id'],
    ),
    async run(c, a) {
      const id = needId(a)
      const { data: ex } = await c.db
        .from('automations')
        .select('id, is_active, trigger_type, trigger_config')
        .eq('id', id)
        .eq('account_id', c.accountId)
        .maybeSingle()
      if (!ex) fail('Automation not found')
      const patch: Record<string, unknown> = {}
      for (const k of ['name', 'description', 'trigger_type', 'trigger_config', 'is_active'])
        if (k in a) patch[k] = a[k]
      const active = typeof patch.is_active === 'boolean' ? patch.is_active : ex!.is_active
      if (active) {
        const steps = Array.isArray(a.steps) ? (a.steps as never[]) : await loadStepsTree(id)
        const issues = [
          ...validateTriggerForActivation(
            String(patch.trigger_type ?? ex!.trigger_type),
            patch.trigger_config ?? ex!.trigger_config,
          ),
          ...validateStepsForActivation(steps as never),
        ]
        if (issues.length) return { updated: false, issues }
      }
      if (Object.keys(patch).length) {
        const { error } = await c.db
          .from('automations')
          .update(patch)
          .eq('id', id)
          .eq('account_id', c.accountId)
        if (error) fail(error.message)
      }
      if (Array.isArray(a.steps)) {
        const err = await replaceSteps(id, a.steps as BuilderStepInput[])
        if (err) fail(err)
      }
      return { updated: true }
    },
  },
  {
    name: 'delete_automation',
    description: 'Permanently delete an automation and its steps.',
    scope: 'automations:manage',
    inputSchema: schema(ID, ['id']),
    async run(c, a) {
      const { data } = await c.db
        .from('automations')
        .delete()
        .eq('id', needId(a))
        .eq('account_id', c.accountId)
        .select('id')
      if (!data?.length) fail('Automation not found')
      return { deleted: true }
    },
  },

  // ---------------- flows ----------------
  {
    name: 'list_flow_templates',
    description: 'Ready-made flows. Pass a slug to create_flow as `template_slug`.',
    scope: 'flows:manage',
    inputSchema: schema(),
    async run() {
      return {
        templates: listFlowTemplates().map((t) => ({
          slug: t.slug,
          name: t.name,
          description: t.description,
          trigger_type: t.trigger_type,
          nodes: t.nodes.length,
        })),
      }
    },
  },
  {
    name: 'list_flows',
    description: 'List flows with status (draft, active, archived) and trigger.',
    scope: 'flows:manage',
    inputSchema: schema(),
    async run(c) {
      const { data, error } = await c.db
        .from('flows')
        .select('id, name, description, status, trigger_type, trigger_config, entry_node_id, created_at')
        .eq('account_id', c.accountId)
        .order('created_at', { ascending: false })
      if (error) fail(error.message)
      return { flows: data ?? [] }
    },
  },
  {
    name: 'get_flow',
    description: 'One flow with all its nodes.',
    scope: 'flows:manage',
    inputSchema: schema(ID, ['id']),
    async run(c, a) {
      const id = needId(a)
      const [{ data: flow }, { data: nodes }] = await Promise.all([
        c.db.from('flows').select('*').eq('id', id).eq('account_id', c.accountId).maybeSingle(),
        c.db.from('flow_nodes').select('node_key, node_type, config').eq('flow_id', id),
      ])
      if (!flow) fail('Flow not found')
      return { flow, nodes: nodes ?? [] }
    },
  },
  {
    name: 'create_flow',
    description:
      'Create a draft flow. Use template_slug for a ready-made one, or name + trigger_type + trigger_config, ' +
      'optionally with entry_node_id and nodes (see get_setup_guide). Activate it with set_flow_status.',
    scope: 'flows:manage',
    inputSchema: schema({
      name: { type: 'string' },
      description: { type: 'string' },
      trigger_type: { type: 'string', enum: ['keyword', 'first_inbound_message', 'manual'] },
      trigger_config: ANY_OBJ,
      template_slug: { type: 'string' },
      entry_node_id: { type: 'string' },
      nodes: { type: 'array', items: ANY_OBJ },
    }),
    async run(c, a) {
      const slug = str(a.template_slug)
      let name = str(a.name)
      let description = str(a.description) || null
      let triggerType = str(a.trigger_type) || 'keyword'
      let triggerConfig = obj(a.trigger_config)
      let entry = str(a.entry_node_id) || null
      let nodes = (Array.isArray(a.nodes) ? a.nodes : []) as {
        node_key: string
        node_type: string
        config: Record<string, unknown>
      }[]
      if (slug) {
        const tpl = getFlowTemplate(slug) ?? fail(`Unknown template '${slug}'`)
        name ||= tpl.name
        description = tpl.description
        triggerType = tpl.trigger_type
        triggerConfig = tpl.trigger_config as Record<string, unknown>
        entry = tpl.entry_node_id
        nodes = tpl.nodes as never
      }
      if (!name) fail('name is required')
      const { data: flow, error } = await c.db
        .from('flows')
        .insert({
          user_id: needUser(c),
          account_id: c.accountId,
          name,
          description,
          status: 'draft',
          trigger_type: triggerType,
          trigger_config: triggerConfig,
          entry_node_id: entry,
        })
        .select('id, name, status, trigger_type')
        .single()
      if (error || !flow) return fail(error?.message ?? 'Insert failed')
      if (nodes.length) {
        const { error: nErr } = await c.db.from('flow_nodes').insert(
          nodes.map((n) => ({
            flow_id: flow.id,
            node_key: n.node_key,
            node_type: n.node_type,
            config: n.config ?? {},
          })),
        )
        if (nErr) {
          await c.db.from('flows').delete().eq('id', flow.id)
          fail(nErr.message)
        }
      }
      return { created: true, flow }
    },
  },
  {
    name: 'update_flow',
    description:
      'Change a flow: name, description, trigger_type, trigger_config, entry_node_id, and nodes ' +
      '(nodes REPLACES the whole graph). An active flow is validated and refused with issues if it would break; ' +
      'set it back to draft first to work freely.',
    scope: 'flows:manage',
    inputSchema: schema(
      {
        ...ID,
        name: { type: 'string' },
        description: { type: 'string' },
        trigger_type: { type: 'string' },
        trigger_config: ANY_OBJ,
        entry_node_id: { type: 'string' },
        nodes: { type: 'array', items: ANY_OBJ },
      },
      ['id'],
    ),
    async run(c, a) {
      const id = needId(a)
      const { data: cur } = await c.db
        .from('flows')
        .select('name, status, trigger_type, trigger_config, entry_node_id')
        .eq('id', id)
        .eq('account_id', c.accountId)
        .maybeSingle()
      if (!cur) fail('Flow not found')
      const patch: Record<string, unknown> = {}
      for (const k of ['name', 'description', 'trigger_type', 'trigger_config', 'entry_node_id'])
        if (k in a) patch[k] = a[k]
      const nodes = Array.isArray(a.nodes)
        ? (a.nodes as { node_key: string; node_type: string; config: Record<string, unknown> }[])
        : null
      if (cur!.status === 'active') {
        const existing =
          nodes ??
          ((await c.db.from('flow_nodes').select('node_key, node_type, config').eq('flow_id', id))
            .data as never[]) ??
          []
        const merged = { ...cur, ...patch } as never
        const blockers = validateFlowForActivation(merged, existing as never).filter(
          (i) => i.severity === 'error',
        )
        if (blockers.length) return { updated: false, issues: blockers }
      }
      if (nodes) {
        const { error } = await c.db.rpc('replace_flow_graph', {
          p_flow_id: id,
          p_nodes: nodes.map((n) => ({
            node_key: n.node_key,
            node_type: n.node_type,
            config: n.config ?? {},
            position_x: 0,
            position_y: 0,
          })),
          p_flow: patch,
        })
        if (error) fail(error.message)
      } else if (Object.keys(patch).length) {
        const { error } = await c.db
          .from('flows')
          .update({ ...patch, updated_at: new Date().toISOString() })
          .eq('id', id)
          .eq('account_id', c.accountId)
        if (error) fail(error.message)
      }
      return { updated: true }
    },
  },
  {
    name: 'set_flow_status',
    description:
      "Set a flow to 'active', 'draft' or 'archived'. Activating validates it and returns the issues if it is not ready. " +
      'Leaving active cancels runs in progress.',
    scope: 'flows:manage',
    inputSchema: schema(
      { ...ID, status: { type: 'string', enum: ['draft', 'active', 'archived'] } },
      ['id', 'status'],
    ),
    async run(c, a) {
      const id = needId(a)
      const status = str(a.status)
      if (!['draft', 'active', 'archived'].includes(status)) fail('Invalid status')
      const { data: flow } = await c.db
        .from('flows')
        .select('name, trigger_type, trigger_config, entry_node_id')
        .eq('id', id)
        .eq('account_id', c.accountId)
        .maybeSingle()
      if (!flow) fail('Flow not found')
      if (status === 'active') {
        const { data: nodes } = await c.db
          .from('flow_nodes')
          .select('node_key, node_type, config')
          .eq('flow_id', id)
        const issues = validateFlowForActivation(flow as never, (nodes ?? []) as never)
        if (issues.some((i) => i.severity === 'error')) return { updated: false, issues }
      }
      const { error } = await c.db
        .from('flows')
        .update({ status, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('account_id', c.accountId)
      if (error) fail(error.message)
      if (status !== 'active') {
        await c.db
          .from('flow_runs')
          .update({ status: 'cancelled', ended_at: new Date().toISOString(), end_reason: `flow_${status}` })
          .eq('flow_id', id)
          .eq('account_id', c.accountId)
          .eq('status', 'active')
      }
      return { updated: true, status }
    },
  },
  {
    name: 'delete_flow',
    description: 'Permanently delete a flow, its nodes and its run history.',
    scope: 'flows:manage',
    inputSchema: schema(ID, ['id']),
    async run(c, a) {
      const { data } = await c.db
        .from('flows')
        .delete()
        .eq('id', needId(a))
        .eq('account_id', c.accountId)
        .select('id')
      if (!data?.length) fail('Flow not found')
      return { deleted: true }
    },
  },

  // ---------------- agents ----------------
  {
    name: 'list_agents',
    description:
      'AI agents (never their keys): id, name, role, description, system_prompt, rules, priority, is_active, ' +
      'delegate_agent_ids, mcp_server_ids. Also lists MCP servers an agent can use.',
    scope: 'agents:manage',
    inputSchema: schema(),
    async run(c) {
      const [{ data: agents, error }, { data: servers }] = await Promise.all([
        c.db
          .from('ai_agents')
          .select(
            'id, name, description, role, provider, model, system_prompt, rules, priority, is_active, auto_reply_max_per_conversation, mcp_server_ids, delegate_agent_ids',
          )
          .eq('account_id', c.accountId)
          .order('priority'),
        c.db.from('ai_mcp_servers').select(MCP_SERVER_COLUMNS).eq('account_id', c.accountId),
      ])
      if (error) fail(error.message)
      return {
        agents: agents ?? [],
        mcp_servers: ((servers ?? []) as McpServerRow[]).map((s) => {
          const p = toPublicServer(s)
          return { id: p.id, name: p.name, url: p.url, is_active: p.is_active }
        }),
      }
    },
  },
  {
    name: 'update_agent',
    description:
      'Edit an existing AI agent: name, description, system_prompt, is_active, priority (lower answers first), ' +
      'max_replies (1-20), role, rules {keywords, tag_ids}, delegate_agent_ids (specialists it may ask), mcp_server_ids.',
    scope: 'agents:manage',
    inputSchema: schema(
      {
        ...ID,
        name: { type: 'string' },
        description: { type: 'string' },
        system_prompt: { type: 'string' },
        is_active: { type: 'boolean' },
        priority: { type: 'number' },
        max_replies: { type: 'number' },
        role: { type: 'string', enum: ['responder', 'specialist'] },
        rules: ANY_OBJ,
        delegate_agent_ids: { type: 'array', items: { type: 'string' } },
        mcp_server_ids: { type: 'array', items: { type: 'string' } },
      },
      ['id'],
    ),
    async run(c, a) {
      const id = needId(a)
      const patch: Record<string, unknown> = {}
      if (typeof a.name === 'string' && str(a.name)) patch.name = str(a.name).slice(0, 80)
      if (typeof a.description === 'string') patch.description = str(a.description).slice(0, 300) || null
      if (typeof a.system_prompt === 'string') patch.system_prompt = a.system_prompt.slice(0, 20000)
      if (typeof a.is_active === 'boolean') patch.is_active = a.is_active
      if (typeof a.priority === 'number') patch.priority = Math.max(1, Math.min(1000, Math.round(a.priority)))
      if (typeof a.max_replies === 'number')
        patch.auto_reply_max_per_conversation = Math.max(1, Math.min(20, Math.round(a.max_replies)))
      if (a.role === 'responder' || a.role === 'specialist') patch.role = a.role
      if (a.rules !== undefined) patch.rules = sanitizeRules(a.rules)
      const ids = (v: unknown) =>
        (Array.isArray(v) ? v : []).filter((x): x is string => typeof x === 'string').slice(0, 5)
      if (a.delegate_agent_ids !== undefined) {
        const want = ids(a.delegate_agent_ids).filter((x) => x !== id)
        const { data } = want.length
          ? await c.db
              .from('ai_agents')
              .select('id')
              .eq('account_id', c.accountId)
              .eq('role', 'specialist')
              .in('id', want)
          : { data: [] }
        patch.delegate_agent_ids = (data ?? []).map((r) => (r as { id: string }).id)
      }
      if (a.mcp_server_ids !== undefined) {
        const want = ids(a.mcp_server_ids)
        const { data } = want.length
          ? await c.db.from('ai_mcp_servers').select('id').eq('account_id', c.accountId).in('id', want)
          : { data: [] }
        patch.mcp_server_ids = (data ?? []).map((r) => (r as { id: string }).id)
      }
      if (patch.role === 'specialist') patch.delegate_agent_ids = []
      if (!Object.keys(patch).length) fail('Nothing to change')
      const { data, error } = await c.db
        .from('ai_agents')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('account_id', c.accountId)
        .select('id')
      if (error) fail(error.message)
      if (!data?.length) fail('Agent not found')
      return { updated: true }
    },
  },
]

export function visibleTools(scopes: string[]): ToolDef[] {
  return TOOLS.filter((t) => !t.scope || hasScope(scopes, t.scope))
}

export async function runTool(
  ctx: ToolContext,
  name: string,
  args: Args,
): Promise<{ ok: true; value: unknown } | { ok: false; message: string }> {
  const tool = TOOLS.find((t) => t.name === name)
  if (!tool) return { ok: false, message: `Unknown tool ${name}` }
  if (tool.scope && !hasScope(ctx.scopes, tool.scope))
    return { ok: false, message: `This API key is missing the '${tool.scope}' scope` }
  try {
    return { ok: true, value: await tool.run(ctx, args) }
  } catch (err) {
    if (err instanceof ToolError) return { ok: false, message: err.message }
    console.error('[mcp-server]', name, err)
    return { ok: false, message: 'Something went wrong running that tool' }
  }
}
