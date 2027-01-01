'use strict'

/**
 * Smartlink enrichment — parses Feature.fm/LabelCaster and Makewaves smartlink pages
 * to extract streaming links and fill them into album.streamingLinks.
 *
 * Reads: content/smartlinks.json ({ "artist-slug": { "release-slug": "https://ffm.to/..." } })
 * Writes: album.streamingLinks in the provided cache data (in-memory, caller writes to disk)
 *
 * Ported from Pro (LSG-183). Only the label's own smartlink pages are fetched, one at a
 * time with a pause, with a plain client name as User-Agent. Set APPLE_MUSIC_STOREFRONT
 * (e.g. "us") to give every Apple Music link one storefront; unset keeps the link's own.
 */

const fs = require('fs')
const path = require('path')
const https = require('https')
const http = require('http')
const { toSlug, bcIdOf } = require('./slugs')
const { getReleaseOverrides } = require('./releaseOverrides')

const USER_AGENT = 'label-site-generator (smartlinks)'
const MAX_BODY = 5 * 1024 * 1024

// Service name mapping from ffm.to srvc field to our streamingLinks keys
const SERVICE_MAP = {
  spotify: 'spotify',
  apple: 'appleMusic',
  amazon: 'amazonMusic',
  pandora: 'pandora',
  youtube: 'youtube',
  tidal: 'tidal',
  soundcloud: 'soundcloud',
  deezer: 'deezer',
  boomplay: 'boomplay'
}

function delay (ms) { return new Promise(resolve => setTimeout(resolve, ms)) }

/**
 * Store URL without tracking (affiliate tags, campaign ids, Linkfire/Feature.fm parameters),
 * optionally one Apple storefront, Pandora's web address from its deep link, and an album
 * playlist (OLAK5uy_) on YouTube as the YouTube Music release. Returns [key, url] or null
 * when the URL is unusable (not http/https).
 */
function normalizeLink (key, raw, opts = {}) {
  const storefront = (opts.appleStorefront !== undefined ? opts.appleStorefront : process.env.APPLE_MUSIC_STOREFRONT) || ''
  let u
  try { u = new URL(String(raw).replace(/&amp;/g, '&')) } catch { return null }
  if (u.host === 'pandora.app.link') {
    const d = u.searchParams.get('$desktop_url')
    if (!d) return null
    try { u = new URL(d) } catch { return null }
    key = 'pandora'
  }
  if (u.host === 'geo.music.apple.com') u.host = 'music.apple.com'
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null
  if (u.host === 'music.apple.com' && /^[a-z]{2}$/i.test(storefront)) u.pathname = u.pathname.replace(/^\/[a-z]{2}\//, `/${storefront.toLowerCase()}/`)
  const list = u.searchParams.get('list')
  const isYoutube = /(^|\.)youtube\.com$/.test(u.host)
  if (isYoutube && list && /^OLAK5uy_/.test(list)) { u.host = 'music.youtube.com'; key = 'youtubeMusic' }
  const keep = isYoutube ? ['list', 'v'] : []
  const q = new URLSearchParams()
  for (const k of keep) { const v = u.searchParams.get(k); if (v) q.set(k, v) }
  u.search = q.toString()
  u.hash = ''
  if (/(^|\.)tidal\.com$/.test(u.host)) u.protocol = 'https:'
  return [key, u.toString().replace(/\/$/, '')]
}

function normalizeLinks (links) {
  const out = {}
  for (const [key, url] of Object.entries(links)) {
    const n = normalizeLink(key, url)
    if (n && !out[n[0]]) out[n[0]] = n[1]
  }
  return out
}

/**
 * Fetch a URL and return the response body as string.
 * Follows up to MAX_REDIRECTS redirects (relative locations resolved). Returns null on error
 * or a redirect loop. Only http(s), bodies up to 5 MB.
 */
const MAX_REDIRECTS = 10
function fetchUrl (url, redirects = 0) {
  return new Promise((resolve) => {
    if (!/^https?:\/\//i.test(url)) return resolve(null)
    const get = url.startsWith('https') ? https.get : http.get
    const req = get(url, { headers: { 'User-Agent': USER_AGENT }, timeout: 20000 }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume()
        if (redirects >= MAX_REDIRECTS) {
          console.warn(`[smartlinks] too many redirects, giving up: ${url}`)
          return resolve(null)
        }
        let next
        try { next = new URL(res.headers.location, url).href } catch { return resolve(null) }
        return resolve(fetchUrl(next, redirects + 1))
      }
      if (res.statusCode !== 200) {
        res.resume()
        return resolve(null)
      }
      let body = ''
      res.setEncoding('utf8')
      res.on('data', chunk => {
        body += chunk
        if (body.length > MAX_BODY) { req.destroy(); resolve(null) }
      })
      res.on('end', () => resolve(body))
    })
    req.on('timeout', () => req.destroy())
    req.on('error', () => resolve(null))
  })
}

