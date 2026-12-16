import type { SupabaseClient } from '@supabase/supabase-js'

// ============================================================
// Lead capture: the agent reports what the customer told it, WACRM
// writes it to the CRM.
//
// Protocol (no provider tool-calling needed, so it works on every
// provider incl. custom endpoints): after the customer-facing reply the
// model may append one block
//     [[LEAD {"name":"…","email":"…","qualified":true}]]
// which is stripped before sending and applied here.
// ============================================================

export const LEAD_TAG_NAME = 'AI lead'
const LEAD_TAG_COLOR = '#0176d3'

export interface LeadCaptureSettings {
  enabled: boolean
  create_deal: boolean
  pipeline_id: string | null
  tag: boolean
}

export const DEFAULT_LEAD_SETTINGS: LeadCaptureSettings = {
  enabled: false,
  create_deal: false,
  pipeline_id: null,
  tag: true,
}

/** Coerce stored/user JSON into well-formed settings. */
export function sanitizeLeadSettings(input: unknown): LeadCaptureSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<
    string,
    unknown
  >
  const pipeline =
    typeof raw.pipeline_id === 'string' && raw.pipeline_id.trim()
      ? raw.pipeline_id.trim()
      : null
  return {
    enabled: raw.enabled === true,
    create_deal: raw.create_deal === true && !!pipeline,
    pipeline_id: pipeline,
    tag: raw.tag !== false,
  }
}

export interface LeadData {
  name?: string
  email?: string
  company?: string
  /** One-line summary of what the customer wants. */
  summary?: string
  /** The agent judged this a real sales lead. */
  qualified: boolean
  /** Custom field name (as defined in Settings) → value. */
  custom: Record<string, string>
}

const LEAD_BLOCK = /\[\[LEAD\b([\s\S]*?)\]\]/g
const EMAIL_RE = /^[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>()]{2,}$/

function clean(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined
  // Strip control characters; collapse whitespace.
  const v = value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return v ? v.slice(0, max) : undefined
}

/** Validate the model's raw object. Returns null when nothing usable. */
export function sanitizeLead(
  raw: unknown,
  customFieldNames: string[] = [],
): LeadData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const r = raw as Record<string, unknown>

  const email = clean(r.email, 254)?.toLowerCase()
  const lead: LeadData = {
    name: clean(r.name, 120),
    email: email && EMAIL_RE.test(email) ? email : undefined,
    company: clean(r.company, 120),
    summary: clean(r.summary, 500),
    qualified: r.qualified === true,
    custom: {},
  }

  const allowed = new Map(customFieldNames.map((n) => [n.toLowerCase(), n]))
  if (r.custom && typeof r.custom === 'object' && !Array.isArray(r.custom)) {
    for (const [k, v] of Object.entries(r.custom as Record<string, unknown>)) {
      const field = allowed.get(k.trim().toLowerCase())
      const value = clean(typeof v === 'number' ? String(v) : v, 500)
      if (field && value) lead.custom[field] = value
    }
  }

  const hasData =
    lead.name ||
    lead.email ||
    lead.company ||
    lead.summary ||
    Object.keys(lead.custom).length > 0
  return hasData ? lead : null
}

/**
 * Split any `[[LEAD {...}]]` block(s) out of the model output. The text
 * is always stripped (a broken block must never reach the customer);
 * `lead` is the last block's parsed JSON, or null.
 */
export function extractLead(raw: string): { text: string; lead: unknown | null } {
  let lead: unknown | null = null
  const text = raw
    .replace(LEAD_BLOCK, (_m, body: string) => {
      try {
        lead = JSON.parse(body.trim())
      } catch {
        // malformed block — dropped, not shown
      }
      return ''
    })
    .replace(/[ \t]+\n/g, '\n')
    .trim()
  return { text, lead }
}

/** System-prompt section teaching the capture protocol. */
export function buildLeadPrompt(customFieldNames: string[]): string {
  const custom =
    customFieldNames.length > 0
      ? ` You may also fill these custom fields by exact name in a "custom" object: ${customFieldNames
          .map((n) => `"${n}"`)
          .join(', ')}.`
      : ''
  return (
    'Lead capture: while helping, politely collect the customer\'s name, email, company and what they need — one question at a time, never as a form, and never pressure them. ' +
    'Whenever the customer has just told you something NEW about themselves (or corrected it), add ONE block on its own final line after your reply, exactly in this form:\n' +
    '[[LEAD {"name":"…","email":"…","company":"…","summary":"one line on what they want","qualified":false}]]\n' +
    'Include only keys you actually learned; use only what the customer said, never guess. Set "qualified" to true only when they show clear buying intent (asking to buy, book, get a quote or a call).' +
    custom +
    ' The block is removed before sending, so never mention it. Your visible reply must still be a normal message.'
  )
}

interface ApplyArgs {
  accountId: string
  /** Audit owner for rows we create (the account's WhatsApp config owner). */
  userId: string
  contactId: string
  conversationId: string
  lead: LeadData
  settings: LeadCaptureSettings
}

/**
 * Write a captured lead into the CRM. Service-role client; every query is
 * scoped to the account. Best-effort: logs and swallows errors so it can
 * never block the customer's reply.
 */
