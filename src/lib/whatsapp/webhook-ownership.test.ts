import crypto from 'node:crypto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { encrypt } from './encryption'
import { verifyWebhookScoped, type OwnerRow } from './webhook-ownership'

const ENV_SECRET = 'env-secret-of-the-deployment'
const VICTIM_PHONE = '111111111111'
const VICTIM_WABA = '222222222222'
const ATTACKER_PHONE = '333333333333'
const ATTACKER_WABA = '444444444444'
const ATTACKER_SECRET = 'a'.repeat(32)
const OWN_SECRET = 'b'.repeat(32)

function sign(raw: string, secret: string) {
  return 'sha256=' + crypto.createHmac('sha256', secret).update(raw).digest('hex')
}

/** A db stub that evaluates `.in(column, values)` against fixed rows. */
function makeDb(rows: OwnerRow[], fail = false) {
  const queries: { column: string; values: string[] }[] = []
  return {
    queries,
    from: () => ({
      select: () => ({
        in: async (column: string, values: string[]) => {
          queries.push({ column, values })
          if (fail) return { data: null, error: { message: 'boom' } }
          return {
            data: rows.filter((r) => values.includes(String(r[column as keyof OwnerRow]))),
            error: null,
          }
        },
      }),
    }),
  }
}

const victim: OwnerRow = {
  account_id: 'victim',
  phone_number_id: VICTIM_PHONE,
  waba_id: VICTIM_WABA,
  app_secret: null, // uses env secrets
}
const attacker: OwnerRow = {
  account_id: 'attacker',
  phone_number_id: ATTACKER_PHONE,
  waba_id: ATTACKER_WABA,
  app_secret: encrypt(ATTACKER_SECRET),
}

const msgChange = (phone: string, tag: string) => ({
  field: 'messages',
  value: { metadata: { phone_number_id: phone }, messages: [{ id: tag }] },
})

function payload(entries: { id: string; changes: unknown[] }[]) {
  const body = { object: 'whatsapp_business_account', entry: entries }
  return { body, raw: JSON.stringify(body) }
}

async function verify(rows: OwnerRow[], raw: string, body: unknown, secret: string | null) {
  return verifyWebhookScoped(makeDb(rows), raw, secret ? sign(raw, secret) : null, body)
}

function tags(res: Awaited<ReturnType<typeof verify>>): string[] {
  if (!res.ok) return []
  return (res.body.entry as { changes: { value: { messages: { id: string }[] } }[] }[]).flatMap((e) =>
    e.changes.flatMap((c) => c.value.messages.map((m) => m.id)),
  )
}

