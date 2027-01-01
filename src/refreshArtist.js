'use strict'

const bandcamp = require('./bandcamp.js')
const { readCache, writeCache } = require('./cache')
const { toSlug, assignSlugs, bcIdOf } = require('./slugs')
const readline = require('readline')
const { mergeTracks } = require('./mergeTracks')
const { sameKey } = require('./normKey')
const { ownsRelease } = require('./releaseOwnership')
const { matchArtist, normUrl } = require('./matchArtist')

const DELAY_MS = 1500

function delay (ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * All album-level enrichment fields that must be preserved during re-scrape.
 * NOTE: soundchartsUuid and soundchartsEnriched are retained for legacy cache data
 * preservation only — they are not actively enriched in the GPL version.
 */
const ALBUM_ENRICHMENT_FIELDS = [
  'streamingLinks', 'upc', 'discogsUrl', 'discogsChecked', 'enrichmentChecked', 'discogsSellUrl',
  'discogsSellUrlVinyl', 'discogsSellUrlCd', 'discogsSellUrlCassette',
  'physicalFormats', 'catalogNumber', 'labelName', 'labelUrl', 'labelUrls',
  'videos', 'soundchartsUuid', 'soundchartsEnriched', 'spotifyLabel',
  'distributor', 'copyright', 'discogsLabel', 'discogsLabelUrls', 'presaveUrl'
  // NOTE: description, releaseDate, slug are NOT enrichment fields — they come
  // from Bandcamp scrape and should be updated when the artist page changes.
  // Discogs notes are stored in raw, not in description directly.
]

/**
 * All artist-level enrichment fields that must be preserved during re-scrape.
 * NOTE: soundchartsUuid is retained for legacy cache data preservation only —
 * it is not actively enriched in the GPL version.
 */
const ARTIST_ENRICHMENT_FIELDS = [
  'streamingLinks', 'socialLinks', 'discoveryLinks', 'eventLinks',
  'events', 'soundchartsUuid', 'lastfm'
]

/**
 * Copies enrichment data from a cached album onto a freshly scraped one.
 * Also keeps the cached releaseDate (enrichment dates win over Bandcamp) and
 * slug (so page URLs stay stable, e.g. upcoming → live).
 * @param {object} existing - album from the old cache
 * @param {object} album - freshly scraped album (mutated)
 */
function preserveAlbumEnrichment (existing, album) {
  for (const field of ALBUM_ENRICHMENT_FIELDS) {
    if (existing[field] !== undefined && existing[field] !== null) {
      album[field] = existing[field]
    }
  }
  // Fresh raw.packages from Bandcamp: let the merger re-derive physicalFormats
  // instead of keeping stale data (upcoming → pre-sale transition).
  if (album.raw && album.raw.packages && album.raw.packages.length > 0) {
    delete album.physicalFormats
  }
  // Track-level data (ISRC, credits, lyrics) and Spotify-only tracks survive
  album.tracks = mergeTracks(album.tracks, existing.tracks)
  if (existing.releaseDate) album.releaseDate = existing.releaseDate
  if (existing.slug) album.slug = existing.slug
}

/**
 * Finds the cached version of a freshly scraped album (ported from v6, LSGPRO-58).
 * Order: Bandcamp release id → URL → UPC → slug/title → title of an entry
 * without URL (upcoming → live). The id survives Bandcamp URL and title changes.
 * @param {Array} oldAlbums - albums from the cache
 * @param {object} album - freshly scraped album
 * @returns {object|null}
 */
function findExistingAlbum (oldAlbums, album) {
  if (!Array.isArray(oldAlbums) || !album) return null
  const normTitle = (s) => (s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const upcOf = (a) => a.upc || (a.raw && a.raw.current && a.raw.current.upc) || ''

  const id = bcIdOf(album)
  if (id) {
    const byId = oldAlbums.find(a => bcIdOf(a) === id)
    if (byId) return byId
  }
  if (album.url) {
    const byUrl = oldAlbums.find(a => a.url === album.url)
    if (byUrl) return byUrl
  }
  const upc = upcOf(album)
  if (upc) {
    const byUpc = oldAlbums.find(a => upcOf(a) === upc)
    if (byUpc) return byUpc
  }
  const slug = album.title ? toSlug(album.title) : null
  if (slug) {
    const bySlug = oldAlbums.find(a => a.slug === slug || toSlug(a.title || '') === slug)
    if (bySlug) return bySlug
  }
  return oldAlbums.find(a => !a.url && normTitle(a.title) === normTitle(album.title)) || null
}

/**
 * Keeps a cached album the fresh scrape did not return. An album with a
 * Bandcamp URL is stamped `missingSince` on its first absence, so `--cleanup`
 * can list it as a removal candidate; entries without a URL (upcoming,
 * Spotify-only) are kept as they are. A later scrape that finds the album
 * again builds a fresh entry without the marker.
 * @param {object} cached - album from the old cache
 * @param {string} today - YYYY-MM-DD
 * @param {boolean} [failed] - its page was listed but failed to load (outage, no marker)
 * @returns {object} retained copy
 */
function retainMissingAlbum (cached, today, failed = false) {
  const retained = { ...cached }
  if (failed) delete retained.missingSince
  else if (retained.url && !retained.missingSince) retained.missingSince = today
  return retained
}

/**
 * Carries enrichment data from the old cache over to a full re-scrape, so
 * `--scrape --full` refreshes Bandcamp data without wiping streaming links, UPCs,
 * Discogs/Last.fm data or established slugs (ported from Pro's mergeEnrichment, LSG-180).
 * Artists match by Bandcamp URL, then by name; albums by findExistingAlbum.
 * Cached albums and artists the scrape did not return are kept (a transient Bandcamp
 * outage must not drop releases); albums are stamped `missingSince` (see retainMissingAlbum).
 * @param {object|null} oldData - previous cache contents
 * @param {object} newData - freshly scraped data (mutated)
 * @param {{ today?: string }} [opts]
 * @returns {{ artists: number, albums: number, retainedAlbums: number, retainedArtists: number }}
 */
function preserveEnrichment (oldData, newData, opts = {}) {
  const stats = { artists: 0, albums: 0, retainedAlbums: 0, retainedArtists: 0 }
  if (!oldData || !Array.isArray(oldData.artists) || !newData || !Array.isArray(newData.artists)) return stats
  const today = opts.today || new Date().toISOString().slice(0, 10)
  const matchedArtists = new Set()

  for (const artist of newData.artists) {
    const old = matchArtist(oldData.artists.filter(a => !matchedArtists.has(a)), artist, oldData.artists)
    if (!old) continue
    matchedArtists.add(old)
    stats.artists++

    // Never replace a good cached name with an empty scrape result
    if (!(artist.name && String(artist.name).trim()) && old.name) artist.name = old.name
    // Every cached artist field the scrape does not deliver (enrichment, photo, …) is kept
    for (const [field, value] of Object.entries(old)) {
      if (field === 'albums') continue
      if (value !== undefined && value !== null && (artist[field] === undefined || artist[field] === null)) {
        artist[field] = value
      }
    }
    // The established artist slug is a public URL and stays frozen
    if (old.slug) artist.slug = old.slug

    const oldAlbums = old.albums || []
    const matched = new Set()
    for (const album of artist.albums || []) {
      const existing = findExistingAlbum(oldAlbums.filter(a => !matched.has(a)), album)
      if (!existing) continue
      matched.add(existing)
      preserveAlbumEnrichment(existing, album)
      stats.albums++
    }
    for (const cached of oldAlbums) {
      if (matched.has(cached)) continue
      artist.albums = artist.albums || []
      artist.albums.push(retainMissingAlbum(cached, today))
      stats.retainedAlbums++
    }
  }

  // Artists entirely absent from the scrape are kept, their Bandcamp albums stamped
  for (const old of oldData.artists) {
    if (matchedArtists.has(old)) continue
    newData.artists.push({ ...old, albums: (old.albums || []).map(a => retainMissingAlbum(a, today)) })
    stats.retainedArtists++
  }
  return stats
}

/**
 * Computes the Levenshtein distance between two strings.
 * Returns a ratio between 0 (identical) and 1 (completely different).
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
function levenshteinRatio (a, b) {
  if (!a && !b) return 0
  if (!a || !b) return 1
  const la = a.length
  const lb = b.length
  if (la === 0 && lb === 0) return 0
  if (la === 0 || lb === 0) return 1

  const matrix = Array.from({ length: la + 1 }, (_, i) => {
    const row = new Array(lb + 1)
    row[0] = i
    return row
  })
  for (let j = 0; j <= lb; j++) matrix[0][j] = j

  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      )
    }
  }

  const distance = matrix[la][lb]
  return distance / Math.max(la, lb)
}

/**
 * Detects significant conflicts between cached and scraped artist data.
 * @param {object} cachedArtist
 * @param {Array} scrapedAlbums - newly scraped albums
 * @returns {Array} conflicts - array of { albumUrl, field, oldValue, newValue }
 */
function detectConflicts (cachedArtist, scrapedAlbums) {
  const conflicts = []
  const cachedAlbums = cachedArtist.albums || []

  for (const scraped of scrapedAlbums) {
    const cached = cachedAlbums.find(a => a.url === scraped.url)
    if (!cached) continue

    // Title change (case-insensitive)
    const cachedTitle = (cached.title || '').trim()
    const scrapedTitle = (scraped.title || '').trim()
    if (cachedTitle.toLowerCase() !== scrapedTitle.toLowerCase() && cachedTitle && scrapedTitle) {
      conflicts.push({
        albumUrl: scraped.url,
        field: 'title',
        oldValue: cachedTitle,
        newValue: scrapedTitle
      })
    }

    // Track count differs by more than 1
    const cachedTrackCount = (cached.tracks || []).length
    const scrapedTrackCount = (scraped.tracks || []).length
    if (Math.abs(cachedTrackCount - scrapedTrackCount) > 1) {
      conflicts.push({
        albumUrl: scraped.url,
        field: 'trackCount',
        oldValue: String(cachedTrackCount),
        newValue: String(scrapedTrackCount)
      })
    }

    // Description changed by more than 20%
    const cachedDesc = cached.description || (cached.raw && cached.raw.current && cached.raw.current.about) || ''
    const scrapedDesc = (scraped.raw && scraped.raw.current && scraped.raw.current.about) || ''
    if (cachedDesc && scrapedDesc) {
      const ratio = levenshteinRatio(cachedDesc, scrapedDesc)
      if (ratio > 0.2) {
        conflicts.push({
          albumUrl: scraped.url,
          field: 'description',
          oldValue: cachedDesc.slice(0, 80) + (cachedDesc.length > 80 ? '...' : ''),
          newValue: scrapedDesc.slice(0, 80) + (scrapedDesc.length > 80 ? '...' : '')
        })
      }
    }
  }

  return conflicts
}

/**
 * Prompts the user to resolve conflicts. In non-interactive mode, defaults to 'keep cached'.
 * @param {Array} conflicts
 * @returns {Promise<string>} 'keep-cached' | 'overwrite'
 */
async function promptConflictResolution (conflicts) {
  // Display conflict summary
  console.log(`\n  ⚠ ${conflicts.length} conflict(s) detected:`)
  for (const c of conflicts) {
    console.log(`    ${c.field} @ ${c.albumUrl}`)
    console.log(`      cached:  ${c.oldValue}`)
    console.log(`      scraped: ${c.newValue}`)
  }

  // Non-interactive mode: default to keep cached
  const isInteractive = process.stdin.isTTY && !process.env.CI
  if (!isInteractive) {
    console.log('  → Non-interactive mode: keeping cached data (default)')
    return 'keep-cached'
  }

  // Interactive prompt
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(resolve => {
    rl.question('\n  Choose: (k)eep cached data [default] / (o)verwrite with scraped data? ', answer => {
      rl.close()
      const choice = (answer || '').trim().toLowerCase()
      if (choice === 'o' || choice === 'overwrite') {
        resolve('overwrite')
      } else {
        resolve('keep-cached')
      }
    })
  })
}

/**
 * Scrapes a single artist and updates the cache in place. Matches by artist name or slug.
 *
 * mode 'refresh' (default, `--scrape`, LSG-179): Bandcamp only adds - new releases,
 *   empty fields, appended tracks; every other Bandcamp change goes to content/deviations.json
 *   (src/refreshMerge.js, src/deviations.js).
 * mode 'full' (`--scrape --full`): the old re-scrape - Bandcamp gives title, tracks, tags,
 *   image and raw; enrichment fields, slug and date are preserved.
 * Either way albums that disappear from Bandcamp are retained.
 *
 * @param {string} cachePath
 * @param {string} artistFilter - artist name or slug to match
 * @param {{ mode?: 'refresh'|'full', contentDir?: string }} [opts]
 */
async function refreshArtist (cachePath, artistFilter, opts = {}) {
  const mode = opts.mode || 'refresh'
  const data = await readCache(cachePath)
  if (!data) {
    console.error('[refresh-artist] No cache found — run without flags first.')
    return
  }

  const normalise = s => s.toLowerCase().replace(/[^a-z0-9]/g, '')
  const filterNorm = normalise(artistFilter)

  const artist = data.artists.find(a =>
    normalise(a.name) === filterNorm || toSlug(a.name) === artistFilter.toLowerCase()
  )

  if (!artist) {
    console.error(`[refresh-artist] Artist not found: "${artistFilter}"`)
    console.log('Available artists:', data.artists.map(a => a.name).join(', '))
    return
  }

  console.log(`Re-scraping ${artist.name} (${artist.url})...`)

  let artistInfo
  try {
    await delay(DELAY_MS)
    artistInfo = await bandcamp.getArtistInfo(artist.url)
  } catch (err) {
    console.error(`  Error fetching artist info: ${err.message}`)
    return
  }

  // Use getAlbumUrls (/music) to get the complete album list
  let albumUrls = []
  try {
    await delay(DELAY_MS)
    albumUrls = await bandcamp.getAlbumUrls(artist.url)
  } catch (err) {
    console.warn(`  Could not fetch full album list, using artist page albums`)
    albumUrls = (artistInfo.albums || []).map(a => a.url)
  }
  if (albumUrls.length === 0) albumUrls = (artistInfo.albums || []).map(a => a.url)

  // A band account split into several artists (releases grouped by their artist field) shares
  // one Bandcamp page: the page's name, bio, photo and links belong to the account's own band,
  // not to the other artists grouped from it (LSG-182)
  const sharedPage = !sameKey(artistInfo.name, artist.name) && !ownsRelease(artistInfo.name, artist.name)
  // In a split account compilations live in their own group ("Various"), not with every artist
  const accountSplit = data.artists.filter(a => normUrl(a.url) === normUrl(artist.url)).length > 1
  if (sharedPage) {
    console.log(`  Bandcamp page is "${artistInfo.name}": artist data of ${artist.name} stays as cached, only its own releases are taken`)
    artistInfo = {
      ...artistInfo,
      name: artist.name,
      location: artist.location,
      description: artist.description,
      coverImage: artist.coverImage,
      bandLinks: artist.bandLinks
    }
  }

  const scrapedAlbums = []
  const foreignUrls = new Set()
  const failedUrls = []
  for (const albumUrl of albumUrls) {
    try {
      console.log(`  → Album: ${albumUrl}`)
      await delay(DELAY_MS)
      const albumInfo = await bandcamp.getAlbumInfo(albumUrl)
      if (!albumInfo) failedUrls.push(albumUrl)
      // Release ownership (LSG-182): the page can list releases of another band
      if (albumInfo && !ownsRelease(albumInfo.artist, artist.name, { compilations: !accountSplit })) {
        console.log(`    ↷ skipped: Bandcamp artist "${albumInfo.artist}" is not ${artist.name}`)
        foreignUrls.add(albumUrl)
        continue
      }
      if (albumInfo) {
        scrapedAlbums.push({
          url: albumUrl,
          title: albumInfo.title,
          artist: albumInfo.artist,
          imageUrl: albumInfo.imageUrl,
          tracks: albumInfo.tracks,
          tags: albumInfo.tags,
          raw: albumInfo.raw
        })
      }
    } catch (err) {
      console.error(`    Error fetching album: ${err.message}`)
      failedUrls.push(albumUrl)
    }
  }

  console.log(`  ✓ ${artistInfo.name} — ${scrapedAlbums.length} album(s) scraped${foreignUrls.size ? `, ${foreignUrls.size} of other artists skipped` : ''}${failedUrls.length ? `, ${failedUrls.length} page(s) failed` : ''}`)
  // Releases of other artists on the page do not count as listed for this artist
  albumUrls = albumUrls.filter(u => !foreignUrls.has(u))

  if (mode === 'refresh') {
    return applyRefresh({ data, artist, artistInfo, scrapedAlbums, albumUrls, failedUrls, cachePath, artistFilter, contentDir: opts.contentDir })
  }

  // Detect conflicts before applying changes
  const conflicts = detectConflicts(artist, scrapedAlbums)
  let resolution = 'overwrite'
  if (conflicts.length > 0) {
    resolution = await promptConflictResolution(conflicts)
    console.log(`  → Resolution: ${resolution}`)
  }

  // Build final album list, preserving enrichment fields
  const failedUrlSet = new Set(failedUrls)
  const matched = new Set()
  const albums = []

  for (const scraped of scrapedAlbums) {
    // Match by Bandcamp id, URL, UPC, slug/title, then title of an upcoming entry
    const existing = findExistingAlbum((artist.albums || []).filter(a => !matched.has(a)), scraped)
    const album = { ...scraped }

    // Preserve all enrichment fields from existing cached album
    if (existing) {
      matched.add(existing)
      preserveAlbumEnrichment(existing, album)

      // If resolution is 'keep-cached', keep cached scraped fields too
      if (resolution === 'keep-cached') {
        album.title = existing.title || scraped.title
        album.tracks = (existing.tracks && existing.tracks.length > 0) ? existing.tracks : scraped.tracks
        if (existing.raw && existing.raw.current && existing.raw.current.about) {
          album.raw = album.raw || {}
          album.raw.current = album.raw.current || {}
          album.raw.current.about = existing.raw.current.about
        }
      }
    }

    // Backfill labelName from selling_band_id if still missing after merge
    // (handles private → public URL transition where slug match also failed)
    if (!album.labelName && album.raw && album.raw.current) {
      const sellingBandId = album.raw.current.selling_band_id
      const artistBandId = album.raw.current.band_id
      if (sellingBandId && sellingBandId !== artistBandId) {
        // selling_band_id differs from band_id → released via a label account
        album.labelName = process.env.SITE_NAME || process.env.LABEL_NAME || null
      }
    }

    albums.push(album)
  }

  // Retain cached albums not found during re-scrape (never dropped, LSG-180)
  const today = new Date().toISOString().slice(0, 10)
  for (const cached of (artist.albums || [])) {
    if (matched.has(cached)) continue
    if (cached.url && failedUrlSet.has(cached.url)) {
      // listed on /music but the page failed to load: transient, keep as it is
      console.warn(`  ⚠ Album page failed, retaining cached: "${cached.title}" (${cached.url})`)
      albums.push(retainMissingAlbum(cached, today, true))
    } else if (cached.url) {
      const retained = retainMissingAlbum(cached, today)
      console.warn(`  ⚠ Album not found during re-scrape, retaining cached (missing since ${retained.missingSince}, see --cleanup): "${cached.title}" (${cached.url})`)
      albums.push(retained)
    } else {
      // Spotify-only or upcoming albums (no Bandcamp URL)
      console.log(`  ↩ Retaining non-Bandcamp album: "${cached.title}"${cached.upcoming ? ' (upcoming)' : ' (Spotify-only)'}`)
      albums.push(cached)
    }
  }

  // Update artist in cache, preserving artist-level enrichment fields
  // by object, not URL: artists split from one band account share the URL (LSG-182)
  const idx = data.artists.indexOf(artist)
  const updatedArtist = {
    ...artist,
    name: artistInfo.name,
    location: artistInfo.location,
    description: artistInfo.description,
    coverImage: artistInfo.coverImage,
    bandLinks: artistInfo.bandLinks,
    albums
  }

  // Preserve artist-level enrichment fields
  for (const field of ARTIST_ENRICHMENT_FIELDS) {
    if (artist[field] !== undefined && artist[field] !== null) {
      updatedArtist[field] = artist[field]
    }
  }

  data.artists[idx] = updatedArtist

  // Spotify title normalization — if artist has a Spotify URL, normalize titles
  try {
    const { loadArtistConfig } = require('./enricher')
    const { getAccessToken, fetchArtistAlbums } = require('./spotify')
    const contentDir = process.env.CONTENT_DIR || './content'
    const artistConfig = await loadArtistConfig(contentDir)
    const artistSlug = toSlug(updatedArtist.name)
    const config = artistConfig[artistSlug] || artistConfig[updatedArtist.name]
    const spotifyUrl = config && config.spotifyArtistUrl

    if (spotifyUrl && process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET) {
      console.log('  → Normalizing titles against Spotify...')
      const token = await getAccessToken(process.env.SPOTIFY_CLIENT_ID, process.env.SPOTIFY_CLIENT_SECRET)
      const spotifyAlbums = await fetchArtistAlbums(token, spotifyUrl)
      if (spotifyAlbums.length > 0) {
        const normalise = s => s.toLowerCase().replace(/[^a-z0-9]/g, '')
        let normalized = 0
        for (const album of updatedArtist.albums) {
          const match = spotifyAlbums.find(sa => normalise(sa.title) === normalise(album.title))
          if (match && match.title !== album.title) {
            console.log(`    ✓ Title: "${album.title}" → "${match.title}"`)
            album.title = match.title
            normalized++
          }
        }
        if (normalized > 0) console.log(`  ✓ Normalized ${normalized} title(s)`)
      }
    }
  } catch (err) {
    console.warn(`  ⚠ Spotify title normalization skipped: ${err.message}`)
  }

  // Load upcoming releases for this artist from upcoming.json
  const { loadUpcoming } = require('./upcoming')
  const contentDir = process.env.CONTENT_DIR || './content'
  const upcomingCount = await loadUpcoming(contentDir, data, artistFilter)
  if (upcomingCount > 0) {
    console.log(`Added ${upcomingCount} upcoming release(s) for ${artistInfo.name}.`)
  }

  // Fix slugs for new releases now, so the URL is settled at scrape time
  // (established slugs are kept by assignSlugs)
  data.artists = assignSlugs(data.artists)

  await writeCache(cachePath, data)
  console.log(`Cache updated for ${artistInfo.name}.`)
}

/**
 * Refresh mode (LSG-179): merges the scrape with refreshMerge (add/fill only), records the
 * deviations, normalises the titles of NEW releases against Spotify, loads upcoming releases,
 * assigns slugs to new releases and writes the cache.
 */
async function applyRefresh ({ data, artist, artistInfo, scrapedAlbums, albumUrls, failedUrls = [], cachePath, artistFilter, contentDir }) {
  // required here: refreshMerge needs this module's field lists (circular at load time)
  const { refreshArtistData } = require('./refreshMerge')
  const deviations = require('./deviations')
  const dir = contentDir || process.env.CONTENT_DIR || './content'

  const r = refreshArtistData(artist, {
    name: artistInfo.name,
    location: artistInfo.location,
    description: artistInfo.description,
    coverImage: artistInfo.coverImage,
    bandLinks: artistInfo.bandLinks,
    albums: scrapedAlbums
  }, { listedUrls: new Set(albumUrls) })

  const idx = data.artists.indexOf(artist)
  data.artists[idx] = r.artist

  for (const a of r.added) console.log(`  + new release: ${a.title}`)
  for (const n of r.notes) console.log(`  · ${n}`)

  // Spotify title normalisation only for releases this run added; established titles stay
  if (r.added.length > 0) await normaliseNewTitles(r.artist, r.added)

  const artistSlug = r.artist.slug || toSlug(r.artist.name)
  // Releases whose page failed to load were not compared: keep their deviations
  const unchecked = uncheckedReleases(artist.albums || [], failedUrls)
  const m = deviations.merge(deviations.load(dir), r.deviations, [artistSlug], undefined, { unchecked })
  deviations.save(dir, m.list)
  const open = m.list.entries.filter(e => e.artist === artistSlug && e.status === 'open').length
  console.log(`  Deviations: ${m.opened} new, ${m.kept} unchanged, ${m.resolved} resolved${m.unchecked ? `, ${m.unchecked} kept (page not loaded)` : ''} -> ${open} open for ${r.artist.name} (node generate.js --deviations)`)

  const { loadUpcoming } = require('./upcoming')
  const upcomingCount = await loadUpcoming(dir, data, artistFilter)
  if (upcomingCount > 0) console.log(`Added ${upcomingCount} upcoming release(s) for ${r.artist.name}.`)

  // Fix slugs for new releases now (established slugs are kept by assignSlugs)
  data.artists = assignSlugs(data.artists)

  await writeCache(cachePath, data)
  console.log(`Cache updated for ${r.artist.name} (refresh: ${r.added.length} added, ${r.deviations.length} deviation(s)).`)
  return { added: r.added.length, deviations: r.deviations.length }
}

/**
 * Cached releases behind release pages that failed to load: matched by the album URL or,
 * for a listed track URL, by the album that contains that track.
 * @returns {Array<{ bcId: string|null, release: string|null }>}
 */
function uncheckedReleases (cachedAlbums, failedUrls) {
  if (!failedUrls || failedUrls.length === 0) return []
  const failed = new Set(failedUrls)
  return cachedAlbums
    .filter(a => failed.has(a.url) || (a.tracks || []).some(t => t && failed.has(t.url)))
    .map(a => ({ bcId: bcIdOf(a) || null, release: a.slug || null }))
}

/** Takes Spotify's spelling for newly added releases (same rule as the full re-scrape). */
async function normaliseNewTitles (artist, addedAlbums) {
  try {
    const { loadArtistConfig } = require('./enricher')
    const { getAccessToken, fetchArtistAlbums } = require('./spotify')
    const contentDir = process.env.CONTENT_DIR || './content'
    const artistConfig = await loadArtistConfig(contentDir)
    const config = artistConfig[toSlug(artist.name)] || artistConfig[artist.name]
    const spotifyUrl = config && config.spotifyArtistUrl
    if (!spotifyUrl || !process.env.SPOTIFY_CLIENT_ID || !process.env.SPOTIFY_CLIENT_SECRET) return
    const token = await getAccessToken(process.env.SPOTIFY_CLIENT_ID, process.env.SPOTIFY_CLIENT_SECRET)
    const spotifyAlbums = await fetchArtistAlbums(token, spotifyUrl)
    const addedUrls = new Set(addedAlbums.map(a => a.url))
    for (const album of artist.albums) {
      if (!addedUrls.has(album.url)) continue
      const match = spotifyAlbums.find(sa => sameKey(sa.title, album.title))
      if (match && match.title !== album.title) {
        console.log(`    ✓ Title: "${album.title}" → "${match.title}"`)
        album.title = match.title
      }
    }
  } catch (err) {
    console.warn(`  ⚠ Spotify title normalization skipped: ${err.message}`)
  }
}

module.exports = {
  refreshArtist,
  uncheckedReleases,
  levenshteinRatio,
  detectConflicts,
  promptConflictResolution,
  ALBUM_ENRICHMENT_FIELDS,
  ARTIST_ENRICHMENT_FIELDS,
  preserveAlbumEnrichment,
  preserveEnrichment,
  retainMissingAlbum,
  findExistingAlbum
}
