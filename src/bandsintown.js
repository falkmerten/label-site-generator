'use strict'

const https = require('https')

const BASE_HOST = 'rest.bandsintown.com'
const TIMEOUT_MS = 10000

/**
 * Makes a GET request to the Bandsintown API with a 10s timeout.
 * @param {string} path - API path (e.g. /artists/Artist%27s%20Name?app_id=...)
 * @returns {Promise<{statusCode: number, body: Object|Array|null}>}
 */
function bitGet (path) {
  return new Promise((resolve) => {
    const options = {
      hostname: BASE_HOST,
      path,
      method: 'GET',
      headers: { Accept: 'application/json' }
    }

    const req = https.get(options, (res) => {
      let raw = ''
      res.on('data', chunk => { raw += chunk })
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode, body: JSON.parse(raw) })
        } catch {
          resolve({ statusCode: res.statusCode, body: null })
        }
      })
    })

    req.on('error', (err) => {
      console.warn(`[bandsintown] Network error: ${err.message}`)
      resolve({ statusCode: 0, body: null })
    })

    req.on('timeout', () => {
      console.warn('[bandsintown] Request timed out')
      req.destroy()
      resolve({ statusCode: 0, body: null })
    })

    req.setTimeout(TIMEOUT_MS)
  })
}

/**
 * Returns the artist identifier for API paths.
 * Prefers id_{artist_id} when available (avoids encoding issues with apostrophes etc.),
 * falls back to URL-encoded artist name.
 * @param {string} artistName
 * @param {string} [artistId]
 * @returns {string}
 */
function artistPath (artistName, artistId) {
  if (artistId) return `id_${artistId}`
  return encodeURIComponent(artistName)
}

/**
 * Fetches artist info from Bandsintown.
 * @param {string} artistName - Artist name (will be URL-encoded)
 * @param {string} appId - Bandsintown app_id
 * @param {string} [artistId] - Bandsintown numeric artist ID (preferred for lookup)
 * @returns {Promise<{trackerCount: number, upcomingEventCount: number, links: Array, imageUrl: string|null}|null>}
 */
async function fetchArtistInfo (artistName, appId, artistId) {
  const ident = artistPath(artistName, artistId)
  const { statusCode, body } = await bitGet(`/artists/${ident}?app_id=${encodeURIComponent(appId)}`)

  if (statusCode !== 200 || !body || typeof body !== 'object') {
    if (statusCode > 0) {
      console.warn(`[bandsintown] Artist info failed for "${artistName}" (HTTP ${statusCode})`)
    }
    return null
  }

  // Parse links array (may be empty string if not configured)
  const links = Array.isArray(body.links) ? body.links : []

  // Image URL (skip default placeholder)
  const imageUrl = body.image_url && !body.image_url.endsWith('artistLarge.jpg')
    ? body.image_url
    : null

  return {
    trackerCount: typeof body.tracker_count === 'number' ? body.tracker_count : 0,
    upcomingEventCount: typeof body.upcoming_event_count === 'number' ? body.upcoming_event_count : 0,
    links,
    imageUrl
  }
}

/**
 * Fetches events from Bandsintown: upcoming by default, `date = 'past'` for the archive
 * (LSG-185), or a date range "YYYY-MM-DD,YYYY-MM-DD".
 * @param {string} artistName - Artist name (will be URL-encoded)
 * @param {string} appId - Bandsintown app_id
 * @param {string} [artistId] - Bandsintown numeric artist ID (preferred for lookup)
 * @param {string} [date] - 'upcoming' (default), 'past', 'all' or a date range
 * @returns {Promise<Array>}
 */
async function fetchArtistEvents (artistName, appId, artistId, date) {
  const ident = artistPath(artistName, artistId)
  const dateParam = date && date !== 'upcoming' ? `&date=${encodeURIComponent(date)}` : ''
  const { statusCode, body } = await bitGet(`/artists/${ident}/events?app_id=${encodeURIComponent(appId)}${dateParam}`)

  if (statusCode !== 200 || !Array.isArray(body)) {
    if (statusCode > 0) {
      console.warn(`[bandsintown] Events fetch failed for "${artistName}" (HTTP ${statusCode})`)
    }
    return []
  }

  return body.map(transformEvent)
}

/**
 * Transforms a raw Bandsintown API event into the generator's internal event format.
 * @param {object} raw - Raw API response event object
 * @returns {object} Internal event format
 */
function transformEvent (raw) {
  const datetime = raw.datetime || raw.starts_at || ''
  const date = datetime.slice(0, 10) // YYYY-MM-DD

  const venue = raw.venue || {}
  const offers = Array.isArray(raw.offers)
    ? raw.offers.map(o => ({
        type: o.type || 'Tickets',
        url: o.url || null,
        status: o.status || 'unknown'
      }))
    : []

  // festivals: the v3 API marks them with festival_start_date (festival_datetime is not sent)
  const festival = Boolean(raw.festival_start_date || raw.festival_datetime)
  return {
    eventId: raw.id != null ? String(raw.id) : null,
    date: date || null,
    name: festival ? (raw.title || raw.description || null) : null,
    type: festival ? 'festival' : null,
    venueName: venue.name || null,
    cityName: venue.city || null,
    countryCode: venue.country || null,
    countryName: venue.region || venue.country || null,
    eventUrl: raw.url || null,
    lineup: Array.isArray(raw.lineup) ? raw.lineup : [],
    offers,
    source: 'bandsintown'
  }
}

