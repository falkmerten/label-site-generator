'use strict'

/**
 * HTML-safety helpers with zero dependencies (ported from Pro, LSG-187).
 *
 * A leaf module, so code that only needs escaping (the Nunjucks filters in
 * templateFilters.js, their tests) does not load the Markdown renderer and DOMPurify.
 *
 * @module src/escapeHtml
 */

/**
 * Escape HTML special chars for safe interpolation of untrusted text
 * (review quotes, source names, Bandcamp prose) into hand-built HTML strings.
 */
function escapeHtml (text) {
  if (text == null) return ''
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/**
 * Return `url` only if it is a safe http(s) link, else null. Blocks
 * `javascript:`, `data:`, and other schemes in user-supplied URLs.
 */
function safeUrl (url) {
  if (!url) return null
  try {
    const u = new URL(url, 'https://x.invalid')
    return (u.protocol === 'http:' || u.protocol === 'https:') ? url : null
  } catch {
    return null
  }
}

module.exports = { escapeHtml, safeUrl }
