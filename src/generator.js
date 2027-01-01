'use strict';

const fs = require('fs/promises');
const path = require('path');
const { readCache, writeCache } = require('./cache');
const { scrapeLabel } = require('./scraper');
const { loadContent } = require('./content');
const { mergeData } = require('./merger');
const { assignSlugs, toSlug } = require('./slugs');
const { renderSite } = require('./renderer');
const { copyAssets, downloadFile } = require('./assets');
const { generateRedirects } = require('./redirects');
const { mergeBandLinksIntoSocial } = require('./socialLinks');
const { loadOwnShows, withOwnShows, groupByYear } = require('./liveHistory');
const { getReleaseOverrides, applyReleaseOverrides } = require('./releaseOverrides');
const { fetchAllArtists } = require('./bandsintown');
const { loadConfig } = require('./configLoader');
const { getSiteConfig } = require('./configLoader');
const { generateConfig } = require('./configGenerator');
const { scrapeArchiveCollection, mergeArchiveData, isValidCollectionId } = require('./archive');

const DEFAULTS = {
  labelUrl: process.env.BANDCAMP_URL || '',
  outputDir: './dist',
  contentDir: './content',
  cachePath: './cache.json',
  refresh: false,
};

/**
 * Bandcamp scrape of the whole label into the cache.
 *
 * mode 'refresh' (default, LSG-179): Bandcamp only adds (new releases and artists, empty
 * fields, appended tracks); every other Bandcamp change goes to content/deviations.json.
 * mode 'full' (`--scrape --full`): Bandcamp overwrites its fields; enrichment data from the
 * previous cache (streaming links, UPCs, Discogs/Last.fm data, slugs, track ISRCs) is carried
 * over, so a re-scrape never wipes the results of --enrich.
 * Without a previous cache both modes write the fresh scrape.
 * @returns {Promise<object>} the new cache data
 */
async function scrapeToCache({ labelUrl, cachePath, contentDir, nonInteractive = false, mode = 'refresh' }) {
  const { preserveEnrichment } = require('./refreshArtist');
  const apiCredentials = {
    clientId: process.env.BANDCAMP_CLIENT_ID,
    clientSecret: process.env.BANDCAMP_CLIENT_SECRET
  };
  const oldData = await readCache(cachePath);
  let rawData;
  try {
    rawData = await scrapeLabel(labelUrl, apiCredentials, contentDir, { _nonInteractive: nonInteractive || !require('./prompt').isInteractive() });
  } catch (err) {
    console.error('[generator] Fatal: Bandcamp scrape failed.');
    throw err;
  }
  if (oldData && mode === 'full') {
    const kept = preserveEnrichment(oldData, rawData);
    console.log(`Kept enrichment data for ${kept.artists} artist(s), ${kept.albums} album(s) from previous cache (full re-scrape).`);
    if (kept.retainedAlbums || kept.retainedArtists) {
      console.warn(`[warn] Kept ${kept.retainedAlbums} album(s) and ${kept.retainedArtists} artist(s) the scrape did not return (marked missingSince, review with --cleanup).`);
    }
  } else if (oldData) {
    const { refreshCache } = require('./refreshMerge');
    const deviations = require('./deviations');
    const { assignSlugs } = require('./slugs');
    const r = refreshCache(oldData, rawData);
    rawData = r.cache;
    rawData.artists = assignSlugs(rawData.artists);
    for (const a of r.added) console.log(`  + new: ${a.artist} / ${a.title}`);
    const m = deviations.merge(deviations.load(contentDir), r.deviations, r.artists);
    deviations.save(contentDir, m.list);
    const open = m.list.entries.filter(e => e.status === 'open').length;
    console.log(`Refresh: ${r.added.length} added, ${r.notes.length} filled/updated note(s); deviations ${m.opened} new, ${m.resolved} resolved, ${open} open (node generate.js --deviations).`);
  }
  await writeCache(cachePath, rawData);
  console.log(`Cache written to ${cachePath}`);

  // Download remote artwork to local content (only on scrape)
  const { downloadArtwork } = require('./downloadArtwork');
  await downloadArtwork(cachePath, contentDir);
  return rawData;
}

