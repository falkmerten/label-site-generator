'use strict'

/**
 * Finds the cached artist for a freshly scraped one (LSG-182).
 *
 * Bandcamp URL first, then name. A band account that the scraper splits into several
 * artists (releases grouped by their artist field) gives all of them the same URL; there
 * the URL says nothing and the name decides, so enrichment never moves to the wrong artist
 * whatever order the scrape returns them in.
 *
 * @module src/matchArtist
 */

const { sameKey } = require('./normKey')
const { toSlug } = require('./slugs')

const normUrl = (u) => String(u || '').trim().toLowerCase().replace(/\/+$/, '')
const sameName = (a, b) => sameKey(a, b) || (!!a && !!b && toSlug(a) === toSlug(b))

/**
 * @param {Array<object>} candidates - cached artists still free to match
 * @param {object} scraped - freshly scraped artist ({ url, name })
 * @param {Array<object>} [allCached] - every cached artist, to see whether the URL is shared
 *   (defaults to candidates)
 * @returns {object|null}
 */
function matchArtist (candidates, scraped, allCached = candidates) {
  const url = normUrl(scraped && scraped.url)
  if (url) {
    const shared = allCached.filter(a => normUrl(a.url) === url).length > 1
    const byUrl = candidates.filter(a => normUrl(a.url) === url)
    if (!shared && byUrl.length === 1) return byUrl[0]
    const byUrlAndName = byUrl.find(a => sameName(a.name, scraped.name))
    if (byUrlAndName) return byUrlAndName
    if (shared) return null
  }
  return candidates.find(a => sameName(a.name, scraped && scraped.name)) || null
}

module.exports = { matchArtist, normUrl }
