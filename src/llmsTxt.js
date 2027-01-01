'use strict'
// llms.txt for the label site (ported from Pro, LSG-186): a Markdown summary for language
// models after https://llmstxt.org (H1 name, blockquote summary, prose, H2 sections with
// link lists).
// Only public pages: roster, released releases, news, contact; no private or pre-release links.

const { decodeEntities } = require('./decodeEntities')

/** HTML -> plain text paragraphs (inline tags removed, block tags break paragraphs). */
function htmlToText (html) {
  if (!html) return ''
  return decodeEntities(
    String(html)
      .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, '\n\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
  )
    .split(/\n{2,}/)
    .map(p => p.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join('\n\n')
}

/** First sentence (blockquote summary), at most ~200 characters. */
function firstSentence (text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  const m = t.match(/^(.{20,200}?[.!?])(\s|$)/)
  return m ? m[1] : t.slice(0, 200)
}

// scraped text: one line, no Markdown link brackets
const linkText = s => String(s || '').replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim()

/**
 * @param {object} o
 * @param {string} o.name - label name
 * @param {string} o.summary - one sentence
 * @param {string} [o.about] - prose (plain text)
 * @param {{ title: string, links: { title: string, url: string, note?: string }[] }[]} o.sections
 */
function buildLlmsTxt ({ name, summary, about, sections }) {
  const out = [`# ${name}`, '', `> ${String(summary || '').replace(/\s+/g, ' ').trim()}`, '']
  if (about) out.push(about, '')
  for (const section of sections || []) {
    const links = (section.links || []).filter(l => l.url && /^https?:\/\//.test(l.url))
    if (!links.length) continue
    out.push(`## ${section.title}`, '')
    for (const l of links) out.push(`- [${linkText(l.title)}](${l.url})${l.note ? `: ${linkText(l.note)}` : ''}`)
    out.push('')
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}

const isCompilation = name => /^various( artists)?$/i.test(String(name || '').trim())

/**
 * llms.txt for a label-mode site.
 * @param {object} o
 * @param {string} o.labelName
 * @param {string} o.siteUrl - absolute, with trailing slash
 * @param {string|null} o.aboutHtml - rendered about page
 * @param {object[]} o.artists - data.artists (name, slug, albums, location)
 * @param {object[]} o.latestReleases - released albums, newest first (artistName, artistSlug, slug, title, releaseDate)
 * @param {{ news?: boolean, contact?: boolean, imprint?: boolean }} o.pages - which pages exist
 * @param {Record<string, string>} [o.tagsBySlug] - top tags per artist slug
 * @param {{ title: string, url: string }[]} [o.elsewhere] - label profiles (Bandcamp, YouTube, ...)
 */
function labelLlmsTxt ({ labelName, siteUrl, aboutHtml, artists, latestReleases, pages = {}, tagsBySlug = {}, elsewhere = [] }) {
  const base = String(siteUrl || '').replace(/\/?$/, '/')
  const aboutText = htmlToText(aboutHtml)
  const summary = aboutText ? firstSentence(aboutText) : `${labelName} is an independent music label.`
  const rest = aboutText.startsWith(summary) ? aboutText.slice(summary.length).trim() : aboutText
  const roster = (artists || [])
    .filter(a => !isCompilation(a.name))
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }))
  const year = d => (d ? String(d).slice(0, 4) : '')

  return buildLlmsTxt({
    name: labelName,
    summary,
    about: rest,
    sections: [
      {
        title: 'Website',
        links: [
          { title: 'Home', url: base, note: 'latest releases, roster, about' },
          pages.news && { title: 'News', url: `${base}news/` },
          pages.contact && { title: 'Contact and demo submissions', url: `${base}contact/` },
          { title: 'Sitemap', url: `${base}sitemap.xml` }
        ].filter(Boolean)
      },
      {
        title: 'Artists',
        links: roster.map(a => ({
          title: a.name,
          url: `${base}artists/${a.slug}/`,
          note: [tagsBySlug[a.slug], a.location].filter(Boolean).join(', ') || null
        }))
      },
      {
        title: 'Latest releases',
        links: (latestReleases || []).map(r => ({
          title: `${r.artistName} - ${r.title}`,
          url: `${base}artists/${r.artistSlug}/${r.slug}/`,
          note: year(r.releaseDate) || null
        }))
      },
      { title: 'Elsewhere', links: elsewhere },
      { title: 'Optional', links: pages.imprint ? [{ title: 'Imprint', url: `${base}imprint/` }] : [] }
    ]
  })
}

module.exports = { buildLlmsTxt, labelLlmsTxt, htmlToText, firstSentence }
