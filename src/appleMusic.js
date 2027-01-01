'use strict'

/**
 * Apple Music API (catalog) as the exact Apple Music link source (LSG-176).
 *
 * Opt-in: needs a MusicKit key from an Apple Developer Program membership.
 *   APPLE_MUSIC_TEAM_ID           10-character Team ID
 *   APPLE_MUSIC_KEY_ID            10-character key id of the MusicKit key
 *   APPLE_MUSIC_PRIVATE_KEY_FILE  path to the .p8 file (or APPLE_MUSIC_PRIVATE_KEY with its content)
 *   APPLE_MUSIC_STOREFRONT        storefront for lookups and links (default "us")
 * Without these, the enrich run uses the keyless iTunes Search API as before.
 *
 * Only the album and artist URLs are stored (streamingLinks.appleMusic). Artwork and text from
 * the API are not kept: Apple's terms tie MusicKit content to playback.
 *
 * Docs: developer.apple.com/documentation/applemusicapi (generating developer tokens,
 * get multiple catalog albums by UPC).
 */

const crypto = require('crypto')
const fs = require('fs')

const API = 'https://api.music.apple.com/v1'
const TOKEN_LIFETIME = 12 * 60 * 60 // seconds; Apple allows up to 6 months

let cached = null

/** @returns {boolean} true when team id, key id and private key are set */
function isConfigured (env = process.env) {
  return Boolean(env.APPLE_MUSIC_TEAM_ID && env.APPLE_MUSIC_KEY_ID && (env.APPLE_MUSIC_PRIVATE_KEY || env.APPLE_MUSIC_PRIVATE_KEY_FILE))
}

const b64url = (buf) => Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

/**
 * Signed developer token (JWT, ES256). Cached until shortly before it expires.
 * @param {object} [env]
 * @param {number} [now] - seconds since epoch (tests)
 * @returns {string}
 */
function developerToken (env = process.env, now = Math.floor(Date.now() / 1000)) {
  if (cached && cached.exp - 300 > now && cached.kid === env.APPLE_MUSIC_KEY_ID) return cached.token
  const key = env.APPLE_MUSIC_PRIVATE_KEY || fs.readFileSync(env.APPLE_MUSIC_PRIVATE_KEY_FILE, 'utf8')
  const header = { alg: 'ES256', kid: env.APPLE_MUSIC_KEY_ID }
  const payload = { iss: env.APPLE_MUSIC_TEAM_ID, iat: now, exp: now + TOKEN_LIFETIME }
  const data = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`
  const sig = crypto.sign('sha256', Buffer.from(data), { key, dsaEncoding: 'ieee-p1363' })
  const token = `${data}.${b64url(sig)}`
  cached = { token, exp: payload.exp, kid: env.APPLE_MUSIC_KEY_ID }
  return token
}

function storefront (env = process.env) {
  const s = String(env.APPLE_MUSIC_STOREFRONT || 'us').toLowerCase()
  return /^[a-z]{2}$/.test(s) ? s : 'us'
}

/**
 * Album by UPC. Returns { albumUrl, artistUrl } or null (not found, not configured, error).
 * @param {string} upc
 * @param {{ env?: object, fetch?: Function }} [opts]
 */
async function lookupByUpc (upc, opts = {}) {
  const env = opts.env || process.env
  const doFetch = opts.fetch || globalThis.fetch
  const code = String(upc || '').replace(/\D/g, '')
  if (!code || !isConfigured(env)) return null
  const url = `${API}/catalog/${storefront(env)}/albums?filter[upc]=${encodeURIComponent(code)}&include=artists`
  let res
  try {
    res = await doFetch(url, { headers: { Authorization: `Bearer ${developerToken(env)}` } })
  } catch (err) {
    console.warn(`    ⚠ Apple Music API: ${err.message}`)
    return null
  }
  if (res.status === 401) {
    console.warn('    ⚠ Apple Music API: token rejected (check APPLE_MUSIC_TEAM_ID / _KEY_ID / private key)')
    return null
  }
  if (res.status === 429) {
    console.warn('    ⚠ Apple Music API: rate limited')
    return null
  }
  if (!res.ok) return null
  const body = await res.json().catch(() => null)
  const album = body && Array.isArray(body.data) ? body.data.find(a => a && a.attributes && a.attributes.url) : null
  if (!album) return null
  const artists = (album.relationships && album.relationships.artists && album.relationships.artists.data) || []
  const artist = artists.find(a => a && a.attributes && a.attributes.url)
  return {
    albumUrl: album.attributes.url,
    artistUrl: artist ? artist.attributes.url : null
  }
}

/** Drops the cached token (tests). */
function resetToken () { cached = null }

module.exports = { isConfigured, developerToken, lookupByUpc, resetToken }