/**
 * Maps BIT link types to our internal field paths.
 * Only backfills if the target field is empty/missing.
 */
const BIT_LINK_MAP = {
  spotify: { target: 'streamingLinks', key: 'spotify' },
  itunes: { target: 'streamingLinks', key: 'appleMusic' },
  amazon: { target: 'streamingLinks', key: 'amazonMusic' },
  shazam: { target: 'streamingLinks', key: 'shazam' },
  youtube: { target: 'socialLinks', key: 'youtube' },
  facebook: { target: 'socialLinks', key: 'facebook' },
  instagram: { target: 'socialLinks', key: 'instagram' },
  website: { target: 'socialLinks', key: 'website' }
}

/**
 * Backfills missing artist links from Bandsintown data.
 * Never overwrites existing values — only fills gaps.
 * @param {object} artist - Artist object (mutated in place)
 * @param {Array<{type: string, url: string}>} bitLinks - Links from BIT API
 */
function backfillLinksFromBIT (artist, bitLinks) {
  if (!Array.isArray(bitLinks) || bitLinks.length === 0) return

  // Ensure target objects exist
  if (!artist.streamingLinks) artist.streamingLinks = {}
  if (!artist.socialLinks) artist.socialLinks = {}

  let filled = 0
  for (const link of bitLinks) {
    if (!link.type || !link.url) continue
    const mapping = BIT_LINK_MAP[link.type]
    if (!mapping) continue

    const obj = artist[mapping.target]
    if (!obj[mapping.key]) {
      // Strip utm params for cleaner URLs
      let url = link.url
      try {
        const u = new URL(url)
        u.searchParams.delete('utm_source')
        url = u.toString()
      } catch { /* keep original */ }
      obj[mapping.key] = url
      filled++
    }
  }

  if (filled > 0) {
    // Silent backfill — only log in verbose/debug mode
  }
}

/**
 * Fetches Bandsintown data for all configured artists and attaches it to mergedData.
 * Reads config from config.json (links.bandsintown) first, falls back to content/{slug}/bandsintown.json.
 *
 * @param {object} mergedData - The merged site data (mutated in place)
 * @param {object} content - ContentStore from content.js
 */
async function fetchAllArtists (mergedData, content) {
  const { mergeBandsintownEvents } = require('./merger')
  const { loadConfig } = require('./configLoader')

  // Load config.json for bandsintown links
  let v5Config = null
  try {
    v5Config = await loadConfig('./content')
  } catch { /* no config */ }

  const artists = mergedData.artists || []
  for (const artist of artists) {
    const slug = artist.slug

    // Priority 1: config.json links.bandsintown
    let appId = null
    let artistName = artist.name
    let artistId = null
    let emailSignup = null

    const configArtist = v5Config && v5Config.artists && v5Config.artists[slug]
    const configBit = configArtist && configArtist.links && configArtist.links.bandsintown

    if (configBit && configBit.appId && configBit.artistId) {
      appId = configBit.appId
      artistId = configBit.artistId
      emailSignup = configBit.email_signup || null
    } else {
      // Priority 2: content/{slug}/bandsintown.json (legacy fallback)
      const artistContent = content.artists && content.artists[slug]
      if (artistContent && artistContent.bandsintown) {
        const legacy = artistContent.bandsintown
        appId = legacy.app_id
        artistName = legacy.artist_name || artist.name
        artistId = legacy.artist_id || null
        emailSignup = legacy.email_signup || null
      }
    }

    if (!appId) continue

    console.log(`[bandsintown] Fetching data for "${artistName}"...`)

    // Always set base bandsintown metadata from config so Follow CTA works
    artist.bandsintown = {
      appId,
      artistName,
      artist_id: artistId,
      email_signup: emailSignup
    }

    // Fetch artist info (non-fatal)
    try {
      const info = await fetchArtistInfo(artistName, appId, artistId)
      if (info) {
        artist.bandsintown.trackerCount = info.trackerCount
        artist.bandsintown.upcomingEventCount = info.upcomingEventCount

        // Backfill links from BIT (only fill gaps, never overwrite existing)
        if (info.links.length > 0) {
          backfillLinksFromBIT(artist, info.links)
        }

        // Backfill artist image if no photo exists
        if (info.imageUrl && !artist.photo && !artist.coverImage) {
          artist._bitImageUrl = info.imageUrl
        }
      }
    } catch (err) {
      console.warn(`[bandsintown] Artist info error for "${artistName}": ${err.message}`)
    }

    // Fetch events (non-fatal)
    // BIT is authoritative for upcoming events — replaces cached (Soundcharts) events
    try {
      const events = await fetchArtistEvents(artistName, appId, artistId)
      if (events.length > 0) {
        artist.events = events
        console.log(`[bandsintown] ${events.length} event(s) for "${artistName}"`)
      }
    } catch (err) {
      console.warn(`[bandsintown] Events error for "${artistName}": ${err.message}`)
    }
  }
}

module.exports = { fetchArtistInfo, fetchArtistEvents, transformEvent, fetchAllArtists, artistPath }
