'use strict'

const { getReleaseOverrides, applyReleaseOverrides } = require('../../src/releaseOverrides')

describe('getReleaseOverrides', () => {
  test('returns {} without config or section', () => {
    expect(getReleaseOverrides(null)).toEqual({})
    expect(getReleaseOverrides({})).toEqual({})
    expect(getReleaseOverrides({ releaseOverrides: [] })).toEqual({})
  })

  test('keeps title and normalised slug, drops empty or invalid entries', () => {
    const result = getReleaseOverrides({
      releaseOverrides: {
        1234567890: { title: ' Album Title (Subtitle) ', slug: 'Album Title Subtitle', note: 'x' },
        1: { note: 'only a note' },
        2: null,
        3: { slug: '  ' }
      }
    })
    expect(result).toEqual({
      1234567890: { title: 'Album Title (Subtitle)', slug: 'album-title-subtitle' }
    })
  })
})

describe('applyReleaseOverrides', () => {
  const artists = [{
    name: 'The Silence Industry',
    albums: [
      { title: 'Album Title', slug: 'album-title', raw: { current: { id: '1234567890' } } },
      { title: 'Other', slug: 'other', raw: { current: { id: '5' } } }
    ]
  }]
  const overrides = { 1234567890: { title: 'Album Title (Subtitle)', slug: 'album-title-subtitle' } }

  test('sets title and slug and remembers the old slug for a redirect', () => {
    const [album, other] = applyReleaseOverrides(artists, overrides)[0].albums
    expect(album.title).toBe('Album Title (Subtitle)')
    expect(album.slug).toBe('album-title-subtitle')
    expect(album.previousSlugs).toEqual(['album-title'])
    expect(other).toBe(artists[0].albums[1])
  })

  test('does not mutate the input', () => {
    applyReleaseOverrides(artists, overrides)
    expect(artists[0].albums[0].slug).toBe('album-title')
    expect(artists[0].albums[0].previousSlugs).toBeUndefined()
  })

  test('is idempotent: applying twice gives the same result', () => {
    const once = applyReleaseOverrides(artists, overrides)
    const twice = applyReleaseOverrides(once, overrides)
    expect(twice[0].albums[0]).toEqual(once[0].albums[0])
  })

  test('drops the new slug from previousSlugs when switching back', () => {
    const switched = [{ name: 'A', albums: [{ title: 't', slug: 'b', raw: { current: { id: '9' } }, previousSlugs: ['a'] }] }]
    const back = applyReleaseOverrides(switched, { 9: { slug: 'a' } })[0].albums[0]
    expect(back.slug).toBe('a')
    expect(back.previousSlugs).toEqual(['b'])
  })
})

describe('release type override', () => {
  const { classifyReleaseType } = require('../../src/releaseType')

  test('keeps a valid type (case-insensitive) and drops an invalid one', () => {
    const out = getReleaseOverrides({ releaseOverrides: { 1: { type: 'EP' }, 2: { type: 'mixtape' }, 3: { type: 'ep', note: 'x' } } })
    expect(out).toEqual({ 1: { type: 'ep' }, 3: { type: 'ep' } })
  })

  test('sets album.type, which wins over the 30-minute rule', () => {
    // 6 tracks, 30:30 minutes: the heuristic says album
    const tracks = Array.from({ length: 6 }, () => ({ duration: '05:05' }))
    const artists = [{ name: 'A', albums: [{ title: 'EP', slug: 'ep', raw: { current: { id: '7' } }, tracks }] }]
    expect(classifyReleaseType(artists[0].albums[0])).toBe('album')
    const album = applyReleaseOverrides(artists, getReleaseOverrides({ releaseOverrides: { 7: { type: 'ep' } } }))[0].albums[0]
    expect(album.type).toBe('ep')
    expect(classifyReleaseType(album)).toBe('ep')
  })
})

describe('formats override (2026-11-20)', () => {
  test('keeps known formats, normalises case, drops unknown ones', () => {
    const o = getReleaseOverrides({ releaseOverrides: { 9: { formats: ['cd', 'USB stick', 'Floppy', 'CD'] } } })
    expect(o['9'].formats).toEqual(['CD', 'USB Stick'])
  })

  test('an override with only unknown formats is ignored', () => {
    expect(getReleaseOverrides({ releaseOverrides: { 9: { formats: ['Floppy'] } } })).toEqual({})
  })

  test('replaces the physical formats the pipeline derived', () => {
    const artists = [{ name: 'A', albums: [{ raw: { current: { id: '9' } }, title: 'X', slug: 'x', physicalFormats: ['Vinyl', 'CD'] }] }]
    const album = applyReleaseOverrides(artists, getReleaseOverrides({ releaseOverrides: { 9: { formats: ['Vinyl', 'CD', 'Box Set'] } } }))[0].albums[0]
    expect(album.physicalFormats).toEqual(['Vinyl', 'CD', 'Box Set'])
    expect(album.slug).toBe('x')
  })
})

