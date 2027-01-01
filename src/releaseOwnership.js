'use strict'

/**
 * Release ownership guard (LSG-182, ported from Pro): a release belongs to an artist's
 * catalogue only when the artist is its main (first-listed) artist. Streaming services list
 * an artist on releases they only remixed or guested on, and a Bandcamp band page can list
 * releases of another band; those belong to the other artist.
 *
 * Every source that adds releases to an artist must use it: Spotify artist albums
 * (`splitByPrimaryArtist`), Bandcamp band pages (`ownsRelease`), later Apple Music and
 * SoundCloud. Spotify-only releases of the artist stay possible.
 *
 * @module src/releaseOwnership
 */

const { normKey } = require('./normKey')

/**
 * Is the artist the primary artist of a release?
 * @param {Array<{id?: string, name?: string}>|undefined} artists - credited artists in source order
 * @param {{ id?: string, name?: string }} artist - the artist whose catalogue is being built
 * @returns {boolean} true when the first credited artist is this artist; true when the source
 *   gives no artist list (nothing to decide on)
 */
function isPrimaryArtist (artists, artist) {
  if (!Array.isArray(artists) || artists.length === 0) return true
  const first = artists[0] || {}
  if (artist.id && first.id) return first.id === artist.id
  if (artist.name && first.name) return normKey(first.name) === normKey(artist.name)
  return true
}

/**
 * Split source items into own and foreign releases and log the foreign ones.
 * @param {Array} items - release items with an `artists` array (Spotify album objects)
 * @param {{ id?: string, name?: string }} artist
 * @param {string} [sourceLabel] - for the log line
 * @returns {{ own: Array, foreign: Array }}
 */
function splitByPrimaryArtist (items, artist, sourceLabel = 'source') {
  const own = []
  const foreign = []
  for (const item of items || []) {
    if (isPrimaryArtist(item && item.artists, artist)) own.push(item)
    else foreign.push(item)
  }
  for (const f of foreign) {
    const main = f.artists && f.artists[0] && f.artists[0].name
    console.log(`    – Skipped (${sourceLabel}, main artist ${main}): "${f.name || f.title}"`)
  }
  return { own, foreign }
}

/**
 * Does a release from an artist's Bandcamp page belong to the artist? Yes when Bandcamp gives
 * no artist, names the artist first ("Band", "Band & Guest", "Band feat. X") or calls it a
 * compilation ("Various Artists"). On a page the artist only shares (a band account split
 * into several artists) compilations belong to the compilation group, not to every artist:
 * pass `{ compilations: false }`.
 * @param {string} bcArtist - the release's Bandcamp artist field
 * @param {string} artistName
 * @param {{ compilations?: boolean }} [opts]
 * @returns {boolean}
 */
function ownsRelease (bcArtist, artistName, opts = {}) {
  const a = normKey(bcArtist)
  if (!a) return true
  if (a === 'variousartists' || a === 'various') return opts.compilations !== false || a.startsWith(normKey(artistName) || '\u0000')
  const n = normKey(artistName)
  return !n || a.startsWith(n)
}

module.exports = { isPrimaryArtist, splitByPrimaryArtist, ownsRelease }
