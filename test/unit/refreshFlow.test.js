'use strict'

/**
 * End-to-end refresh flow with Bandcamp mocked (LSG-179): single-artist refresh and
 * whole-label refresh write the cache and content/deviations.json; --scrape --full keeps
 * the old overwrite behaviour.
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

const mockAlbumUrl = 'https://band.bandcamp.com/album/album-title'

function mockBcAlbumInfo ({ title = 'Album Title', about = 'About text', tracks = [['One', 200], ['Two', 180]] } = {}) {
  return {
    title,
    artist: 'Artist Name',
    imageUrl: 'https://f4.bcbits.com/img/a111_10.jpg',
    tags: [{ name: 'rock' }],
    tracks: tracks.map(([name, d]) => ({ name, duration: d })),
    raw: {
      id: 42,
      art_id: 111,
      packages: [],
      trackinfo: tracks.map(([t, d]) => ({ title: t, duration: d })),
      current: { id: 42, title, about, credits: 'Credits', art_id: 111 }
    }
  }
}

let mockInfo = mockBcAlbumInfo()

jest.mock('../../src/bandcamp.js', () => ({
  getArtistInfo: jest.fn(async () => ({ name: 'Artist Name', location: 'City', description: 'Bio', coverImage: null, bandLinks: [], albums: [] })),
  getAlbumUrls: jest.fn(async () => [mockAlbumUrl]),
  getAlbumInfo: jest.fn(async () => mockInfo)
}))

jest.mock('../../src/scraper', () => ({
  scrapeLabel: jest.fn(async () => ({
    artists: [{ name: 'Artist Name', url: 'https://band.bandcamp.com', location: 'City', description: 'Bio', albums: [{ url: mockAlbumUrl, ...mockInfo }] }]
  }))
}))

jest.mock('../../src/downloadArtwork', () => ({ downloadArtwork: jest.fn(async () => {}) }))

// refreshArtist waits 1.5 s between Bandcamp calls
jest.setTimeout(30000)

function cachedData () {
  const info = mockBcAlbumInfo()
  return {
    artists: [{
      name: 'Artist Name',
      url: 'https://band.bandcamp.com',
      slug: 'artist-name',
      location: 'City',
      description: 'Bio',
      albums: [{
        url: mockAlbumUrl,
        ...info,
        title: 'Album Title (corrected)',
        slug: 'album-title',
        upc: '123',
        streamingLinks: { spotify: 'https://open.spotify.com/album/x' },
        tracks: info.tracks.map((t, i) => ({ ...t, isrc: `ISRC${i}` }))
      }]
    }]
  }
}

function setup () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-refresh-'))
  const contentDir = path.join(dir, 'content')
  fs.mkdirSync(contentDir)
  const cachePath = path.join(dir, 'cache.json')
  fs.writeFileSync(cachePath, JSON.stringify(cachedData()))
  return { dir, contentDir, cachePath }
}

const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'))

describe('refresh flow (LSG-179)', () => {
  beforeEach(() => { mockInfo = mockBcAlbumInfo() })

  test('single artist: Bandcamp title and about change go to the deviation list, cache keeps ours', async () => {
    const { refreshArtist } = require('../../src/refreshArtist')
    const { contentDir, cachePath } = setup()
    mockInfo = mockBcAlbumInfo({ title: 'Album Title (Deluxe)', about: 'New about text', tracks: [['One', 200], ['Two', 180], ['Three', 150]] })

    await refreshArtist(cachePath, 'Artist Name', { mode: 'refresh', contentDir })

    const album = read(cachePath).artists[0].albums[0]
    expect(album.title).toBe('Album Title (corrected)')
    expect(album.slug).toBe('album-title')
    expect(album.streamingLinks.spotify).toBeTruthy()
    // a track only added on Bandcamp is appended, ISRCs stay
    expect(album.tracks.map(t => t.name)).toEqual(['One', 'Two', 'Three'])
    expect(album.tracks[0].isrc).toBe('ISRC0')

    const dev = read(path.join(contentDir, 'deviations.json'))
    expect(dev.entries.map(e => e.field).sort()).toEqual(['description', 'title'])
    expect(dev.entries.every(e => e.status === 'open' && e.artist === 'artist-name' && e.bcId === '42')).toBe(true)

    // accept the title: field and snapshot move forward, entry leaves the list
    const deviations = require('../../src/deviations')
    const list = deviations.load(contentDir)
    const cache = read(cachePath)
    const sel = deviations.select(list, 'artist-name/42/title')
    const { applied } = deviations.accept(cache, sel)
    expect(applied).toHaveLength(1)
    expect(cache.artists[0].albums[0].title).toBe('Album Title (Deluxe)')
    expect(cache.artists[0].albums[0].raw.current.title).toBe('Album Title (Deluxe)')
  })

  test('single artist, unchanged Bandcamp page: no deviation', async () => {
    const { refreshArtist } = require('../../src/refreshArtist')
    const { contentDir, cachePath } = setup()
    await refreshArtist(cachePath, 'artist-name', { mode: 'refresh', contentDir })
    expect(read(path.join(contentDir, 'deviations.json')).entries).toEqual([])
    expect(read(cachePath).artists[0].albums[0].title).toBe('Album Title (corrected)')
  })

  test('single artist, full mode: Bandcamp tracks overwrite, enrichment and track ISRCs kept', async () => {
    const { refreshArtist } = require('../../src/refreshArtist')
    const { contentDir, cachePath } = setup()
    // same title (a title change would ask, non-interactive keeps ours), new durations
    mockInfo = mockBcAlbumInfo({ title: 'Album Title (corrected)', tracks: [['One', 201], ['Two', 181]] })
    await refreshArtist(cachePath, 'Artist Name', { mode: 'full', contentDir })
    const album = read(cachePath).artists[0].albums[0]
    expect(album.tracks[0].duration).toBe(201)
    expect(album.slug).toBe('album-title')
    expect(album.upc).toBe('123')
    expect(album.tracks[0].isrc).toBe('ISRC0')
    expect(fs.existsSync(path.join(contentDir, 'deviations.json'))).toBe(false)
  })

  test('whole label: refresh records deviations, full mode overwrites', async () => {
    const { scrapeToCache } = require('../../src/generator')
    const a = setup()
    mockInfo = mockBcAlbumInfo({ title: 'Album Title (Deluxe)' })
    await scrapeToCache({ labelUrl: 'https://label.bandcamp.com/', cachePath: a.cachePath, contentDir: a.contentDir, nonInteractive: true })
    expect(read(a.cachePath).artists[0].albums[0].title).toBe('Album Title (corrected)')
    expect(read(path.join(a.contentDir, 'deviations.json')).entries.map(e => e.field)).toEqual(['title'])

    const b = setup()
    await scrapeToCache({ labelUrl: 'https://label.bandcamp.com/', cachePath: b.cachePath, contentDir: b.contentDir, nonInteractive: true, mode: 'full' })
    const album = read(b.cachePath).artists[0].albums[0]
    expect(album.title).toBe('Album Title (Deluxe)')
    expect(album.tracks[0].isrc).toBe('ISRC0')
  })

  test('full mode keeps albums the scrape did not return (LSG-180)', async () => {
    const bandcamp = require('../../src/bandcamp.js')
    const { refreshArtist } = require('../../src/refreshArtist')
    const { contentDir, cachePath } = setup()
    const failedUrl = 'https://band.bandcamp.com/album/failed-page'
    const cache = read(cachePath)
    cache.artists[0].albums.push(
      { url: 'https://band.bandcamp.com/album/taken-down', title: 'Taken Down', slug: 'taken-down', upc: '456' },
      { url: failedUrl, title: 'Failed Page', slug: 'failed-page', upc: '789' }
    )
    fs.writeFileSync(cachePath, JSON.stringify(cache))
    mockInfo = mockBcAlbumInfo({ title: 'Album Title (corrected)' })
    bandcamp.getAlbumUrls.mockImplementationOnce(async () => [mockAlbumUrl, failedUrl])
    bandcamp.getAlbumInfo.mockImplementationOnce(async () => mockInfo).mockImplementationOnce(async () => null)

    await refreshArtist(cachePath, 'Artist Name', { mode: 'full', contentDir })
    const albums = read(cachePath).artists[0].albums
    expect(albums.map(a => a.slug).sort()).toEqual(['album-title', 'failed-page', 'taken-down'])
    expect(albums.find(a => a.slug === 'taken-down').missingSince).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(albums.find(a => a.slug === 'failed-page').missingSince).toBeUndefined()
    expect(albums.find(a => a.slug === 'album-title').missingSince).toBeUndefined()
  })

  test('whole label, full mode keeps a dropped album and a dropped artist (LSG-180)', async () => {
    const { scrapeToCache } = require('../../src/generator')
    const { cachePath, contentDir } = setup()
    const cache = read(cachePath)
    cache.artists[0].albums.push({ url: 'https://band.bandcamp.com/album/taken-down', title: 'Taken Down', slug: 'taken-down' })
    cache.artists.push({ name: 'Other Artist', url: 'https://other.bandcamp.com', slug: 'other-artist', albums: [{ url: 'https://other.bandcamp.com/album/x', title: 'X', slug: 'x' }] })
    fs.writeFileSync(cachePath, JSON.stringify(cache))
    await scrapeToCache({ labelUrl: 'https://label.bandcamp.com/', cachePath, contentDir, nonInteractive: true, mode: 'full' })
    const out = read(cachePath)
    expect(out.artists.map(a => a.slug)).toEqual(['artist-name', 'other-artist'])
    expect(out.artists[0].albums.find(a => a.slug === 'taken-down').missingSince).toBeTruthy()
    expect(out.artists[1].albums[0].missingSince).toBeTruthy()
  })

  test('band account split into two artists: --artist takes only its own releases (LSG-182)', async () => {
    const bandcamp = require('../../src/bandcamp.js')
    const { refreshArtist } = require('../../src/refreshArtist')
    const { contentDir, cachePath } = setup()
    const otherUrl = 'https://band.bandcamp.com/album/other-release'
    const cache = read(cachePath)
    const otherInfo = { ...mockBcAlbumInfo({ title: 'Other Release' }), artist: 'Other Band' }
    otherInfo.raw = { ...otherInfo.raw, id: 77, current: { ...otherInfo.raw.current, id: 77 } }
    cache.artists.push({ name: 'Other Band', url: 'https://band.bandcamp.com', slug: 'other-band', description: 'Other bio', albums: [{ url: otherUrl, slug: 'other-release', upc: '777', ...otherInfo }] })
    fs.writeFileSync(cachePath, JSON.stringify(cache))
    mockInfo = mockBcAlbumInfo({ title: 'Album Title (corrected)' })
    const byUrl = async (u) => (u === otherUrl ? otherInfo : mockInfo)
    bandcamp.getAlbumUrls.mockImplementation(async () => [mockAlbumUrl, otherUrl])
    bandcamp.getAlbumInfo.mockImplementation(byUrl)
    try {
      for (const mode of ['refresh', 'full']) {
        await refreshArtist(cachePath, 'Other Band', { mode, contentDir })
        const out = read(cachePath)
        expect(out.artists.map(a => a.slug)).toEqual(['artist-name', 'other-band'])
        const other = out.artists[1]
        expect(other.name).toBe('Other Band')
        expect(other.description).toBe('Other bio')
        expect(other.albums.map(a => a.slug)).toEqual(['other-release'])
        expect(other.albums[0].upc).toBe('777')
        // the first artist is untouched
        expect(out.artists[0].albums.map(a => a.slug)).toEqual(['album-title'])
        expect(out.artists[0].albums[0].upc).toBe('123')
      }
      const dev = read(path.join(contentDir, 'deviations.json'))
      expect(dev.entries.filter(e => e.status === 'open')).toEqual([])
    } finally {
      bandcamp.getAlbumUrls.mockImplementation(async () => [mockAlbumUrl])
      bandcamp.getAlbumInfo.mockImplementation(async () => mockInfo)
    }
  })
})
