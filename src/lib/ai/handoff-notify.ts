import type { SupabaseClient } from '@supabase/supabase-js'
import { getT } from '@/lib/i18n/translate'

const MAX_QUOTE = 120

/**
 * Tell the people who can take over that the AI agent handed a
 * conversation off. With a configured handoff target the assignment
 * itself already notifies them, so this only runs for the unassigned
 * case: every owner, admin and agent on the account gets one. Best
 * effort: it never throws.
 */
export async function notifyHandoff(
  db: SupabaseClient,
  args: {
    accountId: string
    conversationId: string
    contactId: string
    agentName: string | null
    lastCustomerMessage: string | null
  },
): Promise<void> {
  try {
    const t = getT('Handoff')
    const { data: contact } = await db
      .from('contacts')
      .select('name, phone')
      .eq('id', args.contactId)
      .maybeSingle()
    const who =
      (contact?.name as string | null)?.trim() ||
      (contact?.phone as string | null) ||
      t('someone')

    const { data: members } = await db
      .from('profiles')
      .select('user_id')
      .eq('account_id', args.accountId)
      .in('account_role', ['owner', 'admin', 'agent'])
    if (!members?.length) return

    const quote = args.lastCustomerMessage
      ? args.lastCustomerMessage.replace(/\s+/g, ' ').trim().slice(0, MAX_QUOTE)
      : ''
    const body = quote
      ? t('notifyBodyQuote', { who, agent: args.agentName ?? 'AI', message: quote })
      : t('notifyBody', { who, agent: args.agentName ?? 'AI' })

    await db.from('notifications').insert(
      members.map((m) => ({
        account_id: args.accountId,
        user_id: (m as { user_id: string }).user_id,
        type: 'ai_handoff',
        conversation_id: args.conversationId,
        contact_id: args.contactId,
        title: t('notifyTitle'),
        body,
      })),
    )
  } catch (err) {
    console.error('[ai handoff] notify failed:', err)
  }
}
