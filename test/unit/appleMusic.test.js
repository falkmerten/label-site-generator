'use strict'

const crypto = require('crypto')
const { isConfigured, developerToken, lookupByUpc, resetToken } = require('../../src/appleMusic')

describe('Apple Music API (LSG-176)', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const env = {
    APPLE_MUSIC_TEAM_ID: 'TEAM123456',
    APPLE_MUSIC_KEY_ID: 'KEY1234567',
    APPLE_MUSIC_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    APPLE_MUSIC_STOREFRONT: 'GB'
  }
  beforeEach(() => resetToken())

  test('isConfigured needs team id, key id and key', () => {
    expect(isConfigured({})).toBe(false)
    expect(isConfigured(env)).toBe(true)
  })

  test('developer token is an ES256 JWT with iss, iat, exp', () => {
    const token = developerToken(env, 1000)
    const [h, p, s] = token.split('.')
    const dec = (x) => JSON.parse(Buffer.from(x, 'base64url').toString('utf8'))
    expect(dec(h)).toEqual({ alg: 'ES256', kid: 'KEY1234567' })
    expect(dec(p)).toEqual({ iss: 'TEAM123456', iat: 1000, exp: 1000 + 12 * 3600 })
    const ok = crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url'))
    expect(ok).toBe(true)
  })

  test('lookupByUpc returns album and artist URL only', async () => {
    const calls = []
    const fetch = async (url, init) => {
      calls.push({ url, auth: init.headers.Authorization })
      return {
        ok: true,
        status: 200,
        json: async () => ({ data: [{ id: '1', attributes: { url: 'https://music.apple.com/gb/album/title/1', name: 'Title', artwork: { url: 'x' } }, relationships: { artists: { data: [{ attributes: { url: 'https://music.apple.com/gb/artist/name/2' } }] } } }] })
      }
    }
    const r = await lookupByUpc('0 123456789012', { env, fetch })
    expect(r).toEqual({ albumUrl: 'https://music.apple.com/gb/album/title/1', artistUrl: 'https://music.apple.com/gb/artist/name/2' })
    expect(calls[0].url).toBe('https://api.music.apple.com/v1/catalog/gb/albums?filter[upc]=0123456789012&include=artists')
    expect(calls[0].auth).toMatch(/^Bearer .+\..+\..+$/)
  })

  test('not found, not configured or rejected gives null', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await lookupByUpc('123', { env: {}, fetch: async () => { throw new Error('no call') } })).toBeNull()
    expect(await lookupByUpc('123', { env, fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: [] }) }) })).toBeNull()
    expect(await lookupByUpc('123', { env, fetch: async () => ({ ok: false, status: 401 }) })).toBeNull()
    warn.mockRestore()
  })
})
