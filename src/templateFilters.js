'use strict'

/**
 * Shared Nunjucks template filters (LSG-187, structure ported from Pro).
 *
 * Previously defined inline in `src/renderer.js`. `registerFilters(env)` adds the
 * same set to any Nunjucks environment; the single functions are exported for tests.
 *
 * Security: `nl2br` escapes before it inserts `<br>`, because templates emit its
 * result with `| safe` and the input is untrusted (Bandcamp and Last.fm text).
 * `jsonld` escapes `<` so a `</script>` in data cannot end a JSON-LD block.
 *
 * @module src/templateFilters
 */

const { escapeHtml } = require('./escapeHtml')

/** True when a URL is a local file (not http/https). */
function isLocal (url) {
  return !!url && !String(url).startsWith('http')
}

/** Convert an image path to its WebP equivalent. */
function toWebp (url) {
  return url ? url.replace(/\.(jpg|jpeg|png)$/i, '.webp') : url
}

/** Convert an image path to its mobile WebP variant. */
function toMobileWebp (url) {
  return url ? url.replace(/\.(jpg|jpeg|png)$/i, '-mobile.webp') : url
}

/** URL-encode a string. */
function urlencode (str) {
  return encodeURIComponent(str || '')
}

/** Resolve a store URL template with {artist}/{album} placeholders. */
function storeUrl (template, artistName, albumTitle) {
  return (template || '')
    .replace(/\{artist\}/g, encodeURIComponent(artistName || ''))
    .replace(/\{album\}/g, encodeURIComponent(albumTitle || ''))
}

/** Build a search URL for an extra store entry (content/stores.json). */
function extraStoreSearchUrl (store, artistName, albumTitle) {
  if (!store || !store.url) return '#'
  const params = store.params || {}
  const qs = Object.entries(params).map(([k, v]) => {
    const val = (v || '')
      .replace(/\{artist\}/g, artistName || '')
      .replace(/\{album\}/g, albumTitle || '')
    return encodeURIComponent(k) + '=' + encodeURIComponent(val)
  }).join('&')
  return store.url + (qs ? '?' + qs : '')
}

/**
 * Available format labels for an album card. Physical formats first, then
 * "Digital" (only when there is a physical format), then the label name.
 */
function availableFormats (album) {
  const physical = (album && album.physicalFormats) || []
  const formats = []
  if (physical.includes('Vinyl')) formats.push('Vinyl')
  if (physical.includes('CD')) formats.push('CD')
  if (physical.includes('Cassette')) formats.push('Cassette')
  if (physical.includes('Box Set')) formats.push('Box Set')
  if (physical.includes('USB Stick')) formats.push('USB Stick')
  if (formats.length > 0) formats.push('Digital')
  let result = formats.join(', ')
  if (album && album.labelName) {
    result = result ? result + ' — ' + album.labelName : album.labelName
  }
  return result
}

/** Extract the 11-char YouTube video ID from a watch/short URL. */
function youtubeId (url) {
  if (!url) return ''
  const m = url.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([A-Za-z0-9_-]{11})/)
  return m ? m[1] : ''
}

/** Escape, then convert newlines (\r\n, \r, \n) to <br> tags. Safe with `| safe`. */
function nl2br (str) {
  return str ? escapeHtml(str).replace(/\r\n|\r|\n/g, '<br>') : ''
}

/** JSON for a <script type="application/ld+json"> block: `{{ value | jsonld | safe }}`. */
function jsonld (value) {
  const json = JSON.stringify(value === undefined ? null : value)
  return json.replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029')
}

/** Format an ISO date string to "D Month YYYY" (en-GB). */
function formatDate (iso) {
  if (!iso) return ''
  return new Date(iso).toLocaleDateString('en-GB', { year: 'numeric', month: 'long', day: 'numeric' })
}

/** Number with locale separators (e.g. 1,234,567). */
function localeNumber (num) {
  if (num == null) return ''
  return Number(num).toLocaleString('en')
}

/** True when an ISO date is in the future (pre-orders / coming soon). */
function isFuture (iso) {
  if (!iso) return false
  return new Date(iso) > new Date()
}

/** Normalise credits text (slash-based → dash-based, clean whitespace). */
function formatCredits (text) {
  if (!text) return ''
  return text
    .split('\n')
    .map(line => {
      // Don't touch lines containing URLs
      if (line.includes('http://') || line.includes('https://') || line.includes('www.')) return line.trim()
      // "Name / role" → "Name — role" (slashes between word characters only, not paths)
      line = line.replace(/(\w)\s*\/\s*(\w)/g, '$1 — $2')
      // "Role: Name" → "Name — Role"
      const colonMatch = line.match(/^(Master(?:ing)?|Mix(?:ed|ing)?|Record(?:ed|ing)?|Produc(?:ed|tion|er))\s*:\s*(.+)$/i)
      if (colonMatch) line = colonMatch[2] + ' — ' + colonMatch[1]
      return line.trim()
    })
    .filter(line => line.length > 0)
    .join('\n')
}

/**
 * Registers the filter set on a Nunjucks environment.
 * @param {object} env - a configured Nunjucks environment
 * @returns {object} env
 */
function registerFilters (env) {
  env.addFilter('isLocal', isLocal)
  env.addFilter('toWebp', toWebp)
  env.addFilter('toMobileWebp', toMobileWebp)
  env.addFilter('urlencode', urlencode)
  env.addFilter('storeUrl', storeUrl)
  env.addFilter('extraStoreSearchUrl', extraStoreSearchUrl)
  env.addFilter('availableFormats', availableFormats)
  env.addFilter('youtubeId', youtubeId)
  env.addFilter('nl2br', nl2br)
  env.addFilter('jsonld', jsonld)
  env.addFilter('escapeHtml', escapeHtml)
  env.addFilter('formatDate', formatDate)
  env.addFilter('showDate', (date, approx) => require('./liveHistory').formatShowDate(date, approx))
  env.addFilter('dateFormat', formatDate) // alias used by some custom templates
  env.addFilter('localeNumber', localeNumber)
  env.addFilter('isFuture', isFuture)
  env.addFilter('formatCredits', formatCredits)
  return env
}

module.exports = {
  registerFilters,
  isLocal,
  toWebp,
  toMobileWebp,
  urlencode,
  storeUrl,
  extraStoreSearchUrl,
  availableFormats,
  youtubeId,
  nl2br,
  jsonld,
  escapeHtml,
  formatDate,
  localeNumber,
  isFuture,
  formatCredits
}
