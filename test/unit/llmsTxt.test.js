'use strict'
const { buildLlmsTxt, labelLlmsTxt, htmlToText, firstSentence } = require('../../src/llmsTxt')

describe('llmsTxt (LSG-186)', () => {
  test('htmlToText drops inline tags without stray spaces and keeps paragraphs', () => {
    expect(htmlToText('<p>Founded by <strong>Artist Name</strong>.</p><p>A &amp; B.</p>')).toBe('Founded by Artist Name.\n\nA & B.')
  })

  test('firstSentence cuts after the first sentence', () => {
    expect(firstSentence('Your Label is an independent label. Since 2018 it releases music.')).toBe('Your Label is an independent label.')
  })

  test('buildLlmsTxt keeps only absolute links and skips empty sections', () => {
    const txt = buildLlmsTxt({ name: 'X', summary: 'X is a label.', sections: [{ title: 'A', links: [{ title: 'rel', url: '/a/' }] }, { title: 'B', links: [{ title: 'ok', url: 'https://x.test/' }] }] })
    expect(txt).not.toContain('## A')
    expect(txt).toContain('## B\n\n- [ok](https://x.test/)')
    expect(txt.endsWith('\n') && !txt.endsWith('\n\n')).toBe(true)
  })

  test('labelLlmsTxt: summary from the about page, roster without compilations, release links', () => {
    const txt = labelLlmsTxt({
      labelName: 'Your Label',
      siteUrl: 'https://label.test',
      aboutHtml: '<p>Your Label is an independent label. It releases <em>darkwave</em>.</p>',
      artists: [{ name: 'Various Artists', slug: 'various-artists' }, { name: 'Band B', slug: 'band-b', location: 'Berlin' }, { name: 'Band A', slug: 'band-a' }],
      latestReleases: [{ artistName: 'Band A', artistSlug: 'band-a', slug: 'album', title: 'Album', releaseDate: '2025-03-01' }],
      pages: { news: true, contact: true, imprint: false },
      tagsBySlug: { 'band-b': 'post-punk' },
      elsewhere: [{ title: 'Bandcamp', url: 'https://label.bandcamp.com/' }]
    })
    expect(txt.startsWith('# Your Label\n\n> Your Label is an independent label.\n\nIt releases darkwave.\n')).toBe(true)
    expect(txt).toContain('- [Band A](https://label.test/artists/band-a/)\n- [Band B](https://label.test/artists/band-b/): post-punk, Berlin')
    expect(txt).not.toContain('Various Artists')
    expect(txt).toContain('- [Band A - Album](https://label.test/artists/band-a/album/): 2025')
    expect(txt).toContain('(https://label.test/contact/)')
    expect(txt).toContain('(https://label.test/sitemap.xml)')
    expect(txt).not.toContain('imprint')
  })
})
