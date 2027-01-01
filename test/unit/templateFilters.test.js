'use strict'

/**
 * Shared Nunjucks filters and HTML safety (LSG-187): scraped text printed with
 * `| safe` must be escaped, JSON-LD must not be able to end its <script> block.
 */

const path = require('path')
const nunjucks = require('nunjucks')
const { registerFilters, nl2br, jsonld, availableFormats, formatCredits } = require('../../src/templateFilters')
const { escapeHtml, safeUrl } = require('../../src/escapeHtml')

describe('escapeHtml / safeUrl', () => {
  test('escapes the five HTML characters', () => {
    expect(escapeHtml('<a href="x">\'&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;')
    expect(escapeHtml(null)).toBe('')
  })
  test('safeUrl allows http(s) only', () => {
    expect(safeUrl('https://example.com/a')).toBe('https://example.com/a')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('data:text/html,x')).toBeNull()
  })
})

describe('nl2br', () => {
  test('escapes before inserting <br>', () => {
    expect(nl2br('Line <b>one</b>\r\nTwo<script>x</script>')).toBe('Line &lt;b&gt;one&lt;/b&gt;<br>Two&lt;script&gt;x&lt;/script&gt;')
  })
  test('empty input', () => {
    expect(nl2br('')).toBe('')
    expect(nl2br(null)).toBe('')
  })
})

describe('jsonld', () => {
  test('a </script> in data cannot close the block', () => {
    const out = jsonld('Album </script><script>alert(1)</script>')
    expect(out).not.toMatch(/<\/script>/i)
    expect(JSON.parse(out)).toBe('Album </script><script>alert(1)</script>')
  })
  test('undefined becomes null', () => {
    expect(jsonld(undefined)).toBe('null')
  })
})

describe('other filters keep their behaviour', () => {
  test('availableFormats', () => {
    expect(availableFormats({ physicalFormats: ['Vinyl'], labelName: 'Your Label' })).toBe('Vinyl, Digital — Your Label')
    expect(availableFormats({})).toBe('')
  })
  test('formatCredits', () => {
    expect(formatCredits('Artist Name / vocals\nMastering: Engineer Name')).toBe('Artist Name — vocals\nEngineer Name — Mastering')
  })
})

describe('templates', () => {
  const dirs = ['label', 'shared'].map(d => path.join(__dirname, '..', '..', 'templates', d))
  const env = registerFilters(new nunjucks.Environment(new nunjucks.FileSystemLoader(dirs), { autoescape: true }))

  test('album description with markup is escaped on the label album page', () => {
    const src = '{% if album.description %}<p>{{ album.description | nl2br | safe }}</p>{% endif %}'
    const html = env.renderString(src, { album: { description: 'Great <img src=x onerror=alert(1)> record\nLine two' } })
    expect(html).toBe('<p>Great &lt;img src=x onerror=alert(1)&gt; record<br>Line two</p>')
  })

  test('every JSON-LD block uses the jsonld filter', () => {
    const fs = require('fs')
    const walk = (d) => fs.readdirSync(d, { withFileTypes: true })
      .flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)])
    const files = walk(path.join(__dirname, '..', '..', 'templates')).filter(f => f.endsWith('.njk'))
    const offenders = files.filter(f => /\|\s*dump\s*\|\s*safe/.test(fs.readFileSync(f, 'utf8')))
    expect(offenders).toEqual([])
  })
})

describe('merger textToHtml (Bandcamp artist description)', () => {
  const { textToHtml } = require('../../src/merger')
  test('escapes and builds paragraphs', () => {
    expect(textToHtml('First <b>bold</b>\nsame para\n\nSecond')).toBe('<p>First &lt;b&gt;bold&lt;/b&gt;<br>same para</p>\n<p>Second</p>')
    expect(textToHtml('')).toBe('')
    expect(textToHtml(null)).toBeNull()
  })
})
