import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  appCredentialsView,
  parseAppCredentialsInput,
  resolveAppCredentialsForSave,
  resolveAppId,
} from './app-credentials'

vi.mock('./encryption', () => ({ encrypt: (v: string) => `enc(${v})` }))

const SECRET = 'abcdef0123456789abcdef0123456789'

describe('parseAppCredentialsInput', () => {
  it('treats omitted / blank / null as "keep"', () => {
    for (const body of [{}, { app_id: '', app_secret: '  ' }, { app_id: null, app_secret: null }]) {
      expect(parseAppCredentialsInput(body)).toEqual({
        ok: true,
        value: { appId: undefined, appSecret: undefined, clear: false },
      })
    }
  })
  it('accepts and trims valid values (numeric app id too)', () => {
    expect(parseAppCredentialsInput({ app_id: 123456789012345, app_secret: ` ${SECRET}\n` })).toEqual({
      ok: true,
      value: { appId: '123456789012345', appSecret: SECRET, clear: false },
    })
  })
  it.each(['12 34 56', 'abc123456', '1234', '1'.repeat(33), '١٢٣٤٥٦٧٨'])('rejects app_id %j', (id) => {
    expect(parseAppCredentialsInput({ app_id: id })).toMatchObject({ ok: false, field: 'app_id' })
  })
  it.each([SECRET.slice(1), SECRET + 'a', SECRET.replace('a', ' '), 'g'.repeat(32), `'${SECRET}'`, 12345])(
    'rejects app_secret %j',
    (sec) => {
      expect(parseAppCredentialsInput({ app_secret: sec })).toMatchObject({ ok: false, field: 'app_secret' })
    },
  )
})

describe('resolveAppCredentialsForSave', () => {
  const existing = { app_id: '111111', app_secret: 'enc-old' }
  it('keeps both when nothing supplied', () => {
    expect(resolveAppCredentialsForSave({ appId: undefined, appSecret: undefined, clear: false }, existing)).toEqual(existing)
  })
  it('overrides individually', () => {
    expect(resolveAppCredentialsForSave({ appId: '222222', appSecret: undefined, clear: false }, existing)).toEqual({
      app_id: '222222',
      app_secret: 'enc-old',
    })
    expect(resolveAppCredentialsForSave({ appId: undefined, appSecret: SECRET, clear: false }, existing)).toEqual({
      app_id: '111111',
      app_secret: `enc(${SECRET})`,
    })
  })
  it('clears both on request, and defaults to null with no existing row', () => {
    expect(resolveAppCredentialsForSave({ appId: undefined, appSecret: undefined, clear: true }, existing)).toEqual({
      app_id: null,
      app_secret: null,
    })
    expect(resolveAppCredentialsForSave({ appId: undefined, appSecret: undefined, clear: false }, null)).toEqual({
      app_id: null,
      app_secret: null,
    })
  })
})

describe('appCredentialsView / resolveAppId', () => {
  afterEach(() => vi.unstubAllEnvs())
  it('exposes only presence of the secret', () => {
    const v = appCredentialsView({ app_id: '1', app_secret: 'ciphertext' })
    expect(v).toEqual({ app_id: '1', has_app_secret: true })
    expect(JSON.stringify(v)).not.toContain('ciphertext')
    expect(appCredentialsView({})).toEqual({ app_id: null, has_app_secret: false })
  })
  it('prefers the account app id, falls back to env', () => {
    vi.stubEnv('META_APP_ID', ' env-app ')
    expect(resolveAppId(' 42 ')).toBe('42')
    expect(resolveAppId(null)).toBe('env-app')
    vi.stubEnv('META_APP_ID', '')
    expect(resolveAppId('')).toBeUndefined()
  })
})