describe('labels override (co-release)', () => {
  const config = { releaseOverrides: { 7: { labels: ['Your Label', { name: 'Partner Label', url: 'https://example.com/p' }] } } }
  const artists = [{ name: 'A', albums: [{ raw: { current: { id: '7' } }, slug: 'x', labelName: 'Your Label', labelUrl: 'https://example.com/a', discogsLabel: 'Old', discogsLabelUrls: { Old: 'https://example.com/o' } }] }]

  test('first label stays primary, the others replace the discogs label line', () => {
    const [album] = applyReleaseOverrides(artists, getReleaseOverrides(config))[0].albums
    expect(album.labels).toEqual(['Your Label', 'Partner Label'])
    expect(album.labelName).toBe('Your Label')
    expect(album.labelUrl).toBe('https://example.com/a')
    expect(album.discogsLabel).toBe('Partner Label')
    // index keys for the merger backfill, name keys for the templates
    expect(album.discogsLabelUrls).toEqual({ 0: 'https://example.com/p', 'Partner Label': 'https://example.com/p' })
  })

  test('ignores invalid entries', () => {
    expect(getReleaseOverrides({ releaseOverrides: { 1: { labels: [null, 3, ''] } } })).toEqual({})
  })
})

describe('formats: [] = digital only', () => {
  test('clears derived physical formats', () => {
    const overrides = getReleaseOverrides({ releaseOverrides: { 9: { formats: [] } } })
    expect(overrides['9']).toEqual({ formats: [] })
    const [album] = applyReleaseOverrides([{ name: 'A', albums: [{ raw: { current: { id: '9' } }, slug: 's', physicalFormats: ['CD', 'Vinyl'] }] }], overrides)[0].albums
    expect(album.physicalFormats).toEqual([])
    expect(album.formatsOverridden).toBe(true)
  })

  test('a list of only unknown values is still ignored', () => {
    expect(getReleaseOverrides({ releaseOverrides: { 9: { formats: ['Laserdisc'] } } })).toEqual({})
  })
})

describe('slug pinning and redirects (LSG-181)', () => {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const { assignSlugs } = require('../../src/slugs')
  const { generateRedirects, isSafeTarget } = require('../../src/redirects')

  test('a pinned slug wins over an established one and over a same-title release', () => {
    const overrides = { 42: { slug: 'album-title' } }
    const out = assignSlugs([{
      name: 'Artist Name',
      albums: [
        { title: 'Album Title', slug: 'album-title', raw: { current: { id: '7' } } },
        { title: 'Album Title', slug: 'album-title-single', raw: { current: { id: '42' } } }
      ]
    }], { releaseOverrides: overrides })
    const bySlug = Object.fromEntries(out[0].albums.map(a => [a.raw.current.id, a.slug]))
    expect(bySlug['42']).toBe('album-title')
    expect(bySlug['7']).not.toBe('album-title')
  })

  test('redirect pages: generated ones, redirects.json wins, unsafe entries skipped', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-redirects-'))
    const content = path.join(dir, 'content')
    const out = path.join(dir, 'dist')
    fs.mkdirSync(content)
    fs.writeFileSync(path.join(content, 'redirects.json'), JSON.stringify({
      '/artists/artist-name/old/': '/artists/artist-name/by-hand/',
      '/bad/': 'javascript:alert(1)',
      '/../../escape/': '/x/',
      '/quote/': '/a"><script>x</script>/'
    }))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const n = await generateRedirects(content, out, {
      '/artists/artist-name/old/': '/artists/artist-name/generated/',
      '/artists/artist-name/older/': '/artists/artist-name/new/'
    })
    warn.mockRestore()
    log.mockRestore()
    expect(n).toBe(3)
    expect(fs.readFileSync(path.join(out, 'artists/artist-name/old/index.html'), 'utf8')).toContain('/artists/artist-name/by-hand/')
    expect(fs.existsSync(path.join(out, 'artists/artist-name/older/index.html'))).toBe(true)
    expect(fs.existsSync(path.join(out, 'bad'))).toBe(false)
    expect(fs.existsSync(path.join(dir, 'escape'))).toBe(false)
    const quoted = fs.readFileSync(path.join(out, 'quote/index.html'), 'utf8')
    expect(quoted).not.toContain('"><script>x</script>')
  })

  test('isSafeTarget', () => {
    expect(isSafeTarget('/a/')).toBe(true)
    expect(isSafeTarget('https://example.com/')).toBe(true)
    expect(isSafeTarget('//evil.example/')).toBe(false)
    expect(isSafeTarget('data:text/html,x')).toBe(false)
  })
})
