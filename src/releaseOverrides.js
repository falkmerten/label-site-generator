'use strict'

const { toSlug, bcIdOf } = require('./slugs')

/** Release types an override may force (same values as classifyReleaseType). */
const RELEASE_TYPES = ['single', 'ep', 'album']

/** Physical formats an override may set (the values the label templates have badges for). */
const PHYSICAL_FORMATS = ['Vinyl', 'CD', 'Cassette', 'Box Set', 'USB Stick']

/**
 * Manual per-release corrections from content/config.json (LSG-181, ported from Pro).
 *
 * Format, keyed by the Bandcamp release id (stable across title, slug and URL changes;
 * it is `raw.id` / `raw.current.id` in cache.json):
 *
 *   "releaseOverrides": {
 *     "1234567890": {
 *       "title": "Album Title (Subtitle)",
 *       "slug": "album-title-subtitle",
 *       "type": "ep",
 *       "formats": ["Vinyl", "CD"],
 *       "labels": ["Your Label", { "name": "Partner Label", "url": "https://partner.example/" }],
 *       "note": "why this correction exists"
 *     }
 *   }
 *
 * All fields are optional; `note` is ignored by the code.
 * - `title` replaces the title from every source.
 * - `slug` changes the public URL; the old slug goes to `previousSlugs` and the build writes
 *   a redirect page from the old to the new URL.
 * - `type` ("single" | "ep" | "album") forces the release type where the track-count /
 *   30-minute rule is wrong; stored as `album.type`.
 * - `formats` ("Vinyl", "CD", "Cassette", "Box Set", "USB Stick") replaces the physical formats
 *   the pipeline derives; an empty list means digital only.
 * - `labels` (names or { name, url }) sets every label of a co-release: the first becomes
 *   `labelName`/`labelUrl`, the others the second label line (`discogsLabel`).
 * The override wins over every automatic source (scrape, enrich, slug assignment).
 */

/**
 * Reads and validates `releaseOverrides` from a loaded config.
 * Invalid entries are skipped; slugs are normalised with toSlug.
 *
 * @param {object|null} config
 * @returns {Object<string, {title?: string, slug?: string}>}
 */
function getReleaseOverrides (config) {
  const raw = config && config.releaseOverrides
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
  const out = {}
  for (const [bcId, entry] of Object.entries(raw)) {
    if (!entry || typeof entry !== 'object') continue
    const clean = {}
    if (typeof entry.title === 'string' && entry.title.trim()) clean.title = entry.title.trim()
    if (typeof entry.slug === 'string') {
      const slug = toSlug(entry.slug)
      if (slug) clean.slug = slug
    }
    if (typeof entry.type === 'string' && RELEASE_TYPES.includes(entry.type.trim().toLowerCase())) {
      clean.type = entry.type.trim().toLowerCase()
    }
    if (Array.isArray(entry.formats)) {
      const formats = [...new Set(entry.formats.map(f => PHYSICAL_FORMATS.find(p => p.toLowerCase() === String(f).trim().toLowerCase())).filter(Boolean))]
      // an explicitly empty list = digital only (e.g. a single whose Bandcamp page offers the
      // album's CD/vinyl packages); a list of only unknown values is ignored
      if (formats.length || entry.formats.length === 0) clean.formats = formats
    }
    if (Array.isArray(entry.labels)) {
      const labels = entry.labels
        .map(l => (typeof l === 'string' ? { name: l.trim() } : l && typeof l.name === 'string' ? { name: l.name.trim(), ...(l.url ? { url: String(l.url).trim() } : {}) } : null))
        .filter(l => l && l.name)
      if (labels.length) clean.labels = labels
    }
    if (clean.title || clean.slug || clean.type || clean.formats || clean.labels) out[String(bcId)] = clean
  }
  return out
}

/**
 * Applies release overrides to an artists array (not mutated).
 * When an override changes an existing slug, the old slug is kept in
 * `album.previousSlugs` so the label build can write a redirect for it.
 *
 * @param {Array} artists
 * @param {Object<string, {title?: string, slug?: string}>} overrides
 * @returns {Array}
 */
function applyReleaseOverrides (artists, overrides) {
  if (!Array.isArray(artists) || !overrides || Object.keys(overrides).length === 0) return artists
  return artists.map(artist => {
    let changed = false
    const albums = (artist.albums || []).map(album => {
      const id = bcIdOf(album)
      const override = id ? overrides[id] : null
      if (!override) return album
      const next = { ...album }
      if (override.title && next.title !== override.title) {
        next.title = override.title
        changed = true
      }
      if (override.slug && next.slug !== override.slug) {
        if (next.slug) {
          const previous = new Set([...(next.previousSlugs || []), next.slug])
          previous.delete(override.slug)
          next.previousSlugs = [...previous]
        }
        next.slug = override.slug
        changed = true
      }
      if (override.type && next.type !== override.type) {
        next.type = override.type
        changed = true
      }
      if (override.formats && (JSON.stringify(next.physicalFormats) !== JSON.stringify(override.formats) || !next.formatsOverridden)) {
        next.physicalFormats = [...override.formats]
        // marks the list as set by hand: nothing may re-derive formats from the Bandcamp
        // packages when it is empty (digital only)
        next.formatsOverridden = true
        changed = true
      }
      if (override.labels) {
        const [first, ...rest] = override.labels
        // Same shape as the pipeline's label URL maps: index keys ("0", read by the merger's
        // label URL backfill) and name keys (read by the templates)
        const urls = (list) => Object.fromEntries(list.flatMap((l, i) => (l.url ? [[String(i), l.url], [l.name, l.url]] : [])))
        const before = JSON.stringify([next.labels, next.labelName, next.labelUrl, next.discogsLabel, next.discogsLabelUrls])
        next.labels = override.labels.map(l => l.name)
        // set by hand: the second label line shows even without otherLabelContent
        next.labelsOverridden = true
        next.labelName = first.name
        if (first.url) next.labelUrl = first.url
        next.labelUrls = first.url ? { ...(next.labelUrls || {}), ...urls([first]) } : next.labelUrls
        if (rest.length) {
          next.discogsLabel = rest.map(l => l.name).join(' / ')
          next.discogsLabelUrls = urls(rest)
        } else {
          delete next.discogsLabel
          delete next.discogsLabelUrls
        }
        if (JSON.stringify([next.labels, next.labelName, next.labelUrl, next.discogsLabel, next.discogsLabelUrls]) !== before) changed = true
      }
      return next
    })
    return changed ? { ...artist, albums } : artist
  })
}

module.exports = { getReleaseOverrides, applyReleaseOverrides, PHYSICAL_FORMATS }
