'use strict'

const { externalLinksInNewTab } = require('../../src/externalLinks')

const own = 'your-label.com'

describe('externalLinksInNewTab', () => {
  test('opens external links in a new tab', () => {
    expect(externalLinksInNewTab('<a href="https://bandcamp.com/x">B</a>', own)).toBe(
      '<a href="https://bandcamp.com/x" rel="noopener" target="_blank">B</a>'
    )
  })

  test('leaves internal, relative, mailto and own-domain links alone', () => {
    for (const html of [
      '<a href="artists/x/">x</a>',
      '<a href="../../releases/">r</a>',
      '<a href="#news">n</a>',
      '<a href="mailto:a@b.c">m</a>',
      '<a href="https://your-label.com/releases/">r</a>',
      '<a href="https://www.your-label.com/">r</a>'
    ]) {
      expect(externalLinksInNewTab(html, own)).toBe(html)
    }
  })

  test('treats subdomains (news., epk.) as external', () => {
    expect(externalLinksInNewTab('<a href="https://sub.your-label.com/x/">e</a>', own)).toBe(
      '<a href="https://sub.your-label.com/x/" rel="noopener" target="_blank">e</a>'
    )
  })

  test('keeps an explicit target', () => {
    const html = '<a href="https://x.com" target="_self">x</a>'
    expect(externalLinksInNewTab(html, own)).toBe(html)
  })

  test('adds noopener to an existing rel', () => {
    expect(externalLinksInNewTab('<a rel="me" href="https://x.com">x</a>', own)).toBe(
      '<a rel="me noopener" href="https://x.com" target="_blank">x</a>'
    )
  })
})

describe('mergeBandLinksIntoSocial (LSG-184)', () => {
  const { mergeBandLinksIntoSocial } = require('../../src/socialLinks')

  test('fills empty keys from Bandcamp band links, keeps existing ones', () => {
    const artist = {
      socialLinks: { instagram: 'https://instagram.com/kept' },
      bandLinks: [
        { name: 'Instagram', url: 'https://instagram.com/bandcamp' },
        { name: 'x.com', url: 'https://x.com/artist' },
        { name: 'Homepage', url: 'https://artist.example/' }
      ]
    }
    mergeBandLinksIntoSocial(artist)
    expect(artist.socialLinks).toEqual({ instagram: 'https://instagram.com/kept', twitter: 'https://x.com/artist' })
  })
})

describe('neutraliseUnsafeUrls', () => {
  const { neutraliseUnsafeUrls } = require('../../src/externalLinks')
  test('script schemes become #, also with whitespace or entity tricks', () => {
    expect(neutraliseUnsafeUrls('<a href="javascript:alert(1)">x</a>')).toBe('<a href="#">x</a>')
    expect(neutraliseUnsafeUrls('<a class="b" href=" JaVa\tScRiPt:alert(1)">x</a>')).toBe('<a class="b" href="#">x</a>')
    expect(neutraliseUnsafeUrls('<a href="java&#x09;script:x">x</a>')).toBe('<a href="#">x</a>')
    expect(neutraliseUnsafeUrls("<a href='vbscript:x'>x</a>")).toBe("<a href='#'>x</a>")
    expect(neutraliseUnsafeUrls('<a href="data:text/html,x">x</a>')).toBe('<a href="#">x</a>')
  })
  test('normal links and inline images stay', () => {
    const html = '<a href="https://example.com/?a=1&amp;b=2">x</a><a href="/artists/x/">y</a><a href="mailto:a@b.example">m</a><img src="data:image/png;base64,AAA">'
    expect(neutraliseUnsafeUrls(html)).toBe(html)
  })
})
