'use strict'

/**
 * Refresh merge: Bandcamp only ADDS to the cache (LSG-179, ported from Pro).
 *
 * The normal run (`--scrape`) no longer lets Bandcamp overwrite what the cache already holds:
 *  - new releases (and new artists) are added as scraped,
 *  - empty fields of existing releases are filled,
 *  - tracks are only appended when Bandcamp merely added tracks,
 *  - every other change Bandcamp made goes to the deviation list (content/deviations.json),
 *    from which single entries are taken over on purpose (`--accept`, src/deviations.js).
 *
 * What counts as "Bandcamp changed something": the new scrape is compared with the LAST
 * Bandcamp snapshot kept in the release's `raw` (raw.current.title/about/credits/art_id,
 * raw.packages, raw.trackinfo) and with `tags`/`url`, NOT with the cache field itself. The
 * cache field may be corrected on purpose (Spotify title, edited cache, edited tracks);
 * comparing against it would flood the list. So `raw` stays the accepted Bandcamp state and
 * only moves forward when a deviation is accepted (or when it had no value yet).
 *
 * The full re-scrape (`--scrape --full`, preserveEnrichment in refreshArtist.js) keeps the old behaviour.
 *
 * Pure functions, no disk or network access.
 */

const { ALBUM_ENRICHMENT_FIELDS, ARTIST_ENRICHMENT_FIELDS } = require('./refreshArtist')
const { findExistingAlbum } = require('./refreshArtist')
const { mergeTracks } = require('./mergeTracks')
const { toSlug, bcIdOf } = require('./slugs')
const { sameKey } = require('./normKey')

/** Finds the cached artist for a freshly scraped one: Bandcamp URL, then name. */
const matchArtist = (oldArtists, scraped) =>
  (scraped.url && oldArtists.find(a => a.url === scraped.url)) ||
  oldArtists.find(a => sameKey(a.name, scraped.name)) ||
  null

/** Identity match of a scraped release: Bandcamp id, URL, UPC, slug/title (findExistingAlbum). */
const matchAlbum = (oldAlbums, scraped) => findExistingAlbum(oldAlbums, scraped)
const bcIdOrNull = (album) => bcIdOf(album) || null

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const isEmpty = (v) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0)
const textOf = (s) => String(s || '').replace(/\r\n?/g, '\n').trim()

// --- Watched Bandcamp parts: how to read, compare and take over each one ---------------

