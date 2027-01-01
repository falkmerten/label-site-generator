'use strict'

const { refreshAlbum, refreshArtistData, refreshCache } = require('../../src/refreshMerge')
const deviations = require('../../src/deviations')

const track = (title, duration, extra = {}) => ({ title, duration, track_num: 1, ...extra })

function bcAlbum ({ title = 'Album', about = 'About text', credits = 'Credits', art = 111, tracks = [['One', 200], ['Two', 180]], packages = [], tags = ['rock'], url = 'https://band.bandcamp.com/album/album', id = 42 } = {}) {
  return {
    url,
    title,
    imageUrl: `https://f4.bcbits.com/img/a${art}_10.jpg`,
    tags: tags.map(name => ({ name })),
    tracks: tracks.map(([name, d]) => ({ name, duration: d, url: `/track/${name.toLowerCase()}` })),
    raw: {
      id,
      art_id: art,
      packages,
      trackinfo: tracks.map(([t, d]) => track(t, d)),
      current: { id, title, about, credits, art_id: art }
    },
    bcId: String(id)
  }
}

/** A cache entry as it looks after an earlier scrape + enrich + edits. */
function cached (over = {}) {
  const a = bcAlbum()
  return {
    ...a,
    slug: 'album',
    releaseDate: '2024-01-01T00:00:00.000Z',
    upc: '123',
    streamingLinks: { spotify: 'x' },
    tracks: a.tracks.map((t, i) => ({ ...t, isrc: `ISRC${i}` })),
    ...over
  }
}

describe('refreshAlbum', () => {
  test('unchanged Bandcamp page: no deviation, cache entry kept', () => {
    const existing = cached()
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum())
    expect(d).toEqual([])
    expect(album.tracks.map(t => t.isrc)).toEqual(['ISRC0', 'ISRC1'])
    expect(album.slug).toBe('album')
    expect(album.streamingLinks).toEqual({ spotify: 'x' })
  })

  test('private pre-release track links are replaced by the public ones, no deviation', () => {
    const base = cached()
    const existing = { ...base, tracks: base.tracks.map((t) => ({ ...t, url: `https://bandcamp.com/private/AB12CD34${t.url}` })) }
    const scraped = bcAlbum()
    scraped.tracks = scraped.tracks.map((t) => ({ ...t, url: `https://band.bandcamp.com${t.url}` }))
    const { album, deviations: d } = refreshAlbum(existing, scraped)
    expect(d).toEqual([])
    expect(album.tracks.map(t => t.url)).toEqual(['https://band.bandcamp.com/track/one', 'https://band.bandcamp.com/track/two'])
    expect(album.tracks.map(t => t.isrc)).toEqual(['ISRC0', 'ISRC1'])
  })

  test('a corrected cache title (Spotify spelling) is no deviation while Bandcamp stays the same', () => {
    const existing = cached({ title: 'Album (Remastered)' })
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum())
    expect(d).toEqual([])
    expect(album.title).toBe('Album (Remastered)')
  })

  test('Bandcamp changed title and about: deviations, cache keeps its values', () => {
    const existing = cached({ title: 'Album' })
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum({ title: 'Album (Deluxe)', about: 'New text' }))
    expect(d.map(x => x.field).sort()).toEqual(['description', 'title'])
    expect(album.title).toBe('Album')
    expect(album.raw.current.about).toBe('About text')
    expect(d.find(x => x.field === 'title')).toMatchObject({ cached: 'Album', bandcamp: 'Album (Deluxe)' })
  })

  test('an empty snapshot field is filled, an empty Bandcamp field never wipes', () => {
    const existing = cached()
    existing.raw.current.credits = ''
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum({ about: '' }))
    expect(album.raw.current.credits).toBe('Credits')
    expect(album.raw.current.about).toBe('About text')
    expect(d).toEqual([])
  })

  test('tracks only added on Bandcamp: appended, track data kept, no deviation', () => {
    const existing = cached()
    const { album, deviations: d, notes } = refreshAlbum(existing, bcAlbum({ tracks: [['One', 200], ['Two', 180], ['Bonus', 90]] }))
    expect(d).toEqual([])
    expect(album.tracks.map(t => t.name)).toEqual(['One', 'Two', 'Bonus'])
    expect(album.tracks[0].isrc).toBe('ISRC0')
    expect(album.raw.trackinfo).toHaveLength(3)
    expect(notes.join()).toMatch(/tracks added/)
  })

  test('a renamed or removed track is a deviation, the cached tracks stay', () => {
    const existing = cached()
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum({ tracks: [['One (Edit)', 200]] }))
    expect(d).toHaveLength(1)
    expect(d[0]).toMatchObject({ field: 'tracks', cached: ['One (3:20)', 'Two (3:00)'], bandcamp: ['One (Edit) (3:20)'] })
    expect(album.tracks.map(t => t.name)).toEqual(['One', 'Two'])
  })

  test('Spotify-only tracks in the cache are no deviation (only the Bandcamp snapshot counts)', () => {
    const existing = cached()
    existing.tracks.push({ name: 'Hidden', source: 'spotify', isrc: 'X' })
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum())
    expect(d).toEqual([])
    expect(album.tracks.map(t => t.name)).toEqual(['One', 'Two', 'Hidden'])
  })

  test('upcoming release going live: Bandcamp fields taken over, slug and enrichment kept', () => {
    const existing = { title: 'Album', slug: 'album', upcoming: true, privateUrl: 'p', presaveUrl: 'ps', releaseDate: '2026-12-01T00:00:00.000Z' }
    const { album, deviations: d } = refreshAlbum(existing, bcAlbum({ title: 'Album' }))
    expect(d).toEqual([])
    expect(album.upcoming).toBeUndefined()
    expect(album.privateUrl).toBeUndefined()
    expect(album.slug).toBe('album')
    expect(album.presaveUrl).toBe('ps')
    expect(album.raw.current.title).toBe('Album')
  })

  test('new packages are a deviation; artwork change too', () => {
    const existing = cached()
    const { deviations: d } = refreshAlbum(existing, bcAlbum({ art: 222, packages: [{ type_name: 'Vinyl LP', title: 'Black vinyl' }] }))
    expect(d.map(x => x.field).sort()).toEqual(['artwork'])
    // packages were empty in the snapshot: filled, not reported
    const r2 = refreshAlbum(existing, bcAlbum({ packages: [{ type_name: 'Vinyl LP', title: 'Black vinyl' }] }))
    expect(r2.album.raw.packages).toHaveLength(1)
  })
})

