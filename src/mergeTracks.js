'use strict'

/**
 * Track-level merge on re-scrape (LSG-179, ported from Pro).
 *
 * A re-scrape takes the track list from Bandcamp. Replacing the cached list with the scraped
 * one drops track-level data that does not come from Bandcamp (ISRC, composers, credits, …)
 * and tracks Bandcamp does not show publicly (hidden bonus tracks, Spotify-only tracks).
 *
 * Rules:
 *  - Bandcamp stays the source for the tracks it shows (name, url, duration, order).
 *  - For each scraped track the cached track with the same normalised title (else the same
 *    position when both lists have the same length) gives its enrichment fields, only where the
 *    scraped track has no value.
 *  - Cached tracks with `source: 'spotify'` that Bandcamp does not show are kept at the end.
 *  - An empty scrape never wipes a cached list.
 */

// `source` is not carried over: a Spotify-only track that later appears on Bandcamp becomes a
// normal Bandcamp track
const TRACK_ENRICHMENT_FIELDS = ['isrc', 'iswc', 'track_num', 'composers', 'producers', 'lyricists', 'credits', 'lyrics']

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

function mergeTracks (scraped, cached) {
  const fresh = Array.isArray(scraped) ? scraped : []
  const old = Array.isArray(cached) ? cached : []
  if (fresh.length === 0) return old
  if (old.length === 0) return fresh
  const used = new Set()
  const merged = fresh.map((t, i) => {
    let j = old.findIndex((o, k) => !used.has(k) && norm(o.name) === norm(t.name))
    if (j < 0 && old.length === fresh.length && !used.has(i)) j = i
    if (j < 0) return t
    used.add(j)
    const out = { ...t }
    for (const f of TRACK_ENRICHMENT_FIELDS) {
      if ((out[f] === undefined || out[f] === null) && old[j][f] !== undefined && old[j][f] !== null) out[f] = old[j][f]
    }
    return out
  })
  old.forEach((o, k) => {
    if (!used.has(k) && o.source === 'spotify') merged.push(o)
  })
  return merged
}

module.exports = { mergeTracks, TRACK_ENRICHMENT_FIELDS }