async function generate(options) {
  const startTime = Date.now();
  const opts = { ...DEFAULTS, ...options };
  // No terminal (CI, pipe): never ask, take the defaults (LSG-188)
  if (!require('./prompt').isInteractive()) opts._nonInteractive = true;
  const { outputDir, contentDir, cachePath, refresh } = opts;

  // Load unified config (config.json > legacy files > null for first run)
  let config = await loadConfig(contentDir);

  // Startup validation: log success when config is valid
  if (config) {
    // Validate extra artists have bandcampUrl
    if (config.artists) {
      for (const [slug, artist] of Object.entries(config.artists)) {
        if (artist.source === 'extra' && !artist.bandcampUrl) {
          console.warn(`[warn] Extra artist "${slug}" is missing bandcampUrl`)
        }
      }
    }
    console.log('Configuration valid')
  }

  // Site identity from config.json (no env fallback — config is source of truth)
  let labelName = (config && config.site && config.site.name) || 'My Site';

  // Resolve labelUrl from env or config source object
  const labelUrl = opts.labelUrl || (config && config.source && config.source.url) || '';

  // Validate BANDCAMP_URL format when refresh is requested
  if (refresh) {
    const bandcampUrl = process.env.BANDCAMP_URL || '';

    // In primary IA mode (from config.json), Bandcamp URL is not required
    const iaFromConfig = config && config.source && config.source.primary === 'archive.org'

    if (!bandcampUrl && !iaFromConfig) {
      console.error('[error] BANDCAMP_URL is required for --update/--scrape. Set it in your .env file.');
      process.exit(1);
    }
    if (bandcampUrl && !/^https:\/\/[a-z0-9-]+\.bandcamp\.com\/?$/.test(bandcampUrl)) {
      console.error('[error] BANDCAMP_URL must be a valid Bandcamp URL (https://name.bandcamp.com/)');
      process.exit(1);
    }
  }

  // ── Internet Archive mode detection (early, before validation) ────────────
  // Config.json source is authoritative; env vars are fallback
  const iaConfigSource = config && config.source && config.source.primary === 'archive.org'
  const archiveCollection = (config && config.source && config.source.collection) || ''
  const archiveCcOnly = (config && config.source && config.source.ccOnly === true)
  // Bandcamp sites with an IA collection: "secondary" (merge, default) or "archive" (fill gaps)
  const archiveMode = (config && config.source && config.source.archiveMode) || ''
  const iaPrimaryMode = !!(iaConfigSource && archiveCollection)

  // Environment validation — skip if IA primary mode or interactive onboarding will handle it
  if (!labelUrl && !config && !iaPrimaryMode) {
    // No config, no URL — will trigger interactive onboarding below (unless --yes)
    if (opts._nonInteractive) {
      console.error('[error] No data source configured. Set BANDCAMP_URL in .env or run interactively.');
      process.exit(1);
    }
  }

  // Step 1-3: Resolve raw data from cache or scrape
  let rawData = null;

  // ── Internet Archive primary mode: skip Bandcamp entirely ─────────────────
  if (iaPrimaryMode && refresh) {
    const { scrapeArchiveCollection, mergeArchiveData, isValidCollectionId } = require('./archive')
    if (!isValidCollectionId(archiveCollection)) {
      console.error(`[error] source.collection "${archiveCollection}" is invalid — must match /^[a-zA-Z0-9_-]+$/`)
      process.exit(1)
    }
    console.log('[archive] Mode: primary — Internet Archive as sole data source')
    const existingData = await readCache(cachePath) || { artists: [] }
    if (archiveCcOnly) console.log('[archive] CC-only filter active — skipping non-Creative Commons releases')
    const archiveData = await scrapeArchiveCollection(archiveCollection, { artistFilter: options.artistFilter || undefined, ccOnly: archiveCcOnly })
    rawData = mergeArchiveData(existingData, archiveData, 'primary')
    await writeCache(cachePath, rawData)
    console.log(`[archive] Cache updated with IA data (${rawData.artists.length} artists, ${rawData.artists.reduce((n, a) => n + (a.albums || []).length, 0)} albums)`)
  } else if (!refresh || opts.alreadyScraped) {
    // alreadyScraped: generate.js ran scrapeToCache() before enrichment, so the
    // cache is fresh — skip the Bandcamp scrape but keep the other refresh steps.
    rawData = await readCache(cachePath);
    if (rawData) console.log(`Using cached data from ${cachePath}`);
  }

  // Recovery: cache exists but no config.json (aborted first run) → generate config
  if (rawData && !config) {
    console.log('Cache found but no config.json — generating configuration...')

    // Theme prompt
    let chosenTheme = process.env.SITE_THEME || null
    if (!chosenTheme && !opts._nonInteractive) {
      const readline = require('readline')
      console.log('')
      console.log('  Choose a theme:')
      console.log('    1. standard (clean, light)')
      console.log('    2. dark (dark background, light text)')
      console.log('    3. bandcamp (auto-colors from your Bandcamp page)')
      console.log('')
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
      const themeAnswer = await new Promise(resolve => {
        rl.question('  Theme [1]: ', resolve)
      })
      rl.close()
      const themeMap = { '1': 'standard', '2': 'dark', '3': 'bandcamp', '': 'standard' }
      chosenTheme = themeMap[themeAnswer.trim()] || 'standard'
      console.log(`  → Using theme: ${chosenTheme}`)
      console.log('')
    }
    if (!chosenTheme) chosenTheme = 'standard'
    process.env.SITE_THEME = chosenTheme

    await generateConfig(rawData, process.env, contentDir);
    console.log('Generated content/config.json — edit it to configure your site.')
    // Reload config
    const reloadedConfig = await loadConfig(contentDir)
    if (reloadedConfig) {
      config = reloadedConfig
      labelName = config.site && config.site.name || labelName
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // INTERACTIVE ONBOARDING: no cache AND no config → ask user for data source
  // ══════════════════════════════════════════════════════════════════════════
  if (!rawData && !config && !iaPrimaryMode) {
    const readline = require('readline')
    const bandcampUrl = process.env.BANDCAMP_URL || ''

    let chosenSource = null

    // If BANDCAMP_URL is set in .env, skip source selection
    if (bandcampUrl) {
      chosenSource = 'bandcamp'
    } else if (!opts._nonInteractive) {
      // Interactive source selection
      console.log('')
      console.log('  Welcome to the Label Site Generator!')
      console.log('')
      console.log('  Choose your primary data source:')
      console.log('    1. Bandcamp')
      console.log('    2. Internet Archive')
      console.log('    3. Spotify (requires SPOTIFY_CLIENT_ID/SECRET in .env)')
      console.log('')
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
      const sourceAnswer = await new Promise(resolve => {
        rl.question('  Source [1]: ', resolve)
      })
      rl.close()
      const sourceMap = { '1': 'bandcamp', '2': 'archive.org', '3': 'spotify', '': 'bandcamp' }
      chosenSource = sourceMap[sourceAnswer.trim()] || 'bandcamp'
      console.log(`  → Using source: ${chosenSource}`)
      console.log('')
    } else {
      console.error('[error] No data source configured. Set BANDCAMP_URL in .env or run interactively.')
      process.exit(1)
    }

    // ── Archive.org onboarding ────────────────────────────────────────────────
    if (chosenSource === 'archive.org') {
      const { scrapeArchiveCollection, mergeArchiveData, isValidCollectionId } = require('./archive')
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout })

      // Ask for collection ID
      const collectionAnswer = await new Promise(resolve => {
        rl.question('  Archive.org collection ID: ', resolve)
      })
      const collectionId = collectionAnswer.trim()
      if (!collectionId || !isValidCollectionId(collectionId)) {
        console.error(`[error] Invalid collection ID: "${collectionId}" — must contain only letters, numbers, hyphens, underscores.`)
        rl.close()
        process.exit(1)
      }

      // Ask for CC-only filter
      const ccAnswer = await new Promise(resolve => {
        rl.question('  Only include Creative Commons licensed releases? [Y/n]: ', resolve)
      })
      const ccOnly = ccAnswer.trim().toLowerCase() !== 'n'

      // Theme prompt
      console.log('')
      console.log('  Choose a theme:')
      console.log('    1. standard (clean, light)')
      console.log('    2. dark (dark background, light text)')
      console.log('    3. custom template')
      console.log('')
      let themeAnswer = await new Promise(resolve => {
        rl.question('  Theme [1]: ', resolve)
      })
      themeAnswer = themeAnswer.trim()

      let chosenTheme = 'standard'
      let chosenTemplate = null

      if (themeAnswer === '3' || themeAnswer.toLowerCase() === 'custom') {
        const tplAnswer = await new Promise(resolve => {
          rl.question('  Template folder name (in templates/): ', resolve)
        })
        chosenTemplate = tplAnswer.trim() || null
        if (chosenTemplate) {
          console.log(`  → Using custom template: ${chosenTemplate}`)
        } else {
          console.log('  → No template specified, using standard theme')
        }
      } else {
        const themeMap = { '1': 'standard', '2': 'dark', '': 'standard' }
        chosenTheme = themeMap[themeAnswer] || 'standard'
        console.log(`  → Using theme: ${chosenTheme}`)
      }
      rl.close()
      console.log('')

      // Write config.json
      const iaConfig = {
        site: {
          name: collectionId,
          url: null,
          mode: 'label',
          theme: chosenTheme,
          template: chosenTemplate
        },
        source: {
          primary: 'archive.org',
          collection: collectionId,
          ccOnly
        },
        artists: {},
        compilations: {},
        stores: [],
        newsletter: { provider: null }
      }
      const { writeConfig } = require('./configLoader')
      await writeConfig(iaConfig, contentDir)
      console.log('  ✓ Generated content/config.json')
      config = iaConfig
      labelName = config.site.name || labelName

      // Scrape the collection
      console.log('')
      if (ccOnly) console.log('[archive] CC-only filter active — skipping non-Creative Commons releases')
      const archiveData = await scrapeArchiveCollection(collectionId, { ccOnly })
      rawData = mergeArchiveData({ artists: [] }, archiveData, 'primary')
      await writeCache(cachePath, rawData)
      console.log(`[archive] Cache written (${rawData.artists.length} artists, ${rawData.artists.reduce((n, a) => n + (a.albums || []).length, 0)} albums)`)

    // ── Bandcamp onboarding ───────────────────────────────────────────────────
    } else if (chosenSource === 'bandcamp') {
      let bcUrl = bandcampUrl
      if (!bcUrl) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        console.log('  Enter your Bandcamp URL (e.g. https://your-label.bandcamp.com/):')
        const urlAnswer = await new Promise(resolve => {
          rl.question('  > ', resolve)
        })
        rl.close()
        bcUrl = urlAnswer.trim()
        if (!bcUrl || !/^https:\/\/[a-z0-9-]+\.bandcamp\.com\/?$/.test(bcUrl)) {
          console.error('[error] Invalid Bandcamp URL. Must be https://name.bandcamp.com/')
          process.exit(1)
        }
        process.env.BANDCAMP_URL = bcUrl
      }
      const apiCredentials = {
        clientId: process.env.BANDCAMP_CLIENT_ID,
        clientSecret: process.env.BANDCAMP_CLIENT_SECRET
      };

      // CSV check prompt
      const importDir = 'private/imports'
      let hasCsv = false
      try {
        const importEntries = await fs.readdir(importDir)
        hasCsv = importEntries.some(f => f.endsWith('_digital.csv'))
      } catch { /* private/imports/ may not exist */ }

      if (!hasCsv && !opts._nonInteractive) {
        const bcSlug = bcUrl.replace(/https?:\/\//, '').replace(/\.bandcamp\.com\/?$/, '')
        console.log('  No Bandcamp Digital Catalog CSV found in private/imports/.')
        console.log('')
        console.log(`  Export here: https://${bcSlug}.bandcamp.com/tools#catalog`)
        console.log('  Place the downloaded file in private/imports/ for reliable UPC/ISRC matching.')
        console.log('')
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        const answer = await new Promise(resolve => {
          rl.question('  Continue with public Bandcamp data only? [Y/n]: ', resolve)
        })
        rl.close()
        if (answer.toLowerCase() === 'n') {
          console.log(`\n  Export your catalog: https://${bcSlug}.bandcamp.com/tools#catalog`)
          console.log('  Place the file in private/imports/ and run again.')
          process.exit(0)
        }
        console.log('')
      } else if (hasCsv) {
        console.log('  ✓ Bandcamp Digital Catalog CSV found in private/imports/')
      }

      // Extra artists prompt
      let extraArtistUrls = []
      if (!opts._nonInteractive) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        const wantsExtra = await new Promise(resolve => {
          rl.question('  Do you have additional Bandcamp pages to include? [y/N]: ', resolve)
        })
        if (wantsExtra.toLowerCase() === 'y') {
          console.log('  Enter Bandcamp URLs (one per line, empty line to finish):')
          let url = ''
          do {
            url = await new Promise(resolve => { rl.question('  > ', resolve) })
            url = url.trim()
            if (url) {
              try {
                const parsed = new URL(url)
                if (parsed.hostname.endsWith('.bandcamp.com') && parsed.protocol === 'https:') {
                  extraArtistUrls.push(url)
                } else {
                  console.log('    ⚠ Not a valid Bandcamp URL (must be https://*.bandcamp.com)')
                }
              } catch {
                console.log('    ⚠ Not a valid URL')
              }
            }
          } while (url)
          if (extraArtistUrls.length > 0) {
            console.log(`  Adding ${extraArtistUrls.length} additional artist(s).`)
          }
        }
        rl.close()
        console.log('')
      }

      rawData = await scrapeLabel(bcUrl, apiCredentials, contentDir, { extraArtistUrls, _nonInteractive: opts._nonInteractive });
      await writeCache(cachePath, rawData);

      // Theme prompt
      let chosenTheme = process.env.SITE_THEME || null
      if (!chosenTheme && !opts._nonInteractive) {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
        console.log('')
        console.log('  Choose a theme:')
        console.log('    1. standard (clean, light)')
        console.log('    2. dark (dark background, light text)')
        console.log('    3. bandcamp (auto-colors from your Bandcamp page)')
        console.log('')
        const themeAnswer = await new Promise(resolve => {
          rl.question('  Theme [1]: ', resolve)
        })
        rl.close()
        const themeMap = { '1': 'standard', '2': 'dark', '3': 'bandcamp', '': 'standard' }
        chosenTheme = themeMap[themeAnswer.trim()] || 'standard'
        console.log(`  → Using theme: ${chosenTheme}`)
        console.log('')
      }
      if (!chosenTheme) chosenTheme = 'standard'
      process.env.SITE_THEME = chosenTheme

      await generateConfig(rawData, process.env, contentDir);
      console.log('Generated content/config.json — edit it to configure your site.');

    // ── Spotify onboarding (placeholder) ──────────────────────────────────────
    } else if (chosenSource === 'spotify') {
      console.error('[error] Spotify-first onboarding is not yet implemented.')
      console.error('  Set BANDCAMP_URL in .env for now, or use Internet Archive.')
      process.exit(1)
    }
  }

  if (rawData === null && !iaPrimaryMode) {
    rawData = await scrapeToCache({ labelUrl, cachePath, contentDir, nonInteractive: opts._nonInteractive, mode: opts.scrapeMode || 'refresh' });
  }

  // Step 3b-IA: Internet Archive integration (secondary/archive modes)
  if (archiveCollection && refresh && !iaPrimaryMode) {
    const { scrapeArchiveCollection, mergeArchiveData, isValidCollectionId } = require('./archive')
    // Validate collection ID
    if (!isValidCollectionId(archiveCollection)) {
      console.error(`[error] source.collection "${archiveCollection}" is invalid — must match /^[a-zA-Z0-9_-]+$/`)
      process.exit(1)
    }

    // Validate mode
    if (archiveMode && !['secondary', 'archive'].includes(archiveMode)) {
      console.error(`[error] source.archiveMode "${archiveMode}" is invalid — must be "secondary" or "archive" (use source.primary: "archive.org" for IA-only sites)`)
      process.exit(1)
    }

    const effectiveMode = archiveMode || 'secondary'
    if (archiveCcOnly) console.log('[archive] CC-only filter active — skipping non-Creative Commons releases')
    const archiveOpts = { artistFilter: opts.artistFilter || undefined, ccOnly: archiveCcOnly }

    if (effectiveMode === 'secondary') {
      // Merge IA alongside Bandcamp (Bandcamp already scraped above)
      console.log('[archive] Mode: secondary — merging Internet Archive with Bandcamp')
      const archiveData = await scrapeArchiveCollection(archiveCollection, archiveOpts)
      rawData = mergeArchiveData(rawData, archiveData, 'secondary')
      await writeCache(cachePath, rawData)
      console.log(`[archive] Cache updated with merged data (secondary mode)`)
    } else if (effectiveMode === 'archive') {
      // Fill gaps only — add IA albums not in existing cache
      console.log('[archive] Mode: archive — filling gaps from Internet Archive')
      const archiveData = await scrapeArchiveCollection(archiveCollection, archiveOpts)
      rawData = mergeArchiveData(rawData, archiveData, 'archive')
      await writeCache(cachePath, rawData)
      console.log(`[archive] Cache updated with gap-fill data (archive mode)`)
    }
  }

  // Step 3c: Auto-detect Bandcamp Digital Catalog CSV in private/imports/
  const importDir = 'private/imports'
  const catalogCsvFiles = []
  try {
    const importEntries = await fs.readdir(importDir)
    for (const f of importEntries) {
      if (f.endsWith('_digital.csv')) catalogCsvFiles.push(f)
    }
  } catch { /* private/imports/ may not exist */ }

  if (catalogCsvFiles.length > 0) {
    // Use the most recent file (sorted by name = sorted by date prefix)
    const csvFile = catalogCsvFiles.sort().pop()
    const csvPath = path.join(importDir, csvFile)
    try {
      const csvText = (await fs.readFile(csvPath, 'utf8')).replace(/^﻿/, '')
      // RFC 4180 parser: titles like "Title, Pt. 2" must not shift columns
      const { parseRfc4180 } = require('./importCsv')
      const lines = parseRfc4180(csvText).filter(r => r.some(c => c.trim() !== ''))
      if (lines.length > 1) {
        const headers = lines[0].map(h => h.trim())
        const idIdx = headers.indexOf('id')
        const upcIdx = headers.indexOf('upc')
        const isrcIdx = headers.indexOf('isrc')
        const catIdx = headers.indexOf('catalog_number')
        const typeIdx = headers.indexOf('type')

        if (idIdx >= 0) {
          let filled = 0
          const csvById = new Map()
          for (let i = 1; i < lines.length; i++) {
            const cols = lines[i].map(c => c.trim())
            if (cols[typeIdx] === 'album' && cols[idIdx]) {
              csvById.set(cols[idIdx], {
                upc: upcIdx >= 0 ? cols[upcIdx] : null,
                isrc: isrcIdx >= 0 ? cols[isrcIdx] : null,
                catalogNumber: catIdx >= 0 ? cols[catIdx] : null
              })
            }
          }

          // Match by Bandcamp album ID
          for (const artist of rawData.artists || []) {
            for (const album of artist.albums || []) {
              const bcId = album.raw && album.raw.current && String(album.raw.current.id)
              if (!bcId) continue
              const csvEntry = csvById.get(bcId)
              if (csvEntry) {
                if (csvEntry.upc && !album.upc) { album.upc = csvEntry.upc; filled++ }
                if (csvEntry.catalogNumber && !album.catalogNumber) album.catalogNumber = csvEntry.catalogNumber
              }
            }
          }

          if (filled > 0) {
            console.log(`Catalog CSV: Filled ${filled} UPC(s) from ${csvFile}`)
            await writeCache(cachePath, rawData)
          } else {
            console.log(`Catalog CSV: ${csvFile} loaded (no new UPCs to fill)`)
          }
        }
      }
    } catch (err) {
      console.warn(`[warn] Could not parse catalog CSV: ${err.message}`)
    }
  }

  // Build site config object from config.json (replaces process.env propagation)
  const siteConfig = getSiteConfig(config)

  // Step 4: Load content overrides
  console.log('Loading content overrides...');
  const content = await loadContent(contentDir);

  // Step 4b: Load upcoming releases — announce/preview tier (always runs, no scraping)
  const { loadUpcomingLocal, loadUpcomingFull, applyPresaveUrls, clearStaleUpcoming } = require('./upcoming');
  const localCount = await loadUpcomingLocal(contentDir, rawData, opts.artistFilter, { siteConfig });
  if (localCount > 0) {
    console.log(`Loaded ${localCount} upcoming release(s) (announce/preview).`);
  }

  // Step 4b1: Clear stale upcoming flags (albums removed from upcoming.json)
  const staleCount = await clearStaleUpcoming(contentDir, rawData);
  if (staleCount > 0) {
    console.log(`Cleared ${staleCount} stale upcoming flag(s).`);
  }

  // Step 4b2: Apply presaveUrls from upcoming.json to existing albums (always runs)
  const presaveCount = await applyPresaveUrls(contentDir, rawData);
  if (presaveCount > 0) {
    console.log(`Applied ${presaveCount} pre-save URL(s) from upcoming.json.`);
  }

  // Step 4c: Load upcoming releases — full tier (only on scrape, requires Bandcamp)
  if (refresh) {
    const fullCount = await loadUpcomingFull(contentDir, rawData, opts.artistFilter, { siteConfig });
    if (fullCount > 0) {
      console.log(`Loaded ${fullCount} upcoming release(s) (full).`);
    }
  }

  // Step 5: Merge scraped data with content
  console.log('Merging data...');
  const mergedData = await mergeData(rawData, content);

  // Pass label profile image through for auto-logo in copyAssets
  if (rawData.labelProfileImage) {
    mergedData._labelProfileImage = rawData.labelProfileImage
  }

  // ── Apply config.json links as overrides (no --enrich needed) ─────────────
  // config.json is authoritative for social/streaming links.
  // This ensures edits in config.json take effect on next deploy without --enrich.
  if (config && config.artists) {
    for (const artist of (mergedData.artists || [])) {
      const slug = toSlug(artist.name)
      const artistCfg = config.artists[slug]
      if (!artistCfg || !artistCfg.links) continue
      const cl = artistCfg.links

      // Social links override
      if (cl.instagram) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.instagram = cl.instagram }
      if (cl.facebook) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.facebook = cl.facebook }
      if (cl.tiktok) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.tiktok = cl.tiktok }
      if (cl.twitter) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.twitter = cl.twitter }
      if (cl.smartlink) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.smartlink = cl.smartlink }
      if (cl.website) { artist.socialLinks = artist.socialLinks || {}; artist.socialLinks.website = cl.website }
      // Streaming links override
      if (cl.youtube) { artist.streamingLinks = artist.streamingLinks || {}; artist.streamingLinks.youtube = cl.youtube }
      if (cl.soundcloud) { artist.streamingLinks = artist.streamingLinks || {}; artist.streamingLinks.soundcloud = cl.soundcloud }

      // Remove bandLinks that duplicate socialLinks.website (avoid double rendering)
      if (cl.website && artist.bandLinks) {
        const websiteHost = cl.website.replace(/^https?:\/\//, '').replace(/\/$/, '')
        artist.bandLinks = artist.bandLinks.filter(bl => {
          const blHost = (bl.url || '').replace(/^https?:\/\//, '').replace(/\/$/, '')
          return blHost !== websiteHost
        })
      }
    }
  }

  // Resolve site mode: config.json > env > auto-detected from scrape > default 'label'
  const siteMode = (config && config.site && config.site.mode) ||
    process.env.SITE_MODE ||
    rawData._siteMode ||
    'label'
  mergedData._siteMode = siteMode

  // Configure markdown renderer with site URL (for internal link detection)
  const { configure: configureMarkdown } = require('./markdown')
  configureMarkdown({ siteUrl: siteConfig.siteUrl })

  // Propagate only what's needed for backward compat with env-reading code paths
  // that haven't been refactored yet (e.g. custom templates reading env)
  if (config && config.site) {
    if (config.site.template && !process.env.SITE_TEMPLATE) {
      process.env.SITE_TEMPLATE = config.site.template
    }
    if (config.site.theme && !process.env.SITE_THEME) {
      process.env.SITE_THEME = config.site.theme
    }
    if (config.site.url && !process.env.SITE_URL) {
      process.env.SITE_URL = config.site.url
    }
  }
  // Propagate site name/URL + newsletter config to process.env (for newsletterCampaign module)
  require('./configLoader').applyConfigToEnv(config)

  // Pass theme colors through for CSS variable overrides in copyAssets
  if (rawData.themeColors && Object.keys(rawData.themeColors).length > 0) {
    mergedData.themeColors = rawData.themeColors
  }

  // Step 5a: Auto-download artist photos for artists without local photos
  // Only on scrape/update or first run — not during offline generate
  if (refresh || !config) {
    for (const artist of rawData.artists || []) {
      const slug = toSlug(artist.name)
      if (artist.name.toLowerCase() === 'various artists') continue
      const photoPath = path.join(contentDir, slug, 'photo.jpg')
      let hasPhoto = false
      try { await fs.access(photoPath); hasPhoto = true } catch { /* */ }
      if (hasPhoto) continue

      // Bandcamp artist image only; Spotify images may not be stored (LSG-175)
      const imageUrl = artist.coverImage
      if (!imageUrl || !imageUrl.startsWith('http')) continue

      await fs.mkdir(path.join(contentDir, slug), { recursive: true })
      const ok = await downloadFile(imageUrl, photoPath)
      if (ok) {
        console.log(`  ✓ Downloaded Bandcamp artist photo for "${artist.name}"`)
      }
    }
  }

  // Step 5b: Load news articles (Ghost or local)
  const { loadNews } = require('./news');
  let newsArticles = [];
  const ghostUrl = process.env.GHOST_URL;
  const ghostApiKey = process.env.GHOST_CONTENT_API_KEY;

  if (ghostUrl && ghostApiKey) {
    // Ghost is configured — use as exclusive news source
    const { createGhostClient, normalizePost } = require('./ghost');
    const ghost = createGhostClient({ url: ghostUrl, apiKey: ghostApiKey });
    try {
      const rawPosts = await ghost.fetchAllPosts();
      newsArticles = rawPosts.map(normalizePost);
      console.log(`Fetched ${newsArticles.length} Ghost post(s).`);
    } catch (err) {
      console.warn(`[generator] Ghost fetch failed: ${err.message} — falling back to local news`);
      newsArticles = await loadNews(contentDir);
      if (newsArticles.length > 0) {
        console.log(`Loaded ${newsArticles.length} local news article(s) (Ghost fallback).`);
      }
    }
  } else {
    // Ghost not configured — use local news files
    newsArticles = await loadNews(contentDir);
    if (newsArticles.length > 0) {
      console.log(`Loaded ${newsArticles.length} news article(s).`);
    }
  }

  // Step 5c: Create newsletter campaign drafts for new articles
  if (process.env.NEWSLETTER_AUTO_CAMPAIGN === 'true' && newsArticles.length > 0) {
    const { createCampaignDrafts } = require('./newsletterCampaign');
    const campaignCount = await createCampaignDrafts(newsArticles, contentDir);
    if (campaignCount > 0) {
      console.log(`Created ${campaignCount} newsletter campaign draft(s).`);
    }
  }

  // Step 6: Assign slugs (manual per-release corrections first, LSG-181)
  const releaseOverrides = getReleaseOverrides(config);
  mergedData.artists = assignSlugs(applyReleaseOverrides(mergedData.artists, releaseOverrides), { releaseOverrides });

  // Old public URLs of releases whose slug was changed by an override get a redirect page
  // (written in Step 10). An old slug that another current release of the artist uses is a
  // real page of this build and gets no redirect.
  const slugRedirects = {};
  for (const artist of mergedData.artists) {
    const currentSlugs = new Set((artist.albums || []).map(a => a.slug));
    for (const album of artist.albums || []) {
      for (const previous of album.previousSlugs || []) {
        if (!previous || previous === album.slug) continue;
        if (currentSlugs.has(previous)) {
          console.warn(`[redirects] Old slug "${artist.slug}/${previous}" is used by another release — no redirect.`);
          continue;
        }
        // artist mode: release pages live at /releases/{slug}/, label mode under the artist
        const base = siteMode === 'artist' ? '/releases' : `/artists/${artist.slug}`;
        slugRedirects[`${base}/${previous}/`] = `${base}/${album.slug}/`;
      }
    }
  }

  // Apply exclusion model from config
  if (config && config.artists) {
    mergedData.artists = mergedData.artists.filter(artist => {
      const slug = artist.slug
      const artistConfig = config.artists[slug]
      if (!artistConfig) return true // not in config = include
      if (artistConfig.exclude === true || artistConfig.enabled === false) return false
      return true
    })

    // Apply album exclusions
    for (const artist of mergedData.artists) {
      const artistConfig = config.artists[artist.slug]
      if (artistConfig && artistConfig.excludeAlbums && artistConfig.excludeAlbums.length > 0) {
        artist.albums = (artist.albums || []).filter(album =>
          !artistConfig.excludeAlbums.includes(album.slug)
        )
      }
    }

    // Check for artists in config.json that are not in the cache (manually added)
    const cachedSlugs = new Set(mergedData.artists.map(a => a.slug))
    const missingFromCache = Object.entries(config.artists)
      .filter(([slug, a]) => a.enabled !== false && a.exclude !== true && !cachedSlugs.has(slug) && slug !== 'various-artists')
    if (missingFromCache.length > 0) {
      console.warn(`[warn] ${missingFromCache.length} artist(s) in config.json not found in cache:`)
      for (const [slug, a] of missingFromCache) {
        const hint = a.bandcampUrl ? '→ run --update to scrape' : '→ add bandcampUrl to config.json'
        console.warn(`  · ${a.name || slug} (${hint})`)
      }
    }
  }

  // Step 6a: Bandcamp band links into socialLinks before Bandsintown fills gaps,
  // so Bandcamp wins over Bandsintown (LSG-184)
  for (const artist of mergedData.artists || []) mergeBandLinksIntoSocial(artist);

  // Step 6a2: concert archive for the artist page: Bandsintown past events (cache, filled by
  // --sync-live-history) plus the artist's own shows from content/{artist}/live-history.json (LSG-185)
  for (const artist of mergedData.artists || []) {
    const shows = withOwnShows(artist.pastEvents, loadOwnShows(contentDir, artist.slug))
    if (shows.length) artist.liveHistory = groupByYear(shows)
  }

  // Step 6b: Fetch Bandsintown data (build-time, not cached)
  console.log('Fetching Bandsintown data...');
  await fetchAllArtists(mergedData, content);

  // Step 7: Clean stale HTML if --clean flag is set (preserves images/assets by default)
  if (opts.clean && await fs.access(outputDir).then(() => true).catch(() => false)) {
    await fs.rm(outputDir, { recursive: true, force: true })
  }

  // Step 8: Render site
  console.log('Rendering pages...');
  let pageCount;
  try {
    pageCount = await renderSite(mergedData, content.pages || {}, outputDir, labelName, newsArticles, { siteConfig });
  } catch (err) {
    console.error('[generator] Fatal: could not write to output directory.');
    throw err;
  }

  // Step 9: Copy assets
  console.log('Copying assets...');
  await copyAssets(mergedData, contentDir, outputDir, { siteConfig });

  // Step 9: Optimize images (resize + WebP conversion)
  console.log('Optimizing images...');
  const { optimizeImages } = require('./imageOptimizer');
  await optimizeImages(outputDir);

  // Step 10: Generate redirects
  await generateRedirects(contentDir, outputDir, slugRedirects);

  // Step 11: Print summary
  const allArtists = (mergedData.artists || []).filter(a => a.name.toLowerCase() !== 'various artists');
  const allAlbums = allArtists.flatMap(a => a.albums || []);

  let withoutPhotos = 0;
  let withoutBios = 0;
  for (const artist of allArtists) {
    const photoPath = path.join(contentDir, artist.slug, 'photo.jpg');
    try { await fs.access(photoPath); } catch { withoutPhotos++; }
    const bioPath = path.join(contentDir, artist.slug, 'bio.md');
    try { await fs.access(bioPath); } catch { withoutBios++; }
  }

  const withoutStreaming = allAlbums.filter(a => !a.streamingLinks || Object.keys(a.streamingLinks).length === 0).length;
  const withoutArtwork = allAlbums.filter(a => !a.artwork).length;

  // Determine logo source
  let hasCustomLogo = false;
  try { await fs.access(path.join(contentDir, 'global', 'logo.png')); hasCustomLogo = true; } catch { /* */ }

  const hasNewsletter = !!(
    (config && config.newsletter && config.newsletter.provider) ||
    process.env.NEWSLETTER_PROVIDER || process.env.NEWSLETTER_ACTION_URL
  );
  const hasEnrichment = !!process.env.SPOTIFY_CLIENT_ID;
  const hasDeploy = !!process.env.AWS_S3_BUCKET;
  const currentTheme = (config && config.site && config.site.theme) || 'standard'

  console.log('\n--- Summary ---');
  console.log(`  Artists: ${allArtists.length}${withoutPhotos > 0 ? ` (${withoutPhotos} without photos)` : ''}${withoutBios > 0 ? ` (${withoutBios} without bios)` : ''}`);
  console.log(`  Albums: ${allAlbums.length}${withoutStreaming > 0 ? ` (${withoutStreaming} without streaming links)` : ''}`);
  if (newsArticles.length > 0) console.log(`  News: ${newsArticles.length} article(s)`);
  console.log(`  Theme: ${currentTheme}`);
  console.log(`  Generated ${pageCount} pages to ${outputDir}`);

  // Next steps — actionable, no documentation needed
  console.log('\n--- Next steps ---');
  console.log('  1. View your site:        npx serve dist');
  if (withoutStreaming > 0 && !hasEnrichment) {
    console.log('  2. Add streaming links:   node generate.js --enrich  (set SPOTIFY_CLIENT_ID/SECRET in .env)');
  } else if (withoutStreaming > 0) {
    console.log('  2. Add streaming links:   node generate.js --enrich');
  }
  if (withoutBios > 0) {
    console.log(`  3. Add artist bios:       content/{artist-slug}/bio.md`);
  }
  if (withoutPhotos > 0) {
    console.log(`  4. Add artist photos:     content/{artist-slug}/photo.jpg`);
  }
  if (!hasCustomLogo) {
    console.log('  5. Add label logo:        content/global/logo.png');
    console.log('     Add hero banner:       content/global/banner.jpg');
    console.log('     Generate favicons:     https://realfavicongenerator.net (from your logo)');
  }
  console.log('  6. Add news articles:     content/news/2026/MM-DD-slug.md');
  console.log('  7. Add static pages:      content/pages/about.md, content/pages/imprint.md');
  if (hasDeploy) {
    console.log('  8. Deploy:                node generate.js --deploy');
  } else {
    console.log('  8. Deploy:                node generate.js --deploy  (set AWS_S3_BUCKET in .env)');
  }

  // Config hints
  console.log('\n--- Configuration ---');
  console.log('  Edit content/config.json to:');
  console.log('    - Change theme (site.theme: standard, dark, bandcamp)');
  console.log('    - Set your domain (site.url) for SEO, sitemap, and social sharing');
  console.log('    - Enable/disable artists or exclude specific albums');
  console.log('    - Add new artists (set bandcampUrl, then run --scrape)');
  console.log('    - Configure newsletter (newsletter.provider, newsletter.actionUrl)');
  console.log('    - Configure stores (stores: ["bandcamp", "discogs", ...])');
  console.log('  Full reference: see WORKFLOW.md');

  // Report execution time
  const duration = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log(`\nDone in ${duration}s.`);

  return { outputDir, pageCount };
}

module.exports.generate = generate;
module.exports.scrapeToCache = scrapeToCache;