beforeEach(() => {
  vi.stubEnv('META_APP_SECRET', ENV_SECRET)
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('verifyWebhookScoped', () => {
  it('rejects a cross-tenant forgery: attacker-signed payload naming the victim phone id', async () => {
    const { body, raw } = payload([
      {
        id: ATTACKER_WABA,
        changes: [msgChange(VICTIM_PHONE, 'forged-victim'), msgChange(ATTACKER_PHONE, 'own')],
      },
    ])
    const res = await verify([victim, attacker], raw, body, ATTACKER_SECRET)
    expect(res.ok).toBe(true)
    // Victim's change is NOT processed; the attacker's own may be.
    expect(tags(res)).toEqual(['own'])
    if (res.ok) expect(res.droppedChanges).toBe(1)
  })

  it('401s when the only change names the victim and is attacker-signed', async () => {
    const { body, raw } = payload([{ id: ATTACKER_WABA, changes: [msgChange(VICTIM_PHONE, 'x')] }])
    const res = await verify([victim, attacker], raw, body, ATTACKER_SECRET)
    expect(res).toMatchObject({ ok: false, status: 401 })
  })

  it('does not let the attacker pair their own phone id with the victim WABA', async () => {
    const { body, raw } = payload([{ id: VICTIM_WABA, changes: [msgChange(ATTACKER_PHONE, 'mix')] }])
    // phone owner = attacker (own secret) — victim WABA is irrelevant for
    // a messages change, and the env secret is not acceptable for it.
    const envSigned = await verify([victim, attacker], raw, body, ENV_SECRET)
    expect(envSigned.ok).toBe(false)
    const attackerSigned = await verify([victim, attacker], raw, body, ATTACKER_SECRET)
    expect(tags(attackerSigned)).toEqual(['mix'])
  })

  it('does not let an attacker-signed template event claim the victim WABA', async () => {
    const { body, raw } = payload([
      {
        id: VICTIM_WABA,
        changes: [{ field: 'message_template_status_update', value: { event: 'APPROVED' } }],
      },
    ])
    expect((await verify([victim, attacker], raw, body, ATTACKER_SECRET)).ok).toBe(false)
    expect((await verify([victim, attacker], raw, body, ENV_SECRET)).ok).toBe(true)
  })

  it('rejects the env secret for an account that has its own secret', async () => {
    const { body, raw } = payload([{ id: ATTACKER_WABA, changes: [msgChange(ATTACKER_PHONE, 'm')] }])
    expect((await verify([attacker], raw, body, ENV_SECRET)).ok).toBe(false)
    expect((await verify([attacker], raw, body, ATTACKER_SECRET)).ok).toBe(true)
  })

  it('accepts the env secret for an account without its own secret', async () => {
    const { body, raw } = payload([{ id: VICTIM_WABA, changes: [msgChange(VICTIM_PHONE, 'm')] }])
    const res = await verify([victim], raw, body, ENV_SECRET)
    expect(tags(res)).toEqual(['m'])
  })

  it('accepts any secret in a comma list of env secrets for a secretless account', async () => {
    vi.stubEnv('META_APP_SECRET', `first, ${ENV_SECRET} ,third`)
    const { body, raw } = payload([{ id: VICTIM_WABA, changes: [msgChange(VICTIM_PHONE, 'm')] }])
    expect((await verify([victim], raw, body, ENV_SECRET)).ok).toBe(true)
  })

  it('treats an unknown phone id as unowned: env secret only', async () => {
    const { body, raw } = payload([{ id: '999', changes: [msgChange('888888', 'm')] }])
    expect((await verify([victim, attacker], raw, body, ATTACKER_SECRET)).ok).toBe(false)
    expect((await verify([victim, attacker], raw, body, ENV_SECRET)).ok).toBe(true)
  })

  it('owns a WABA-level entry via entry.id (template events)', async () => {
    const { body, raw } = payload([
      {
        id: ATTACKER_WABA,
        changes: [{ field: 'message_template_status_update', value: { event: 'APPROVED' } }],
      },
    ])
    expect((await verify([attacker], raw, body, ENV_SECRET)).ok).toBe(false)
    expect((await verify([attacker], raw, body, ATTACKER_SECRET)).ok).toBe(true)
  })

  it('falls back to entry.id when a non-template change carries no phone id', async () => {
    const { body, raw } = payload([
      { id: ATTACKER_WABA, changes: [{ field: 'account_update', value: { event: 'x' } }] },
    ])
    expect((await verify([attacker], raw, body, ENV_SECRET)).ok).toBe(false)
    expect((await verify([attacker], raw, body, ATTACKER_SECRET)).ok).toBe(true)
  })

  it('processes only the verified parts of a mixed-owner delivery', async () => {
    const { body, raw } = payload([
      { id: VICTIM_WABA, changes: [msgChange(VICTIM_PHONE, 'v1')] },
      { id: ATTACKER_WABA, changes: [msgChange(ATTACKER_PHONE, 'a1'), msgChange(VICTIM_PHONE, 'v2')] },
    ])
    // Signed with the env secret: only the secretless victim's changes pass.
    expect(tags(await verify([victim, attacker], raw, body, ENV_SECRET))).toEqual(['v1', 'v2'])
    // Signed with the attacker secret: only the attacker's own change passes.
    expect(tags(await verify([victim, attacker], raw, body, ATTACKER_SECRET))).toEqual(['a1'])
  })

  it('fails closed when the stored secret cannot be decrypted (no env fallback)', async () => {
    const broken: OwnerRow = { ...attacker, app_secret: 'not-valid-ciphertext' }
    const { body, raw } = payload([{ id: ATTACKER_WABA, changes: [msgChange(ATTACKER_PHONE, 'm')] }])
    expect((await verify([broken], raw, body, ENV_SECRET)).ok).toBe(false)
  })

  it('fails closed with no env secrets and no account secret', async () => {
    vi.stubEnv('META_APP_SECRET', '')
    const { body, raw } = payload([{ id: '1', changes: [msgChange('2', 'm')] }])
    expect((await verify([], raw, body, ENV_SECRET)).ok).toBe(false)
  })

  it('picks up a rotated secret immediately (nothing cached across calls)', async () => {
    const { body, raw } = payload([{ id: ATTACKER_WABA, changes: [msgChange(ATTACKER_PHONE, 'm')] }])
    const rotated: OwnerRow = { ...attacker, app_secret: encrypt(OWN_SECRET) }
    expect((await verify([attacker], raw, body, ATTACKER_SECRET)).ok).toBe(true)
    expect((await verify([rotated], raw, body, ATTACKER_SECRET)).ok).toBe(false)
    expect((await verify([rotated], raw, body, OWN_SECRET)).ok).toBe(true)
    // Cleared: back to env secrets.
    const cleared: OwnerRow = { ...attacker, app_secret: null }
    expect((await verify([cleared], raw, body, ENV_SECRET)).ok).toBe(true)
  })

  it('401s on a missing or malformed header and a tampered body', async () => {
    const { body, raw } = payload([{ id: '1', changes: [msgChange('2', 'm')] }])
    expect(await verify([], raw, body, null)).toMatchObject({ ok: false, status: 401 })
    expect(await verifyWebhookScoped(makeDb([]), raw, 'md5=abc', body)).toMatchObject({ ok: false, status: 401 })
    expect(await verifyWebhookScoped(makeDb([]), raw + ' ', sign(raw, ENV_SECRET), body)).toMatchObject({
      ok: false,
      status: 401,
    })
  })

  it('verifies an entry-less body against env secrets only', async () => {
    const raw = '{"object":"whatsapp_business_account"}'
    const body = JSON.parse(raw)
    expect((await verify([], raw, body, ENV_SECRET)).ok).toBe(true)
    expect((await verify([], raw, body, ATTACKER_SECRET)).ok).toBe(false)
  })

  it('returns 503 (retryable) and never processes when the owner lookup fails', async () => {
    const { body, raw } = payload([{ id: '1', changes: [msgChange('2', 'm')] }])
    const res = await verifyWebhookScoped(makeDb([], true), raw, sign(raw, ENV_SECRET), body)
    expect(res).toMatchObject({ ok: false, status: 503 })
  })

  it('only interpolates digit ids into owner lookups', async () => {
    const { body, raw } = payload([
      { id: 'x),waba_id.neq.(', changes: [msgChange('1,2)', 'm'), msgChange('555', 'n')] },
    ])
    const db = makeDb([])
    await verifyWebhookScoped(db, raw, sign(raw, ENV_SECRET), body)
    const sent = db.queries.flatMap((q) => q.values)
    expect(sent).toEqual(['555'])
  })

  it('never logs a secret value', async () => {
    const warn = vi.mocked(console.warn)
    const error = vi.mocked(console.error)
    const { body, raw } = payload([{ id: ATTACKER_WABA, changes: [msgChange(VICTIM_PHONE, 'x')] }])
    await verify([victim, attacker], raw, body, ATTACKER_SECRET)
    const logged = JSON.stringify([...warn.mock.calls, ...error.mock.calls])
    expect(logged).not.toContain(ATTACKER_SECRET)
    expect(logged).not.toContain(ENV_SECRET)
  })
})
