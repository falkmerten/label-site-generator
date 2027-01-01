// Store URLs from smartlinks without tracking (LSG-183)
const { normalizeLink } = require('../../src/smartlinks')

describe('normalizeLink', () => {
  test('drops tracking parameters', () => {
    expect(normalizeLink('amazonMusic', 'https://music.amazon.com/albums/B0DJRMT27T?ref=dm_ff_amazonmusic_3p&tag=audiosalad-20')).toEqual(['amazonMusic', 'https://music.amazon.com/albums/B0DJRMT27T'])
    expect(normalizeLink('spotify', 'https://open.spotify.com/album/0pkrXQ4C2sLQa4AGDTo7dc?1101ljRe2')).toEqual(['spotify', 'https://open.spotify.com/album/0pkrXQ4C2sLQa4AGDTo7dc'])
  })
  test('Apple storefront: kept by default, one storefront when set', () => {
    expect(normalizeLink('appleMusic', 'https://geo.music.apple.com/au/album/x/123?app=music&at=1001lwQy', { appleStorefront: '' })).toEqual(['appleMusic', 'https://music.apple.com/au/album/x/123'])
    expect(normalizeLink('appleMusic', 'https://geo.music.apple.com/au/album/x/123?app=music&at=1001lwQy', { appleStorefront: 'us' })).toEqual(['appleMusic', 'https://music.apple.com/us/album/x/123'])
  })
  test('only http(s) URLs', () => {
    expect(normalizeLink('spotify', 'javascript:alert(1)')).toBeNull()
  })
  test('album playlist on YouTube is YouTube Music', () => {
    expect(normalizeLink('youtube', 'https://www.youtube.com/playlist?list=OLAK5uy_abc&src=FFM')).toEqual(['youtubeMusic', 'https://music.youtube.com/playlist?list=OLAK5uy_abc'])
  })
  test('Pandora deep link gives the web address', () => {
    expect(normalizeLink('pandora', 'https://pandora.app.link/?$desktop_url=https%3A%2F%2Fwww.pandora.com%2Fartist%2Fa%2Fb%2FAL1&$ios_deeplink_path=x')).toEqual(['pandora', 'https://www.pandora.com/artist/a/b/AL1'])
    expect(normalizeLink('pandora', 'https://pandora.app.link/')).toBeNull()
  })
})

describe('smartlink pages (LSG-183)', () => {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const http = require('http')
  const { parseSmartlinkPage, enrichFromSmartlinks } = require('../../src/smartlinks')

  const cd = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const ffmPage = [
    `<a href="https://api.ffm.to/sl/e/c/abc?cd=${cd({ srvc: 'spotify', destUrl: 'https://open.spotify.com/album/AAA?si=x' })}">Spotify</a>`,
    `<a href="https://api.ffm.to/sl/e/c/abc?cd=${cd({ srvc: 'deezer', destUrl: 'https://www.deezer.com/album/123' })}">Deezer</a>`,
    `<a href="https://api.ffm.to/sl/e/c/abc?cd=${cd({ srvc: 'unknown', destUrl: 'https://example.com/' })}">x</a>`
  ].join('\n')

  test('Feature.fm / LabelCaster page: Base64 payloads', () => {
    expect(parseSmartlinkPage(ffmPage)).toEqual({ spotify: 'https://open.spotify.com/album/AAA', deezer: 'https://www.deezer.com/album/123' })
  })

  test('Linkfire / Makewaves page: direct links', () => {
    const html = '<a href="https://www.deezer.com/album/456?utm=1">D</a><a href="https://music.amazon.de/albums/B0XYZ?tag=t&amp;ref=r">A</a>'
    expect(parseSmartlinkPage(html)).toEqual({ deezer: 'https://www.deezer.com/album/456', amazonMusic: 'https://music.amazon.de/albums/B0XYZ' })
  })

  test('enrich fills links from the page and finds a release by its override slug', async () => {
    const server = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(ffmPage) })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${server.address().port}/album`
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-smartlinks-'))
    fs.writeFileSync(path.join(dir, 'smartlinks.json'), JSON.stringify({ 'artist-name': { 'new-slug': url } }))
    const data = { artists: [{ name: 'Artist Name', url: 'https://artist.bandcamp.com', albums: [{ title: 'T', slug: 'old-slug', raw: { current: { id: '7' } }, streamingLinks: { deezer: 'https://www.deezer.com/album/999' } }] }] }
    const config = { releaseOverrides: { 7: { slug: 'new-slug' } } }
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    try {
      const r = await enrichFromSmartlinks(data, config, dir, {})
      expect(r.enriched).toBe(1)
    } finally {
      log.mockRestore()
      server.close()
    }
    expect(data.artists[0].albums[0].streamingLinks.spotify).toBe('https://open.spotify.com/album/AAA')
    expect(data.smartlinksLastRun).toBeTruthy()
  }, 15000)
})