describe('refreshArtistData', () => {
  test('new release added, missing release retained with missingSince, listed one without', () => {
    const gone = cached({ title: 'Gone', slug: 'gone', bcId: '7', url: 'https://band.bandcamp.com/album/gone' })
    gone.raw = { ...gone.raw, id: 7, current: { ...gone.raw.current, id: 7, title: 'Gone' } }
    const flaky = cached({ title: 'Flaky', slug: 'flaky', bcId: '8', url: 'https://band.bandcamp.com/album/flaky' })
    flaky.raw = { ...flaky.raw, id: 8, current: { ...flaky.raw.current, id: 8, title: 'Flaky' } }
    const artist = { name: 'Band', slug: 'band', albums: [cached(), gone, flaky] }
    const fresh = bcAlbum({ title: 'Newest', id: 99, url: 'https://band.bandcamp.com/album/newest' })
    const r = refreshArtistData(artist, { name: 'Band', albums: [bcAlbum(), fresh] }, { today: '2026-11-19', listedUrls: new Set([flaky.url]) })
    expect(r.added.map(a => a.title)).toEqual(['Newest'])
    expect(r.artist.albums.find(a => a.slug === 'gone').missingSince).toBe('2026-11-19')
    expect(r.artist.albums.find(a => a.slug === 'flaky').missingSince).toBeUndefined()
    expect(r.artist.albums).toHaveLength(4)
  })

  test('artist bio change on Bandcamp is a deviation, empty location is filled', () => {
    const artist = { name: 'Band', slug: 'band', description: 'Old bio', albums: [] }
    const r = refreshArtistData(artist, { name: 'Band', description: 'New bio', location: 'Oslo', albums: [] })
    expect(r.artist.description).toBe('Old bio')
    expect(r.artist.location).toBe('Oslo')
    expect(r.deviations).toHaveLength(1)
    expect(r.deviations[0]).toMatchObject({ field: 'artist.description', bandcamp: 'New bio' })
  })

  test('changed band links on Bandcamp are a deviation; same links in another order are not', () => {
    const links = [{ name: 'old.example', url: 'https://old.example/' }, { name: 'Facebook', url: 'https://facebook.com/band' }]
    const artist = { name: 'Band', slug: 'band', bandLinks: links, albums: [] }
    const same = refreshArtistData(artist, { name: 'Band', bandLinks: [links[1], { name: 'x', url: 'http://old.example' }], albums: [] })
    expect(same.deviations).toHaveLength(0)
    const fresh = [{ name: 'new.example', url: 'https://new.example/' }, links[1]]
    const r = refreshArtistData(artist, { name: 'Band', bandLinks: fresh, albums: [] })
    expect(r.artist.bandLinks).toBe(links)
    expect(r.deviations).toHaveLength(1)
    expect(r.deviations[0]).toMatchObject({ field: 'artist.bandLinks', payload: { bandLinks: fresh } })
  })
})