const cur = (album) => (album && album.raw && album.raw.current) || {}
const fmtDuration = (sec) => {
  const s = Math.round(Number(sec) || 0)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
const trackSummary = (trackinfo) => (trackinfo || []).map(t => `${t.title} (${fmtDuration(t.duration)})`)
const packageSummary = (packages) => (packages || []).map(p => `${p.type_name || 'package'}: ${p.title || ''}`.trim())
const tagSummary = (tags) => [...new Set((tags || []).map(t => (t && t.name) || t).filter(Boolean))].sort()

/**
 * Each watched field:
 *   seen(album)      - the Bandcamp value as last accepted (snapshot in the cache entry)
 *   fresh(scraped)   - the value in the new scrape
 *   same(a, b)       - equality for deviation purposes
 *   show(v)          - compact value for the deviation list
 *   apply(album, scraped) - take the Bandcamp value over (used by --accept and to fill empties)
 */
const WATCHED = {
  title: {
    seen: (a) => cur(a).title || null,
    fresh: (s) => cur(s).title || s.title || null,
    same: (a, b) => textOf(a) === textOf(b),
    show: (v) => v,
    apply: (album, s) => {
      album.title = s.title
      setCurrent(album, 'title', cur(s).title || s.title)
    }
  },
  description: {
    seen: (a) => cur(a).about || null,
    fresh: (s) => cur(s).about || null,
    same: (a, b) => textOf(a) === textOf(b),
    show: (v) => v,
    apply: (album, s) => {
      setCurrent(album, 'about', cur(s).about || null)
      // a top-level description came from an earlier take-over of raw.current.about
      if (album.description !== undefined) album.description = cur(s).about || null
    }
  },
  credits: {
    seen: (a) => cur(a).credits || null,
    fresh: (s) => cur(s).credits || null,
    same: (a, b) => textOf(a) === textOf(b),
    show: (v) => v,
    apply: (album, s) => {
      setCurrent(album, 'credits', cur(s).credits || null)
      if (album.credits !== undefined) album.credits = cur(s).credits || null
    }
  },
  artwork: {
    seen: (a) => (a.raw && (a.raw.art_id || cur(a).art_id)) || null,
    fresh: (s) => (s.raw && (s.raw.art_id || cur(s).art_id)) || null,
    same: (a, b) => String(a) === String(b),
    show: (v) => String(v),
    apply: (album, s) => {
      album.imageUrl = s.imageUrl
      if (s.raw) {
        album.raw = album.raw || {}
        album.raw.art_id = s.raw.art_id
        setCurrent(album, 'art_id', cur(s).art_id)
      }
    }
  },
  tracks: {
    seen: (a) => (a.raw && a.raw.trackinfo) || null,
    fresh: (s) => (s.raw && s.raw.trackinfo) || null,
    same: (a, b) => JSON.stringify(trackSummary(a)) === JSON.stringify(trackSummary(b)),
    show: (v) => trackSummary(v),
    apply: (album, s) => {
      album.tracks = mergeTracks(s.tracks, album.tracks)
      album.raw = album.raw || {}
      album.raw.trackinfo = s.raw && s.raw.trackinfo
    }
  },
  packages: {
    seen: (a) => (a.raw && a.raw.packages) || null,
    fresh: (s) => (s.raw && s.raw.packages) || null,
    same: (a, b) => JSON.stringify(packageSummary(a)) === JSON.stringify(packageSummary(b)),
    show: (v) => packageSummary(v),
    apply: (album, s) => {
      album.raw = album.raw || {}
      album.raw.packages = s.raw && s.raw.packages
      // the merger re-derives physicalFormats from fresh packages
      delete album.physicalFormats
    }
  },
  tags: {
    seen: (a) => a.tags || null,
    fresh: (s) => s.tags || null,
    same: (a, b) => JSON.stringify(tagSummary(a)) === JSON.stringify(tagSummary(b)),
    show: (v) => tagSummary(v),
    apply: (album, s) => { album.tags = s.tags }
  },
  url: {
    seen: (a) => a.url || null,
    fresh: (s) => s.url || null,
    same: (a, b) => a === b,
    show: (v) => v,
    apply: (album, s) => { album.url = s.url }
  }
}

function setCurrent (album, key, value) {
  album.raw = album.raw || {}
  album.raw.current = album.raw.current || {}
  album.raw.current[key] = value
}

/** Fills keys the cached Bandcamp snapshot lacks (new Bandcamp fields, e.g. raw.current.upc). */
function fillRaw (cachedRaw, freshRaw) {
  if (!freshRaw) return cachedRaw
  if (!cachedRaw) return freshRaw
  const out = { ...cachedRaw }
  for (const [k, v] of Object.entries(freshRaw)) {
    if (k === 'current') continue
    if (isEmpty(out[k]) && !isEmpty(v)) out[k] = v
  }
  if (freshRaw.current) {
    out.current = { ...(cachedRaw.current || {}) }
    for (const [k, v] of Object.entries(freshRaw.current)) {
      if (isEmpty(out.current[k]) && !isEmpty(v)) out.current[k] = v
    }
  }
  return out
}

/** True when the Bandcamp track list only grew: every previous track is still there, in order. */
function onlyTracksAdded (seenInfo, freshInfo) {
  const before = trackSummary(seenInfo)
  const after = trackSummary(freshInfo)
  if (after.length <= before.length) return false
  let j = 0
  for (const t of after) if (j < before.length && t === before[j]) j++
  return j === before.length
}

/**
 * Refreshes one cached release with a fresh scrape.
 * @returns {{ album: object, deviations: Array<{field, cached, bandcamp}>, notes: string[] }}
 */
/** A private Bandcamp link (pre-release), e.g. https://bandcamp.com/private/AB12CD34/track/x */
const isPrivateLink = (url) => /bandcamp\.com\/private\//i.test(String(url || ''))

function refreshAlbum (existing, scraped) {
  // No Bandcamp snapshot yet (upcoming release going live, Spotify-only release that now has a
  // Bandcamp page, entry from before raw was kept): this is its first real scrape. Bandcamp
  // gives the scraped fields; enrichment, slug and date stay, like the full re-scrape.
  const firstScrape = existing.upcoming || !existing.raw || !existing.raw.current
  if (firstScrape) {
    const album = { ...scraped }
    for (const field of ALBUM_ENRICHMENT_FIELDS) {
      if (!isEmpty(existing[field])) album[field] = existing[field]
    }
    if (album.raw && album.raw.packages && album.raw.packages.length > 0) delete album.physicalFormats
    album.tracks = mergeTracks(scraped.tracks, existing.tracks)
    if (existing.releaseDate) album.releaseDate = existing.releaseDate
    if (existing.slug) album.slug = existing.slug
    // keep fields Bandcamp does not provide (artwork pointer, overrides applied later, …);
    // not the upcoming state
    const upcomingOnly = new Set(['upcoming', 'missingSince', 'privateUrl', 'tier'])
    for (const [k, v] of Object.entries(existing)) {
      if (album[k] === undefined && !upcomingOnly.has(k)) album[k] = v
    }
    return { album, deviations: [], notes: [existing.upcoming ? 'upcoming → live' : 'first Bandcamp scrape'] }
  }

  const album = { ...existing }
  delete album.missingSince // found again
  const deviations = []
  const notes = []

  for (const [field, w] of Object.entries(WATCHED)) {
    const seen = w.seen(existing)
    const fresh = w.fresh(scraped)
    if (isEmpty(fresh)) continue // Bandcamp shows nothing here: never wipe
    if (isEmpty(seen)) {
      // nothing accepted yet: fill
      w.apply(album, scraped)
      notes.push(`filled ${field}`)
      continue
    }
    if (w.same(seen, fresh)) continue
    if (field === 'tracks' && onlyTracksAdded(seen, fresh)) {
      w.apply(album, scraped)
      notes.push(`tracks added (${trackSummary(fresh).length - trackSummary(seen).length})`)
      continue
    }
    deviations.push({ field, cached: w.show(seen), bandcamp: w.show(fresh) })
  }

  // Track fields Bandcamp provides and the cache lacks (url, duration) are filled per track.
  // A private pre-release link (bandcamp.com/private/…) is replaced by the public track URL once
  // Bandcamp shows one: it is the upcoming state, not an edit.
  if (Array.isArray(album.tracks) && Array.isArray(scraped.tracks)) {
    album.tracks = album.tracks.map((t) => {
      const s = scraped.tracks.find(x => norm(x.name) === norm(t.name))
      if (!s) return t
      const out = { ...t }
      for (const f of ['url', 'duration']) if (isEmpty(out[f]) && !isEmpty(s[f])) out[f] = s[f]
      if (isPrivateLink(out.url) && !isEmpty(s.url) && !isPrivateLink(s.url)) out.url = s.url
      return out
    })
  }

  // Identity and plain fields Bandcamp provides: fill only.
  for (const f of ['upc', 'artist', 'imageUrl']) {
    const v = f === 'upc' ? (scraped.upc || cur(scraped).upc) : scraped[f]
    if (isEmpty(album[f]) && !isEmpty(v)) album[f] = v
  }
  album.raw = fillRaw(album.raw, scraped.raw)
  if (isEmpty(album.tracks) && !isEmpty(scraped.tracks)) album.tracks = scraped.tracks

  return { album, deviations, notes }
}

const ARTIST_WATCHED = ['location', 'description', 'coverImage']

/** Order-independent key of a band-link list (URLs, trailing slash and scheme ignored). */
const linkSetOf = (links) => (Array.isArray(links) ? links : [])
  .map(l => String((l && l.url) || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase())
  .filter(Boolean)
  .sort()
  .join('|')

/**
 * Refreshes one cached artist with a fresh scrape of that artist.
 * @param {object} cachedArtist
 * @param {object} scrapedArtist - { name, location, description, coverImage, bandLinks, albums }
 * @param {{ today?: string, listedUrls?: Set<string> }} opts - listedUrls: URLs on /music (album
 *        listed but its page fetch failed → retained without missingSince)
 * @returns {{ artist: object, deviations: Array, added: object[], notes: string[] }}
 */
function refreshArtistData (cachedArtist, scrapedArtist, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const artistSlug = cachedArtist.slug || toSlug(cachedArtist.name)
  const deviations = []
  const notes = []
  const added = []
  const out = { ...cachedArtist }

  // artist-level Bandcamp fields: fill, else report
  for (const f of ARTIST_WATCHED) {
    const fresh = scrapedArtist[f]
    if (isEmpty(fresh)) continue
    if (isEmpty(out[f])) { out[f] = fresh; continue }
    if (textOf(out[f]) !== textOf(fresh)) deviations.push({ artist: artistSlug, release: null, bcId: null, field: `artist.${f}`, cached: out[f], bandcamp: fresh, payload: { [f]: fresh } })
  }
  // Band links (the link list on the Bandcamp band page, e.g. the band's website): fill when
  // empty, else a changed URL set is a deviation.
  if (isEmpty(out.bandLinks) && !isEmpty(scrapedArtist.bandLinks)) {
    out.bandLinks = scrapedArtist.bandLinks
  } else if (!isEmpty(scrapedArtist.bandLinks) && linkSetOf(out.bandLinks) !== linkSetOf(scrapedArtist.bandLinks)) {
    deviations.push({ artist: artistSlug, release: null, bcId: null, field: 'artist.bandLinks', cached: out.bandLinks.map(l => l.url), bandcamp: scrapedArtist.bandLinks.map(l => l.url), payload: { bandLinks: scrapedArtist.bandLinks } })
  }
  for (const field of ARTIST_ENRICHMENT_FIELDS) {
    if (!isEmpty(cachedArtist[field])) out[field] = cachedArtist[field]
  }

  const oldAlbums = cachedArtist.albums || []
  const albums = []
  const matched = new Set()

  for (const scraped of (scrapedArtist.albums || [])) {
    const candidates = oldAlbums.filter(a => !matched.has(a))
    const existing = matchAlbum(candidates, scraped)
    if (!existing) {
      albums.push({ ...scraped })
      added.push(scraped)
      continue
    }
    matched.add(existing)
    const r = refreshAlbum(existing, scraped)
    albums.push(r.album)
    for (const n of r.notes) notes.push(`${r.album.slug || r.album.title}: ${n}`)
    for (const d of r.deviations) {
      deviations.push({
        artist: artistSlug,
        release: r.album.slug || null,
        title: r.album.title,
        bcId: bcIdOrNull(r.album),
        ...d,
        // what --accept needs to take the Bandcamp value over
        payload: pickPayload(d.field, scraped)
      })
    }
  }

  // releases the scrape did not return: never dropped (a transient outage must not lose data)
  const listed = opts.listedUrls
  for (const cached of oldAlbums) {
    if (matched.has(cached)) continue
    const retained = { ...cached }
    if (cached.url && listed && listed.has(cached.url)) {
      // listed on /music, the page fetch failed: transient
      delete retained.missingSince
    } else if (cached.url && !retained.missingSince) {
      retained.missingSince = today
    }
    albums.push(retained)
  }

  out.albums = albums
  return { artist: out, deviations, added, notes }
}

/** The parts of a scrape that WATCHED[field].apply reads. */
function pickPayload (field, scraped) {
  const p = { raw: { current: {} } }
  const c = cur(scraped)
  switch (field) {
    case 'title': p.title = scraped.title; p.raw.current.title = c.title; break
    case 'description': p.raw.current.about = c.about; break
    case 'credits': p.raw.current.credits = c.credits; break
    case 'artwork': p.imageUrl = scraped.imageUrl; p.raw.art_id = scraped.raw && scraped.raw.art_id; p.raw.current.art_id = c.art_id; break
    case 'tracks': p.tracks = scraped.tracks; p.raw.trackinfo = scraped.raw && scraped.raw.trackinfo; break
    case 'packages': p.raw.packages = scraped.raw && scraped.raw.packages; break
    case 'tags': p.tags = scraped.tags; break
    case 'url': p.url = scraped.url; break
  }
  return p
}

/**
 * Whole-label refresh: the scrape of all artists against the old cache.
 * Artists the scrape did not return are kept; new artists are added.
 * @returns {{ cache: object, deviations: Array, added: Array<{artist, title}>, notes: string[], artists: string[] }}
 */
function refreshCache (oldCache, freshScrape, opts = {}) {
  if (!oldCache || !Array.isArray(oldCache.artists)) {
    return { cache: freshScrape, deviations: [], added: [], notes: ['no previous cache: first scrape'], artists: [] }
  }
  const cache = { ...oldCache, artists: [] }
  const deviations = []
  const added = []
  const notes = []
  const refreshed = []
  const used = new Set()

  for (const scrapedArtist of (freshScrape.artists || [])) {
    const old = matchArtist(oldCache.artists.filter(a => !used.has(a)), scrapedArtist)
    if (!old) {
      cache.artists.push(scrapedArtist)
      added.push({ artist: scrapedArtist.name, title: '(new artist)' })
      continue
    }
    used.add(old)
    const r = refreshArtistData(old, scrapedArtist, opts)
    cache.artists.push(r.artist)
    refreshed.push(r.artist.slug || toSlug(r.artist.name))
    deviations.push(...r.deviations)
    for (const a of r.added) added.push({ artist: r.artist.name, title: a.title })
    notes.push(...r.notes.map(n => `${r.artist.name} / ${n}`))
  }
  for (const old of oldCache.artists) if (!used.has(old)) cache.artists.push(old)
  return { cache, deviations, added, notes, artists: refreshed }
}

module.exports = { refreshAlbum, refreshArtistData, refreshCache, WATCHED, onlyTracksAdded }
