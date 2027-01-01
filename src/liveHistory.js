'use strict'

/**
 * Live history (concert archive) from Bandsintown past events (ported from Pro, LSG-185).
 *
 * Past events do not change, so they are fetched on demand (generate.js --sync-live-history)
 * and stored in the cache as artist.pastEvents, like the other enrichment fields. The artist
 * page shows them through groupByYear(), together with the artist's own shows from
 * content/{artist}/live-history.json.
 *
 * Event shape (shared with other show sources): { eventId, date, venueName, cityName,
 * countryCode, countryName, type: 'festival'|null, name, note, approx, source }.
 */

const { fetchArtistEvents } = require('./bandsintown')
const { toSlug: slugOf } = require('./slugs')

const toSlug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')

/** Same show twice (Bandsintown ids differ between imports): same date + venue + city. */
const showKey = (e) => e.eventId || `${e.date}|${toSlug(e.venueName)}|${toSlug(e.cityName)}`

/**
 * New archive for one artist. Bandsintown is the source: the fresh list replaces the stored one,
 * so shows deleted there (e.g. a same-name band's dates on the profile) disappear here on the
 * next sync. Only when the fetch returned nothing (API error or outage) the stored list is kept. Duplicates (same date + venue + city) dropped,
 * newest first, only dates before `today`.
 */
function mergePastEvents (stored, fresh, today) {
  const source = (fresh && fresh.length) ? fresh : (stored || [])
  const seen = new Set()
  const out = []
  for (const e of source) {
    if (!e || !e.date || e.date >= today) continue
    const loose = `${e.date}|${toSlug(e.venueName)}|${toSlug(e.cityName)}`
    if (seen.has(showKey(e)) || seen.has(loose)) continue
    seen.add(showKey(e))
    seen.add(loose)
    out.push(e)
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/**
 * Fetches past events for the artists with a Bandsintown config and stores them in the cache.
 * @param {object} cache - cache.json data (artists[])
 * @param {object} config - content/config.json (artists[slug].links.bandsintown {appId, artistId})
 * @param {{ only?: string[], today?: string, fetch?: Function, contentDir?: string }} [opts] -
 *   with `contentDir`, artists without a config entry fall back to content/{slug}/bandsintown.json
 *   ({ app_id, artist_name, artist_id }), like the build
 * @returns {Promise<Array<{ artist: string, fetched: number, total: number }>>}
 */
async function syncPastEvents (cache, config, opts = {}) {
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const fetchEvents = opts.fetch || fetchArtistEvents
  const only = opts.only && opts.only.length ? new Set(opts.only.map(toSlug)) : null
  const results = []
  for (const artist of cache.artists || []) {
    const slug = artist.slug || slugOf(artist.name)
    if (only && !only.has(slug) && !only.has(toSlug(artist.name))) continue
    const cfgBit = config.artists && config.artists[slug] && config.artists[slug].links && config.artists[slug].links.bandsintown
    let appId = null
    let artistId
    let name = artist.name
    if (cfgBit && cfgBit.appId && cfgBit.artistId) {
      appId = cfgBit.appId
      artistId = String(cfgBit.artistId)
    } else if (opts.contentDir) {
      const legacy = readLegacyConfig(opts.contentDir, slug)
      if (legacy && legacy.app_id) {
        appId = legacy.app_id
        artistId = legacy.artist_id ? String(legacy.artist_id) : undefined
        name = legacy.artist_name || artist.name
      }
    }
    if (!appId) continue
    const fresh = await fetchEvents(name, appId, artistId, 'past')
    artist.pastEvents = mergePastEvents(artist.pastEvents, fresh, today)
    results.push({ artist: artist.name, fetched: fresh.length, total: artist.pastEvents.length })
  }
  return results
}

/** content/{slug}/bandsintown.json, or null. */
function readLegacyConfig (contentDir, slug) {
  try {
    return JSON.parse(require('fs').readFileSync(require('path').join(contentDir, slug, 'bandsintown.json'), 'utf8'))
  } catch {
    return null
  }
}

/**
 * Own shows of an artist that Bandsintown does not have: content/{artist}/live-history.json, an
 * array in the pastEvents format ({ date, venueName, cityName, countryCode, type: 'festival',
 * name, note, approx }). `date` may be a full date, "YYYY-MM" or just "YYYY"; `approx: true`
 * marks a date the artist is not sure about. A sync never touches this file.
 */
function loadOwnShows (contentDir, slug) {
  try {
    const list = JSON.parse(require('fs').readFileSync(require('path').join(contentDir, slug, 'live-history.json'), 'utf8'))
    return Array.isArray(list) ? list.filter((e) => e && /^\d{4}(-\d{2}){0,2}$/.test(String(e.date))).map((e) => ({ ...e, source: e.source || 'band' })) : []
  } catch {
    return []
  }
}

/**
 * Bandsintown archive plus the artist's own shows, newest first. An own show on the same day in
 * the same city as a Bandsintown show is the same show: Bandsintown's entry stays.
 */
function withOwnShows (pastEvents, ownShows) {
  const bit = pastEvents || []
  const taken = new Set(bit.map((e) => `${e.date}|${toSlug(e.cityName)}`))
  const own = (ownShows || []).filter((e) => !taken.has(`${e.date}|${toSlug(e.cityName)}`))
  return [...bit, ...own].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
}

/**
 * Past events grouped by year for display, newest year first. Shows with only a year (or year
 * and month) sort after the dated shows of that year.
 * @returns {{ total: number, countries: number, since: string|null, years: Array<{ year: string, shows: Array<{ date: string, venue: string|null, city: string|null, country: string|null, festival: string|null, note: string|null, approx: boolean }> }> }}
 */
function groupByYear (pastEvents) {
  const shows = (pastEvents || []).filter((e) => e && e.date)
  const years = []
  for (const e of shows) {
    const year = e.date.slice(0, 4)
    let group = years.find((y) => y.year === year)
    if (!group) { group = { year, shows: [] }; years.push(group) }
    group.shows.push({
      date: e.date,
      venue: e.venueName || null,
      city: e.cityName || null,
      country: e.countryCode || e.countryName || null,
      festival: e.type === 'festival' ? (e.name || e.title || e.venueName || null) : null,
      note: e.note || null,
      approx: Boolean(e.approx)
    })
  }
  for (const y of years) y.shows.sort((a, b) => (b.date.length - a.date.length) || (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  years.sort((a, b) => b.year.localeCompare(a.year))
  const countries = new Set(shows.map((e) => e.countryCode || e.countryName).filter(Boolean)).size
  const since = shows.length ? shows.map((e) => e.date).sort()[0].slice(0, 4) : null
  return { total: shows.length, countries, since, years }
}

/**
 * Display date of a show: "15 Sep 2012", "Jun 2011" (year and month), "2009" (year only);
 * "c. " in front when the date is approximate.
 */
function formatShowDate (date, approx) {
  const d = String(date || '')
  let out = d
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) out = new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  else if (/^\d{4}-\d{2}$/.test(d)) out = new Date(d + '-01T00:00:00Z').toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
  return approx ? `c. ${out}` : out
}

module.exports = { syncPastEvents, mergePastEvents, groupByYear, loadOwnShows, withOwnShows, formatShowDate }
