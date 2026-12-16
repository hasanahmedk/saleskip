import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let callerRole = 'admin'
let signedIn = true

const configInserts: Record<string, unknown>[] = []
const configUpdates: Record<string, unknown>[] = []
const serviceRoleConfigScopes: [string, unknown][] = []
let userClientConfigWrites = 0
let configDeletes = 0

const STORED_CONFIG = {
  id: 'cfg-1',
  phone_number_id: '111222333',
  waba_id: '444555666',
  access_token: 'enc-token',
  status: 'connected',
  registered_at: null,
  verify_token: null,
}

let storedConfig: Omit<typeof STORED_CONFIG, 'registered_at'> & {
  registered_at: string | null
} | null = null

function makeSupabaseMock() {
  function builder(table: string) {
    const result = () => {
      switch (table) {
        case 'profiles':
          return {
            data: { account_id: 'acct-1', account_role: callerRole },
            error: null,
          }
        case 'accounts':
          return { data: { id: 'acct-1', name: 'Acme' }, error: null }
        case 'whatsapp_config':
          return { data: storedConfig, error: null }
        default:
          return { data: null, error: null }
      }
    }

    const b: Record<string, unknown> = {}
    const chain = () => b
    for (const m of ['select', 'eq', 'neq']) b[m] = vi.fn(chain)
    b.insert = vi.fn(() => {
      if (table === 'whatsapp_config') userClientConfigWrites += 1
      return b
    })
    b.update = vi.fn(() => {
      if (table === 'whatsapp_config') userClientConfigWrites += 1
      return b
    })
    b.delete = vi.fn(() => {
      if (table === 'whatsapp_config') configDeletes += 1
      return b
    })
    b.single = vi.fn(async () => result())
    b.maybeSingle = vi.fn(async () => result())
    b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })
    return b
  }

  return {
    auth: {
      getUser: vi.fn(async () =>
        signedIn
          ? { data: { user: { id: 'user-1' } }, error: null }
          : { data: { user: null }, error: { message: 'no session' } },
      ),
    },
    from: vi.fn((table: string) => builder(table)),
  }
}

let supabaseMock = makeSupabaseMock()

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(async () => supabaseMock),
}))

const serviceRole = vi.hoisted(() => ({ lookups: 0 }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({
    from: vi.fn((table: string) => {
      serviceRole.lookups += 1
      const b: Record<string, unknown> = {}
      for (const m of ['select', 'neq']) b[m] = vi.fn(() => b)
      b.eq = vi.fn((column: string, value: unknown) => {
        if (table === 'whatsapp_config') serviceRoleConfigScopes.push([column, value])
        return b
      })
      b.insert = vi.fn((row: Record<string, unknown>) => {
        if (table === 'whatsapp_config') configInserts.push(row)
        return b
      })
      b.update = vi.fn((patch: Record<string, unknown>) => {
        if (table === 'whatsapp_config') configUpdates.push(patch)
        return b
      })
      b.maybeSingle = vi.fn(async () => ({ data: null, error: null }))
      b.then = (resolve: (v: unknown) => unknown) => resolve({ data: null, error: null })
      return b
    }),
  })),
}))

vi.mock('@/lib/whatsapp/encryption', () => ({
  decrypt: vi.fn(() => 'plaintext-token'),
  encrypt: vi.fn(() => 'enc-token'),
}))

const meta = vi.hoisted(() => ({
  verifyPhoneNumber: vi.fn(async () => ({ id: '111222333', display_phone_number: '+1 555 0100' })),
  listWabaPhoneNumbers: vi.fn(async () => [{ id: '111222333' }]),
  registerPhoneNumber: vi.fn(async () => ({ success: true })),
  subscribeWabaToApp: vi.fn(async () => ({ success: true })),
  getSubscribedApps: vi.fn(async () => []),
}))
vi.mock('@/lib/whatsapp/meta-api', () => meta)

import { DELETE, GET, POST } from './route'
import { __resetRateLimitForTests } from '@/lib/rate-limit'
import { encrypt } from '@/lib/whatsapp/encryption'

function saveConfig(overrides: Record<string, unknown> = {}) {
  return POST(
    new Request('http://localhost/api/whatsapp/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone_number_id: '111222333',
        waba_id: '444555666',
        access_token: 'caller-supplied-token',
        pin: '123456',
        ...overrides,
      }),
    }),
  )
}

function metaCallCount() {
  return (
    meta.verifyPhoneNumber.mock.calls.length +
    meta.listWabaPhoneNumbers.mock.calls.length +
    meta.registerPhoneNumber.mock.calls.length +
    meta.subscribeWabaToApp.mock.calls.length +
    meta.getSubscribedApps.mock.calls.length
  )
}