export async function applyLead(
  db: SupabaseClient,
  args: ApplyArgs,
): Promise<void> {
  const { accountId, userId, contactId, conversationId, lead, settings } = args
  try {
    const { data: contact } = await db
      .from('contacts')
      .select('id, name, phone')
      .eq('id', contactId)
      .eq('account_id', accountId)
      .maybeSingle()
    if (!contact) return

    // 1. Built-in contact fields.
    const patch: Record<string, string> = {}
    if (lead.name) patch.name = lead.name
    if (lead.email) patch.email = lead.email
    if (lead.company) patch.company = lead.company
    if (Object.keys(patch).length > 0) {
      await db
        .from('contacts')
        .update({ ...patch, updated_at: new Date().toISOString() })
        .eq('id', contactId)
        .eq('account_id', accountId)
    }

    // 2. Custom fields, matched by name within this account.
    const customNames = Object.keys(lead.custom)
    if (customNames.length > 0) {
      const { data: fields } = await db
        .from('custom_fields')
        .select('id, field_name')
        .eq('account_id', accountId)
      const byName = new Map(
        (fields ?? []).map((f) => [
          String((f as { field_name: string }).field_name).toLowerCase(),
          (f as { id: string }).id,
        ]),
      )
      const rows = customNames
        .map((n) => ({
          contact_id: contactId,
          custom_field_id: byName.get(n.toLowerCase()),
          value: lead.custom[n],
        }))
        .filter((r) => !!r.custom_field_id)
      if (rows.length > 0) {
        await db
          .from('contact_custom_values')
          .upsert(rows, { onConflict: 'contact_id,custom_field_id' })
      }
    }

    // 3. Summary note (skip an exact repeat of the latest AI note).
    if (lead.summary) {
      const noteText = `AI lead: ${lead.summary}`
      const { data: last } = await db
        .from('contact_notes')
        .select('note_text')
        .eq('contact_id', contactId)
        .eq('account_id', accountId)
        .order('created_at', { ascending: false })
        .limit(1)
      if (last?.[0]?.note_text !== noteText) {
        await db.from('contact_notes').insert({
          contact_id: contactId,
          account_id: accountId,
          user_id: userId,
          note_text: noteText,
        })
      }
    }

    // 4. "AI lead" tag.
    if (settings.tag) await ensureLeadTag(db, accountId, userId, contactId)

    // 5. One open deal per contact, only for qualified leads.
    if (lead.qualified && settings.create_deal && settings.pipeline_id) {
      await ensureDeal(db, {
        accountId,
        userId,
        contactId,
        conversationId,
        pipelineId: settings.pipeline_id,
        title: `WhatsApp lead — ${lead.name || contact.name || contact.phone}`,
        notes: lead.summary ?? null,
      })
    }
  } catch (err) {
    console.error('[ai lead] applying captured lead failed:', err)
  }
}

async function ensureLeadTag(
  db: SupabaseClient,
  accountId: string,
  userId: string,
  contactId: string,
): Promise<void> {
  const { data: existing } = await db
    .from('tags')
    .select('id')
    .eq('account_id', accountId)
    .eq('name', LEAD_TAG_NAME)
    .limit(1)
  let tagId = (existing?.[0] as { id: string } | undefined)?.id
  if (!tagId) {
    const { data: created } = await db
      .from('tags')
      .insert({
        account_id: accountId,
        user_id: userId,
        name: LEAD_TAG_NAME,
        color: LEAD_TAG_COLOR,
      })
      .select('id')
      .single()
    tagId = (created as { id: string } | null)?.id
  }
  if (!tagId) return
  const { data: linked } = await db
    .from('contact_tags')
    .select('id')
    .eq('contact_id', contactId)
    .eq('tag_id', tagId)
    .limit(1)
  if (!linked || linked.length === 0) {
    await db.from('contact_tags').insert({ contact_id: contactId, tag_id: tagId })
  }
}

async function ensureDeal(
  db: SupabaseClient,
  a: {
    accountId: string
    userId: string
    contactId: string
    conversationId: string
    pipelineId: string
    title: string
    notes: string | null
  },
): Promise<void> {
  const { data: open } = await db
    .from('deals')
    .select('id')
    .eq('account_id', a.accountId)
    .eq('contact_id', a.contactId)
    .eq('status', 'open')
    .limit(1)
  if (open && open.length > 0) return

  // The pipeline must belong to this account (service role skips RLS).
  const { data: pipeline } = await db
    .from('pipelines')
    .select('id')
    .eq('id', a.pipelineId)
    .eq('account_id', a.accountId)
    .maybeSingle()
  if (!pipeline) return
  const { data: stages } = await db
    .from('pipeline_stages')
    .select('id')
    .eq('pipeline_id', a.pipelineId)
    .order('position', { ascending: true })
    .limit(1)
  const stageId = (stages?.[0] as { id: string } | undefined)?.id
  if (!stageId) return

  const { data: acct } = await db
    .from('accounts')
    .select('default_currency')
    .eq('id', a.accountId)
    .maybeSingle()

  await db.from('deals').insert({
    account_id: a.accountId,
    user_id: a.userId,
    pipeline_id: a.pipelineId,
    stage_id: stageId,
    contact_id: a.contactId,
    conversation_id: a.conversationId,
    title: a.title,
    notes: a.notes,
    value: 0,
    currency: acct?.default_currency ?? 'USD',
    status: 'open',
  })
}