describe('refreshCache', () => {
  test('keeps artists the scrape did not return and adds new ones', () => {
    const old = { artists: [{ name: 'Band', slug: 'band', url: 'u1', albums: [cached()] }, { name: 'Other', slug: 'other', url: 'u2', albums: [] }] }
    const fresh = { artists: [{ name: 'Band', url: 'u1', albums: [bcAlbum({ title: 'Changed' })] }, { name: 'Newcomer', url: 'u3', albums: [] }] }
    const r = refreshCache(old, fresh)
    expect(r.cache.artists.map(a => a.name).sort()).toEqual(['Band', 'Newcomer', 'Other'])
    expect(r.artists).toEqual(['band'])
    expect(r.deviations.map(d => d.field)).toEqual(['title'])
  })
})

describe('deviations list', () => {
  const det = (over = {}) => ({ artist: 'band', release: 'album', title: 'Album', bcId: '42', field: 'title', cached: 'Album', bandcamp: 'Album (Deluxe)', payload: { title: 'Album (Deluxe)', raw: { current: { title: 'Album (Deluxe)' } } }, ...over })

  test('merge: new, kept, dismissal held for the same value, reopened for a new one, resolved removed', () => {
    let list = { entries: [] }
    let m = deviations.merge(list, [det()], ['band'], '2026-11-19')
    expect(m.opened).toBe(1)
    list = deviations.settle(m.list, m.list.entries, 'dismissed')
    m = deviations.merge(list, [det()], ['band'], '2026-11-20')
    expect(m.list.entries[0].status).toBe('dismissed')
    expect(m.list.entries[0].firstSeen).toBe('2026-11-19')
    m = deviations.merge(m.list, [det({ bandcamp: 'Album (Super Deluxe)' })], ['band'], '2026-11-21')
    expect(m.list.entries[0].status).toBe('open')
    m = deviations.merge(m.list, [], ['band'], '2026-11-22')
    expect(m.resolved).toBe(1)
    expect(m.list.entries).toEqual([])
  })

  test('merge leaves entries of artists outside the run alone', () => {
    const list = { entries: [{ id: 'other/1/title', artist: 'other', status: 'open' }] }
    const m = deviations.merge(list, [], ['band'])
    expect(m.list.entries).toHaveLength(1)
  })

  test('select by id prefix and accept writes field + snapshot', () => {
    const cache = { artists: [{ name: 'Band', slug: 'band', albums: [cached({ physicalFormats: ['CD'] })] }] }
    const list = deviations.merge({ entries: [] }, [det(), det({ field: 'packages', cached: [], bandcamp: ['Vinyl LP: Black'], payload: { raw: { packages: [{ type_name: 'Vinyl LP', title: 'Black' }] } } })], ['band']).list
    expect(deviations.select(list, 'band/42/').length).toBe(2)
    const { applied } = deviations.accept(cache, deviations.select(list, 'all'))
    expect(applied).toHaveLength(2)
    const album = cache.artists[0].albums[0]
    expect(album.title).toBe('Album (Deluxe)')
    expect(album.raw.current.title).toBe('Album (Deluxe)')
    expect(album.raw.packages).toHaveLength(1)
    expect(album.physicalFormats).toBeUndefined()
    // after accepting, the next refresh sees no deviation
    const again = refreshAlbum(album, bcAlbum({ title: 'Album (Deluxe)', packages: [{ type_name: 'Vinyl LP', title: 'Black' }] }))
    expect(again.deviations).toEqual([])
  })
})