beforeEach(() => {
  __resetRateLimitForTests()
  callerRole = 'admin'
  signedIn = true
  storedConfig = null
  configInserts.length = 0
  configUpdates.length = 0
  configDeletes = 0
  serviceRoleConfigScopes.length = 0
  userClientConfigWrites = 0
  serviceRole.lookups = 0
  supabaseMock = makeSupabaseMock()
  for (const fn of Object.values(meta)) fn.mockClear()
})

describe('POST /api/whatsapp/config', () => {
  it.each(['viewer', 'agent'])('refuses the %s role before any Meta call', async (role) => {
    callerRole = role

    const res = await saveConfig()

    expect(res.status).toBe(403)
    expect(metaCallCount()).toBe(0)
    expect(serviceRole.lookups).toBe(0)
    expect(configInserts).toHaveLength(0)
    expect(configUpdates).toHaveLength(0)
  })

  it('answers 401 without a session and calls nothing', async () => {
    signedIn = false

    const res = await saveConfig()

    expect(res.status).toBe(401)
    expect(metaCallCount()).toBe(0)
    expect(serviceRole.lookups).toBe(0)
  })

  it.each(['admin', 'owner'])('lets the %s role verify, register, subscribe and save', async (role) => {
    callerRole = role

    const res = await saveConfig()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toMatchObject({ success: true, saved: true, registered: true })
    expect(meta.verifyPhoneNumber).toHaveBeenCalledTimes(1)
    expect(meta.listWabaPhoneNumbers).toHaveBeenCalledTimes(1)
    expect(meta.registerPhoneNumber).toHaveBeenCalledTimes(1)
    expect(meta.subscribeWabaToApp).toHaveBeenCalledTimes(1)
    expect(configInserts).toHaveLength(1)
    expect(configInserts[0]).toMatchObject({ account_id: 'acct-1', user_id: 'user-1' })
  })
})

describe('POST /api/whatsapp/config write path', () => {
  it('inserts a new config through the service role, never the caller session', async () => {
    const res = await saveConfig()

    expect(res.status).toBe(200)
    expect(configInserts).toHaveLength(1)
    expect(userClientConfigWrites).toBe(0)
  })

  it('updates an existing config through the service role, scoped to the caller account', async () => {
    storedConfig = { ...STORED_CONFIG, registered_at: null }

    const res = await saveConfig()

    expect(res.status).toBe(200)
    expect(configUpdates).toHaveLength(1)
    expect(userClientConfigWrites).toBe(0)
    expect(serviceRoleConfigScopes).toContainEqual(['account_id', 'acct-1'])
  })
})

describe('POST /api/whatsapp/config registration state', () => {
  const REGISTERED_AT = '2026-01-01T00:00:00.000Z'

  it('clears registered_at when the phone number changes and no PIN is given', async () => {
    storedConfig = { ...STORED_CONFIG, registered_at: REGISTERED_AT }
    meta.verifyPhoneNumber.mockResolvedValueOnce({
      id: '999888777',
      display_phone_number: '+1 555 0199',
    })
    meta.listWabaPhoneNumbers.mockResolvedValueOnce([{ id: '999888777' }])

    const res = await saveConfig({ phone_number_id: '999888777', pin: undefined })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toMatchObject({
      success: true,
      saved: true,
      registered: false,
      registration_skipped: true,
    })
    expect(meta.registerPhoneNumber).not.toHaveBeenCalled()
    expect(configUpdates).toHaveLength(1)
    expect(configUpdates[0]).toMatchObject({
      phone_number_id: '999888777',
      registered_at: null,
    })
  })

  it('keeps registered_at when the same registered number is saved without a PIN', async () => {
    storedConfig = { ...STORED_CONFIG, registered_at: REGISTERED_AT }

    const res = await saveConfig({ pin: undefined })
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body).toMatchObject({ success: true, registered: true, registration_skipped: false })
    expect(meta.registerPhoneNumber).not.toHaveBeenCalled()
    expect(configUpdates[0]).toMatchObject({ registered_at: REGISTERED_AT })
  })
})

describe('DELETE /api/whatsapp/config', () => {
  it.each(['viewer', 'agent'])('refuses the %s role and deletes nothing', async (role) => {
    callerRole = role
    storedConfig = STORED_CONFIG

    const res = await DELETE()

    expect(res.status).toBe(403)
    expect(configDeletes).toBe(0)
  })

  it('lets an admin reset the configuration', async () => {
    storedConfig = STORED_CONFIG

    const res = await DELETE()

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(configDeletes).toBe(1)
  })
})

describe('GET /api/whatsapp/config', () => {
  it('stays readable for a viewer and never returns the token', async () => {
    callerRole = 'viewer'
    storedConfig = STORED_CONFIG

    const res = await GET()
    const body = await res.json()

    expect(res.status).toBe(200)
    expect(body.connected).toBe(true)
    expect(JSON.stringify(body)).not.toContain('plaintext-token')
    expect(JSON.stringify(body)).not.toContain('enc-token')
  })
})