/**
 * Extract streaming links from a Feature.fm/LabelCaster smartlink page.
 * Parses the Base64-encoded JSON payloads in the redirect URLs.
 */
function parseSmartlinkPage (html) {
  // Try Feature.fm/LabelCaster format first (Base64-encoded redirects)
  let links = parseFfmPage(html)
  if (Object.keys(links).length > 0) return normalizeLinks(links)

  // Try Linkfire/Makewaves format (direct href URLs in HTML)
  links = parseLinkfirePage(html)
  return normalizeLinks(links)
}

/**
 * Parse Feature.fm / LabelCaster pages (api.ffm.to redirect URLs with Base64 cd param).
 */
function parseFfmPage (html) {
  const links = {}
  const cdPattern = /api\.ffm\.to\/sl\/e\/c\/[^?]+\?cd=([A-Za-z0-9+/=_-]+)/g
  let match
  while ((match = cdPattern.exec(html)) !== null) {
    try {
      let b64 = match[1]
      b64 = b64.replace(/-/g, '+').replace(/_/g, '/')
      while (b64.length % 4 !== 0) b64 += '='
      const json = Buffer.from(b64, 'base64').toString('utf8')
      const data = JSON.parse(json)
      if (data.destUrl && data.srvc && SERVICE_MAP[data.srvc]) {
        links[SERVICE_MAP[data.srvc]] = data.destUrl
      }
    } catch { /* skip unparseable entries */ }
  }
  return links
}

/**
 * Parse Linkfire / Makewaves pages (direct href attributes with platform URLs).
 * Extracts clean base URLs stripping tracking params.
 */
