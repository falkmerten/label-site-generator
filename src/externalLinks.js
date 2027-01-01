'use strict'

/**
 * External links open in a new tab (ported from Pro, LSG-184). Applied to every
 * page the renderer produces, so it covers templates, Markdown and news HTML alike.
 *
 * @module src/externalLinks
 */

const A_TAG = /<a\b[^>]*>/gi
const HREF = /\bhref\s*=\s*["']\s*(?:https?:)?\/\/([^/"'?#:\s]+)/i
const HAS_TARGET = /\btarget\s*=/i
const REL = /\brel\s*=\s*(["'])(.*?)\1/i

const bareHost = (host) => host.toLowerCase().replace(/^www\./, '')

/**
 * Adds target="_blank" and rel="noopener" to every <a> whose href points to
 * another host. Links that already set a target are left alone (an explicit
 * target="_self" keeps the link in the tab).
 *
 * @param {string} html
 * @param {string|null} ownHost  host of the site itself (www. is ignored)
 * @returns {string}
 */
function externalLinksInNewTab (html, ownHost) {
  const own = ownHost ? bareHost(ownHost) : null
  return html.replace(A_TAG, (tag) => {
    if (HAS_TARGET.test(tag)) return tag
    const href = tag.match(HREF)
    if (!href || (own && bareHost(href[1]) === own)) return tag
    const rel = tag.match(REL)
    let out = tag
    if (rel) {
      const values = rel[2].split(/\s+/).filter(Boolean)
      if (!values.includes('noopener')) {
        out = out.replace(REL, `rel=${rel[1]}${[...values, 'noopener'].join(' ')}${rel[1]}`)
      }
    } else {
      out = out.replace(/\s*\/?>$/, (end) => ` rel="noopener"${end}`)
    }
    return out.replace(/\s*\/?>$/, (end) => ` target="_blank"${end}`)
  })
}

// href/src/action values with a script scheme. Browsers ignore ASCII whitespace and control
// characters inside the scheme ("java\tscript:"), so they are removed before the test.
const URL_ATTR = /(\s(?:href|src|action|formaction|xlink:href)\s*=\s*)(["'])(.*?)\2/gi
const SCRIPT_SCHEME = /^(?:javascript|vbscript|livescript):/i
const DATA_SCHEME = /^data:/i

/**
 * Neutralises links with a script scheme in rendered HTML (security, LSG-187 follow-up). URLs
 * in the templates come from scraped and third-party data (Bandcamp band links, Bandsintown,
 * Discogs, smartlinks); autoescape stops an attribute breakout but not "javascript:". Such a
 * value becomes "#". data: URLs are only kept in src (inline images).
 *
 * @param {string} html
 * @returns {string}
 */
function neutraliseUnsafeUrls (html) {
  return String(html).replace(URL_ATTR, (whole, pre, quote, value) => {
    const bare = value.replace(/&#(x0*9|0*9|x0*a|0*10|x0*d|0*13);?/gi, '').replace(/&(tab|newline);/gi, '').replace(/[\s\x00-\x1f]/g, '') // eslint-disable-line no-control-regex
    const isSrc = /src\s*=\s*$/i.test(pre) && !/xlink/i.test(pre)
    if (SCRIPT_SCHEME.test(bare) || (!isSrc && DATA_SCHEME.test(bare))) return `${pre}${quote}#${quote}`
    return whole
  })
}

module.exports = { externalLinksInNewTab, neutraliseUnsafeUrls }