describe('per-account Meta app credentials', () => {
  const SECRET = '0123456789abcdef0123456789ABCDEF'
  const APP_ID = '123456789012345'

  beforeEach(() => {
    vi.mocked(encrypt).mockImplementation((v: string) => `enc(${v})`)
  })
  afterEach(() => {
    vi.mocked(encrypt).mockImplementation(() => 'enc-token')
    vi.unstubAllEnvs()
  })

  it('stores app_id in plain text and app_secret encrypted', async () => {
    const res = await saveConfig({ app_id: ` ${APP_ID} `, app_secret: ` ${SECRET} ` })
    expect(res.status).toBe(200)
    expect(configInserts[0]).toMatchObject({ app_id: APP_ID, app_secret: `enc(${SECRET})` })
    expect(JSON.stringify(await res.json())).not.toContain(SECRET)
  })

  it.each([
    ['app_id with letters', { app_id: '12ab34' }, 'app_id'],
    ['app_id too short', { app_id: '123' }, 'app_id'],
    ['app_id as an object', { app_id: { a: 1 } }, 'app_id'],
    ['app_secret too short', { app_secret: 'abc123' }, 'app_secret'],
    ['app_secret with whitespace inside', { app_secret: `${SECRET.slice(0, 16)} ${SECRET.slice(16)}` }, 'app_secret'],
    ['app_secret non-hex', { app_secret: 'z'.repeat(32) }, 'app_secret'],
    ['app_secret with quotes', { app_secret: `"${SECRET}"` }, 'app_secret'],
    ['clear mixed with new values', { clear_app_credentials: true, app_id: APP_ID }, 'clear_app_credentials'],
  ])('rejects %s with a 400 before any Meta call', async (_n, extra, field) => {
    const res = await saveConfig(extra)
    const body = await res.json()
    expect(res.status).toBe(400)
    expect(body.field).toBe(field)
    expect(JSON.stringify(body)).not.toContain(SECRET)
    expect(metaCallCount()).toBe(0)
    expect(configInserts).toHaveLength(0)
  })

  it('keeps the stored secret and id when the fields are blank or omitted', async () => {
    storedConfig = { ...STORED_CONFIG, app_id: APP_ID, app_secret: 'enc-existing' } as typeof storedConfig
    await saveConfig({ app_id: '', app_secret: '' })
    await saveConfig()
    expect(configUpdates).toHaveLength(2)
    for (const patch of configUpdates) {
      expect(patch).toMatchObject({ app_id: APP_ID, app_secret: 'enc-existing' })
    }
  })

  it('replaces the secret when a new one is supplied, keeping the id', async () => {
    storedConfig = { ...STORED_CONFIG, app_id: APP_ID, app_secret: 'enc-existing' } as typeof storedConfig
    await saveConfig({ app_secret: SECRET })
    expect(configUpdates[0]).toMatchObject({ app_id: APP_ID, app_secret: `enc(${SECRET})` })
  })

  it('clears both only through clear_app_credentials', async () => {
    storedConfig = { ...STORED_CONFIG, app_id: APP_ID, app_secret: 'enc-existing' } as typeof storedConfig
    await saveConfig({ clear_app_credentials: true })
    expect(configUpdates[0]).toMatchObject({ app_id: null, app_secret: null })
  })

  it('GET returns app_id and has_app_secret but never the secret or ciphertext', async () => {
    storedConfig = { ...STORED_CONFIG, app_id: APP_ID, app_secret: 'enc-existing' } as typeof storedConfig
    const body = await (await GET()).json()
    expect(body).toMatchObject({ connected: true, app_id: APP_ID, has_app_secret: true })
    expect(JSON.stringify(body)).not.toContain('enc-existing')
    expect(Object.keys(body)).not.toContain('app_secret')
  })

  it('GET reports no secret when none is stored', async () => {
    storedConfig = STORED_CONFIG
    const body = await (await GET()).json()
    expect(body).toMatchObject({ app_id: null, has_app_secret: false })
  })

  it("GET checks the WABA subscription against the account's app id, falling back to META_APP_ID", async () => {
    meta.getSubscribedApps.mockResolvedValue([
      { whatsapp_business_api_data: { id: APP_ID } },
    ] as never)
    vi.stubEnv('META_APP_ID', '999999999')
    storedConfig = { ...STORED_CONFIG, app_id: APP_ID } as typeof storedConfig
    let body = await (await GET()).json()
    expect(body.waba_subscription.app_id_match).toBe(true)

    storedConfig = STORED_CONFIG
    body = await (await GET()).json()
    expect(body.waba_subscription.app_id_match).toBe(false)
    meta.getSubscribedApps.mockResolvedValue([])
  })
})