function parseLinkfirePage (html) {
  const links = {}

  // Patterns: href="https://open.spotify.com/album/..." etc.
  const matchers = [
    { key: 'spotify', re: /href="(https:\/\/open\.spotify\.com\/album\/[A-Za-z0-9]+)/g },
    { key: 'appleMusic', re: /href="(https:\/\/music\.apple\.com\/[a-z]{2}\/album\/[^"?&]+)/g },
    { key: 'deezer', re: /href="(https:\/\/www\.deezer\.com\/album\/[0-9]+)/g },
    { key: 'tidal', re: /href="(https?:\/\/(?:www\.|listen\.)?tidal\.com\/(?:browse\/)?album\/[0-9]+)/g },
    { key: 'amazonMusic', re: /href="(https:\/\/music\.amazon\.[a-z.]+\/albums\/[A-Za-z0-9]+)/g },
    { key: 'youtube', re: /href="(https:\/\/music\.youtube\.com\/playlist\?list=[A-Za-z0-9_-]+)/g },
    { key: 'soundcloud', re: /href="(https:\/\/soundcloud\.com\/[^"?&]+\/[^"?&]+)/g }
  ]

  for (const { key, re } of matchers) {
    const match = re.exec(html)
    if (match) {
      // Decode HTML entities (&amp; → &)
      links[key] = match[1].replace(/&amp;/g, '&')
    }
  }

  return links
}

/**
 * Enrich streaming links from smartlinks.json for all (or filtered) artists.
 *
 * @param {object} data - The full cache data object (artists array)
 * @param {object} config - The content/config.json parsed object
 * @param {string} contentDir - Path to content/ directory
 * @param {object} options
 * @param {string|null} options.artistFilter - Artist slug to filter (null = all)
 * @param {boolean} options.dryRun - If true, don't modify data
 * @returns {Promise<{enriched: number, skipped: number, errors: number}>}
 */
async function enrichFromSmartlinks (data, config, contentDir, options = {}) {
  const { artistFilter, dryRun } = options
  const smartlinksPath = path.join(contentDir, 'smartlinks.json')

  if (!fs.existsSync(smartlinksPath)) {
    return { enriched: 0, skipped: 0, errors: 0 }
  }

  let smartlinks
  try { smartlinks = JSON.parse(fs.readFileSync(smartlinksPath, 'utf8')) } catch (err) {
    console.warn(`  [smartlinks] Could not read smartlinks.json: ${err.message}`)
    return { enriched: 0, skipped: 0, errors: 1 }
  }
  const overrides = getReleaseOverrides(config)

  // Compare smartlinks.json mtime vs last smartlink run timestamp in cache
  const smartlinksMtime = fs.statSync(smartlinksPath).mtimeMs
  const lastRun = data.smartlinksLastRun ? new Date(data.smartlinksLastRun).getTime() : 0
  const smartlinksIsNewer = smartlinksMtime > lastRun

  let enriched = 0
  let skipped = 0
  let errors = 0

  for (const [artistSlug, releases] of Object.entries(smartlinks)) {
    if (artistFilter) {
      const filters = Array.isArray(artistFilter) ? artistFilter : [artistFilter]
      if (!filters.includes(artistSlug)) continue
    }

    const artistConfig = (config.artists && config.artists[artistSlug]) || {}

    // Match artist by slug first (artists of a split band account share one Bandcamp URL),
    // then by Bandcamp URL (trailing-slash tolerant).
    const normUrl = u => (u || '').replace(/\/+$/, '').toLowerCase()
    const cfgUrl = normUrl(artistConfig.bandcampUrl)
    let artist = data.artists.find(a => toSlug(a.name) === artistSlug)
    if (!artist && cfgUrl) {
      const byUrl = data.artists.filter(a => normUrl(a.url) === cfgUrl)
      if (byUrl.length === 1) artist = byUrl[0]
    }
    if (!artist) { skipped++; continue }

    for (const [releaseSlug, smartlinkUrl] of Object.entries(releases || {})) {
      if (typeof smartlinkUrl !== 'string' || !/^https?:\/\//i.test(smartlinkUrl)) continue

      // the key is the public slug: the cached one, one set by a release override, or an old one
      const album = artist.albums.find(a => a.slug === releaseSlug) ||
        artist.albums.find(a => { const o = overrides[bcIdOf(a)]; return o && o.slug === releaseSlug }) ||
        artist.albums.find(a => (a.previousSlugs || []).includes(releaseSlug))
      if (!album) { skipped++; continue }

      // Skip if album already has all streaming links that smartlink pages typically provide
      // AND smartlinks.json hasn't changed since last run
      const existing = album.streamingLinks || {}
      const hasAll = existing.spotify && existing.appleMusic && existing.deezer && existing.tidal && existing.amazonMusic && existing.youtube
      if (hasAll && !smartlinksIsNewer) { skipped++; continue }

      console.log(`  [smartlinks] ${artistSlug}/${releaseSlug}: ${smartlinkUrl}`)

      const html = await fetchUrl(smartlinkUrl)
      if (!html) {
        console.log('    ⚠ Could not fetch smartlink')
        errors++
        await delay(1000)
        continue
      }

      const links = parseSmartlinkPage(html)
      if (Object.keys(links).length === 0) {
        console.log('    ⚠ No streaming links found on page')
        errors++
        await delay(1000)
        continue
      }

      // Merge: fill missing links, or overwrite if smartlinks.json is newer and link differs
      if (!dryRun) {
        album.streamingLinks = album.streamingLinks || {}
        let filled = 0
        for (const [key, url] of Object.entries(links)) {
          if (!album.streamingLinks[key]) {
            album.streamingLinks[key] = url
            filled++
          } else if (smartlinksIsNewer && album.streamingLinks[key] !== url) {
            console.log(`    ↻ Updated ${key} (changed)`)
            album.streamingLinks[key] = url
            filled++
          }
        }
        if (filled > 0) {
          console.log(`    ✓ Filled/updated ${filled} streaming link(s)`)
          enriched++
        } else {
          skipped++
        }
      } else {
        console.log(`    [dry-run] Would fill ${Object.keys(links).length} link(s)`)
        enriched++
      }

      await delay(1500)
    }
  }

  // Update last run timestamp in cache data (caller writes cache to disk)
  if (!dryRun) {
    data.smartlinksLastRun = new Date().toISOString()
  }

  if (enriched > 0) {
    console.log(`  [smartlinks] Done: ${enriched} release(s) enriched`)
  }

  return { enriched, skipped, errors }
}

module.exports = { enrichFromSmartlinks, parseSmartlinkPage, fetchUrl, normalizeLink }
