import { NextResponse } from 'next/server'
import {
  ForbiddenError,
  UnauthorizedError,
  requireRole,
  toErrorResponse,
} from '@/lib/auth/account'
import { getSessionUser, resolveProfileAccountId } from '@/lib/auth/session-user'
import { getT } from '@/lib/i18n/translate'

const t = getT('Api')

const COLUMNS = 'id, label, is_default, phone_number_id, waba_id, status, connected_at'

/**
 * GET /api/whatsapp/numbers — every WhatsApp number on the account,
 * default first. Secrets are never selected.
 */
export async function GET() {
  try {
    const session = await getSessionUser()
    if (!session.ok) return session.response
    const { supabase, user } = session
    const accountId = await resolveProfileAccountId(supabase, user.id)
    if (!accountId) return NextResponse.json({ numbers: [] })

    const { data, error } = await supabase
      .from('whatsapp_config')
      .select(COLUMNS)
      .eq('account_id', accountId)
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: true })
    if (error) {
      console.error('Error listing whatsapp numbers:', error)
      return NextResponse.json({ error: t('whatsappConfig.fetchFailed') }, { status: 500 })
    }
    return NextResponse.json({ numbers: data ?? [] })
  } catch (error) {
    console.error('Error in WhatsApp numbers GET:', error)
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}

/**
 * PATCH /api/whatsapp/numbers  { id, label?, is_default? }
 * Rename a number or make it the account default. Making a number the
 * default demotes the previous one first (one default per account).
 */
export async function PATCH(request: Request) {
  try {
    const { supabase, accountId } = await requireRole('admin')
    const body = await request.json().catch(() => ({}))
    const id = typeof body.id === 'string' ? body.id : ''
    if (!id) return NextResponse.json({ error: t('whatsappConfig.numberNotFound') }, { status: 404 })

    const { data: row } = await supabase
      .from('whatsapp_config')
      .select('id, is_default')
      .eq('account_id', accountId)
      .eq('id', id)
      .maybeSingle()
    if (!row) return NextResponse.json({ error: t('whatsappConfig.numberNotFound') }, { status: 404 })

    if (body.label !== undefined) {
      const label = typeof body.label === 'string' ? body.label.trim() : ''
      if (label.length > 60) {
        return NextResponse.json({ error: t('whatsappConfig.numberLabelTooLong') }, { status: 400 })
      }
      const { error } = await supabase
        .from('whatsapp_config')
        .update({ label: label || null })
        .eq('account_id', accountId)
        .eq('id', id)
      if (error) {
        return NextResponse.json({ error: t('whatsappConfig.numberUpdateFailed') }, { status: 500 })
      }
    }

    if (body.is_default === true && !row.is_default) {
      const demote = await supabase
        .from('whatsapp_config')
        .update({ is_default: false })
        .eq('account_id', accountId)
        .eq('is_default', true)
      if (demote.error) {
        return NextResponse.json({ error: t('whatsappConfig.numberUpdateFailed') }, { status: 500 })
      }
      const promote = await supabase
        .from('whatsapp_config')
        .update({ is_default: true })
        .eq('account_id', accountId)
        .eq('id', id)
      if (promote.error) {
        return NextResponse.json({ error: t('whatsappConfig.numberUpdateFailed') }, { status: 500 })
      }
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    if (error instanceof UnauthorizedError || error instanceof ForbiddenError) {
      return toErrorResponse(error)
    }
    console.error('Error in WhatsApp numbers PATCH:', error)
    return NextResponse.json({ error: t('common.internalServerError') }, { status: 500 })
  }
}
