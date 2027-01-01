'use strict'

const { preserveEnrichment } = require('../../src/refreshArtist')
const { parseRfc4180 } = require('../../src/importCsv')

describe('preserveEnrichment (full --scrape)', () => {
  const oldCache = {
    artists: [{
      name: 'Artist Name',
      url: 'https://artist-name.bandcamp.com',
      streamingLinks: { spotify: 'https://open.spotify.com/artist/x' },
      lastfm: { listeners: 1200 },
      albums: [{
        title: 'First Light',
        url: 'https://artist-name.bandcamp.com/album/first-light',
        slug: 'first-light-2',
        upc: '123456789012',
        releaseDate: '2024-03-01',
        streamingLinks: { spotify: 'https://open.spotify.com/album/y' },
        physicalFormats: ['Vinyl']
      }]
    }]
  }

  function freshScrape () {
    return {
      artists: [{
        name: 'Artist Name',
        url: 'https://artist-name.bandcamp.com',
        streamingLinks: undefined,
        albums: [
          { title: 'First Light', url: 'https://artist-name.bandcamp.com/album/first-light', releaseDate: '2024-03-08', streamingLinks: undefined },
          { title: 'Brand New', url: 'https://artist-name.bandcamp.com/album/brand-new' }
        ]
      }]
    }
  }

  test('keeps album and artist enrichment, slug and release date', () => {
    const fresh = freshScrape()
    const stats = preserveEnrichment(oldCache, fresh)
    const artist = fresh.artists[0]
    const album = artist.albums[0]

    expect(stats).toEqual({ artists: 1, albums: 1, retainedAlbums: 0, retainedArtists: 0 })
    expect(artist.streamingLinks.spotify).toBe('https://open.spotify.com/artist/x')
    expect(artist.lastfm).toEqual({ listeners: 1200 })
    expect(album.upc).toBe('123456789012')
    expect(album.slug).toBe('first-light-2')
    expect(album.releaseDate).toBe('2024-03-01')
    expect(album.streamingLinks.spotify).toBe('https://open.spotify.com/album/y')
    expect(artist.albums[1].streamingLinks).toBeUndefined()
  })

  test('fresh Bandcamp packages win over cached physicalFormats', () => {
    const fresh = freshScrape()
    fresh.artists[0].albums[0].raw = { packages: [{ type_name: 'Vinyl LP' }] }
    preserveEnrichment(oldCache, fresh)
    expect(fresh.artists[0].albums[0].physicalFormats).toBeUndefined()
  })

  test('no old cache is a no-op', () => {
    const fresh = freshScrape()
    expect(preserveEnrichment(null, fresh)).toEqual({ artists: 0, albums: 0, retainedAlbums: 0, retainedArtists: 0 })
    expect(fresh.artists[0].albums[0].upc).toBeUndefined()
  })

  test('keeps a cached album the scrape dropped, stamped missingSince (LSG-180)', () => {
    const old = JSON.parse(JSON.stringify(oldCache))
    old.artists[0].albums.push({ title: 'Gone Album', url: 'https://artist-name.bandcamp.com/album/gone', slug: 'gone-album', upc: '999' })
    old.artists[0].albums.push({ title: 'Upcoming One', slug: 'upcoming-one', upcoming: true })
    const fresh = freshScrape()
    const stats = preserveEnrichment(old, fresh, { today: '2027-01-01' })
    const albums = fresh.artists[0].albums
    expect(stats.retainedAlbums).toBe(2)
    const gone = albums.find(a => a.slug === 'gone-album')
    expect(gone.upc).toBe('999')
    expect(gone.missingSince).toBe('2027-01-01')
    expect(albums.find(a => a.slug === 'upcoming-one').missingSince).toBeUndefined()
    expect(albums[0].missingSince).toBeUndefined()
  })

  test('an existing missingSince is kept; a found album loses it', () => {
    const old = JSON.parse(JSON.stringify(oldCache))
    old.artists[0].albums[0].missingSince = '2026-12-01'
    old.artists[0].albums.push({ title: 'Gone', url: 'https://artist-name.bandcamp.com/album/gone', missingSince: '2026-11-01' })
    const fresh = freshScrape()
    preserveEnrichment(old, fresh, { today: '2027-01-01' })
    const albums = fresh.artists[0].albums
    expect(albums[0].missingSince).toBeUndefined()
    expect(albums.find(a => a.title === 'Gone').missingSince).toBe('2026-11-01')
  })

  test('keeps a cached artist the scrape did not return', () => {
    const old = JSON.parse(JSON.stringify(oldCache))
    old.artists.push({
      name: 'Other Artist',
      url: 'https://other.bandcamp.com',
      slug: 'other-artist',
      albums: [{ title: 'Other Album', url: 'https://other.bandcamp.com/album/other', slug: 'other-album' }]
    })
    const fresh = freshScrape()
    const stats = preserveEnrichment(old, fresh, { today: '2027-01-01' })
    expect(stats.retainedArtists).toBe(1)
    const other = fresh.artists.find(a => a.slug === 'other-artist')
    expect(other.albums[0].missingSince).toBe('2027-01-01')
  })

  test('keeps cached artist fields the scrape lacks, the artist slug and a good name', () => {
    const old = JSON.parse(JSON.stringify(oldCache))
    Object.assign(old.artists[0], { slug: 'artist-established', photo: 'photo.jpg', name: 'Artist Name' })
    const fresh = freshScrape()
    fresh.artists[0].name = ''
    fresh.artists[0].slug = 'something-else'
    preserveEnrichment(old, fresh)
    expect(fresh.artists[0].slug).toBe('artist-established')
    expect(fresh.artists[0].photo).toBe('photo.jpg')
  })

  test('two scraped albums never claim the same cached album', () => {
    const fresh = freshScrape()
    fresh.artists[0].albums.push({ title: 'First Light', url: 'https://artist-name.bandcamp.com/album/first-light-deluxe' })
    const stats = preserveEnrichment(oldCache, fresh)
    expect(stats.albums).toBe(1)
    expect(fresh.artists[0].albums.filter(a => a.upc === '123456789012')).toHaveLength(1)
  })
})

describe('parseRfc4180 (catalog CSV)', () => {
  test('quoted commas do not shift columns', () => {
    const rows = parseRfc4180('id,title,upc\n42,"Title, Pt. 2",123\n')
    expect(rows[1]).toEqual(['42', 'Title, Pt. 2', '123'])
  })
})
