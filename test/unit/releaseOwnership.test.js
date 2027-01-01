'use strict'

/**
 * Release ownership (LSG-182) and artist matching for band accounts split into
 * several artists that share one Bandcamp URL.
 */

const { isPrimaryArtist, splitByPrimaryArtist, ownsRelease } = require('../../src/releaseOwnership')
const { matchArtist } = require('../../src/matchArtist')

const BAND = { id: 'band00000000000000000a', name: 'Artist Name' }
const OTHER = { id: 'other0000000000000000b', name: 'Other Band' }

describe('isPrimaryArtist / splitByPrimaryArtist', () => {
  test('own release: artist listed first', () => {
    expect(isPrimaryArtist([BAND], { id: BAND.id })).toBe(true)
    expect(isPrimaryArtist([BAND, OTHER], { id: BAND.id })).toBe(true)
  })

  test('remix single of another band: artist only second', () => {
    expect(isPrimaryArtist([OTHER, BAND], { id: BAND.id })).toBe(false)
  })

  test('name compare when the source has no ids', () => {
    expect(isPrimaryArtist([{ name: 'Other Band' }, { name: 'Artist Name' }], { name: 'Artist Name' })).toBe(false)
    expect(isPrimaryArtist([{ name: 'ARTÍSTA' }], { name: 'Artista' })).toBe(true)
  })

  test('no artist list: nothing to decide, keep', () => {
    expect(isPrimaryArtist(undefined, { id: BAND.id })).toBe(true)
    expect(isPrimaryArtist([], { id: BAND.id })).toBe(true)
  })

  test('split keeps own releases and drops foreign ones', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {})
    const items = [
      { name: 'Album Title', artists: [BAND] },
      { name: 'Song (Remix)', artists: [OTHER, BAND] },
      { name: 'Streaming Only Single', artists: [BAND] }
    ]
    const { own, foreign } = splitByPrimaryArtist(items, { id: BAND.id }, 'Spotify')
    expect(own.map(i => i.name)).toEqual(['Album Title', 'Streaming Only Single'])
    expect(foreign.map(i => i.name)).toEqual(['Song (Remix)'])
    expect(log).toHaveBeenCalledWith(expect.stringContaining('Song (Remix)'))
    log.mockRestore()
  })
})

describe('ownsRelease (Bandcamp artist field)', () => {
  test('own, featuring and compilation releases belong to the artist', () => {
    expect(ownsRelease('Artist Name', 'Artist Name')).toBe(true)
    expect(ownsRelease('Artist Name feat. Guest', 'Artist Name')).toBe(true)
    expect(ownsRelease('Various Artists', 'Artist Name')).toBe(true)
    expect(ownsRelease('', 'Artist Name')).toBe(true)
  })
  test('another band on the same page does not', () => {
    expect(ownsRelease('Other Band', 'Artist Name')).toBe(false)
  })
  test('split account: compilations only for the compilation group', () => {
    expect(ownsRelease('Various Artists', 'Artist Name', { compilations: false })).toBe(false)
    expect(ownsRelease('various', 'Various', { compilations: false })).toBe(true)
    expect(ownsRelease('Artist Name', 'Artist Name', { compilations: false })).toBe(true)
  })
})

describe('matchArtist', () => {
  const url = 'https://account.bandcamp.com'
  const cached = [
    { name: 'Artist Name', url, slug: 'artist-name' },
    { name: 'Other Band', url: url + '/', slug: 'other-band' },
    { name: 'Solo Act', url: 'https://solo.bandcamp.com', slug: 'solo-act' }
  ]

  test('shared URL: the name decides, whatever the order', () => {
    expect(matchArtist(cached, { name: 'Other Band', url })).toBe(cached[1])
    expect(matchArtist([cached[1]], { name: 'Artist Name', url }, cached)).toBeNull()
  })

  test('shared URL and unknown name: new artist', () => {
    expect(matchArtist(cached, { name: 'New Band', url })).toBeNull()
  })

  test('own URL: URL wins even after a rename', () => {
    expect(matchArtist(cached, { name: 'Solo Act Renamed', url: 'https://solo.bandcamp.com/' })).toBe(cached[2])
  })

  test('no URL: by name', () => {
    expect(matchArtist(cached, { name: 'SOLO ACT' })).toBe(cached[2])
  })
})
