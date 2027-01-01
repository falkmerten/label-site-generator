#!/usr/bin/env node
'use strict';

require('dotenv').config();

const { generate, scrapeToCache } = require('./src/generator');
const { enrichCache } = require('./src/enricher');
const { initArtistsConfig } = require('./src/initArtists');
const { initContent } = require('./src/initContent');
const { convertAllDocs } = require('./src/convertDocs');
const { refreshArtist } = require('./src/refreshArtist');
const { downloadArtwork } = require('./src/downloadArtwork');
const { syncElasticStage } = require('./src/elasticstage');
const { syncYouTube, resolveYouTubeHandles } = require('./src/youtube');
const { readCache, writeCache, backupCache } = require('./src/cache');
const { runSeoCheck, printSeoReport } = require('./src/seoCheck');
const { parseCsv, groupByArtist, buildActiveRoster, analyzeGaps, fillGaps, fullImport, printParseSummary, formatAnalysisReport } = require('./src/importCsv');
const { parseArgs: parseArgsV5 } = require('./src/cli');
const { migrate } = require('./src/migrator');

function printUsage() {
  console.log(`Usage: node generate.js [options]

Common workflows:
  node generate.js                                    Generate site from cache
  node generate.js --scrape --artist "Name"           Refresh one artist from Bandcamp (only adds)
  node generate.js --deviations                       What Bandcamp changed since the last accepted state
  node generate.js --enrich --artist "Name"           Enrich one artist (Spotify/Last.fm/Discogs/etc.)
  node generate.js --scrape --enrich --artist "Name"  Re-scrape + enrich one artist
  node generate.js --enrich                           Enrich all artists
  node generate.js --scrape --enrich                  Re-scrape + enrich all artists
  node generate.js --enrich --deploy                  Enrich, generate, and deploy

Options:
  --output <dir>       Output directory (default: ./dist)
  --content <dir>      Content directory (default: ./content)
  --cache <file>       Cache file path (default: ./cache.json)
  --artist <name>      Filter to a single artist by name or slug
  --scrape             Refresh from Bandcamp: only ADDS (new releases, empty fields, appended
                       tracks); every other Bandcamp change goes to content/deviations.json
  --scrape --full      Full re-scrape: Bandcamp overwrites title, tracks, tags, image and raw
                       data (enrichment, slug and date kept; asks first, --yes to skip)
  --deviations         List open deviations (with --artist: one artist)
  --accept <sel>       Take Bandcamp's value: id, "artist/", "artist/bcId/" or "all"
  --dismiss <sel>      Keep ours; the entry returns only when Bandcamp changes the value again
  --enrich             Fetch streaming links, labels, physical formats
  --spotify / --discogs  Limit --enrich to one service
  --enrich --force     Re-enrich even already-enriched albums
  --enrich-lastfm      Run only Last.fm enrichment (bios, tags, listeners, similar)
  --deploy             Sync dist/ to S3 and invalidate CloudFront
  --check-seo          Validate SEO basics after generate (standalone or strict with --deploy)
  --clean              Delete dist/ before generate (removes stale files, re-runs image optimizer)
  --tidal-only         Re-check Tidal links only (implies --enrich)
  --download-artwork   Download remote artwork to content/
  --upgrade-artwork    Re-download all artwork in hi-res (1200x1200)
  --sync-elasticstage  Sync ElasticStage release links to stores.json
  --sync-youtube       Search YouTube and create videos.json
  --sync-live-history  Store past Bandsintown shows (concert archive) in the cache
  --resolve-youtube    Resolve @handle entries in youtube.json
  --cleanup            Report orphaned content folders and audit cache
  --rollback           Restore the most recent cache backup
  --sync-up            Push cache + content to the sync backend (SYNC_BUCKET / SYNC_DIR)
  --sync-down          Pull cache + content from the sync backend
  --yes, -y            Non-interactive: skip all prompts
  --theme <name>       Theme for first run: standard, dark, bandcamp
  --migrate            Migrate legacy content files to config.json
  --init-artists       Generate content/artists.json with Spotify URLs
  --init-content       Scaffold content/{artist}/ folders
  --create-campaigns   Create newsletter campaign drafts
  --analyze-csv <path> Analyze CSV against cache (read-only)
  --fill-gaps <path>   Fill missing metadata in cache from CSV
  --import-csv <path>  Bootstrap cache from CSV (requires --roster-source)
  --roster-source <s>  Active roster source: cache or api (with --import-csv)
  --dry-run            Preview changes without writing
  --help               Print this help message

Deprecated (still work):
  --refresh            Alias for --scrape (or --force when used with --enrich)
  --artist alone       Same as --scrape --artist (backward compatible)
`);
}

/**
 * --scrape --full lets Bandcamp overwrite titles, tracks, tags, images and raw data again.
 * Asks first; non-interactive runs need --yes.
 */
async function confirmFullScrape(v5) {
  if (v5 && v5._nonInteractive) return true;
  if (!require('./src/prompt').isInteractive()) {
    console.error('--scrape --full overwrites Bandcamp fields in the cache. Non-interactive: add --yes.');
    return false;
  }
  const { ask } = require('./src/prompt');
  const answer = await ask('Full re-scrape: Bandcamp overwrites title, tracks, tags, image and raw data of every scraped release (enrichment, slug and date stay; a backup is made). Continue? (y/N) ');
  return /^(y|yes)$/i.test(String(answer || '').trim());
}

/** --deviations / --accept <sel> / --dismiss <sel> [--artist slug] (src/deviations.js, LSG-179). */
async function handleDeviations(options) {
  const deviations = require('./src/deviations');
  const { toSlug } = require('./src/slugs');
  const artist = options.artistFilter ? toSlug(options.artistFilter) : null;
  const list = deviations.load(options.contentDir);

  if (options.listDeviations) {
    const open = deviations.select(list, 'all', { artist });
    const dismissed = deviations.select(list, 'all', { artist, status: 'dismissed' });
    if (open.length === 0) console.log('No open deviations.');
    for (const line of deviations.format(open)) console.log(line);
    console.log(`\n${open.length} open, ${dismissed.length} dismissed (${deviations.filePath(options.contentDir)})`);
    console.log('Take over: --accept <id | artist/ | artist/bcId/ | all>   Keep ours: --dismiss <...>');
    return;
  }

  const selector = options.acceptDeviations || options.dismissDeviations;
  const entries = deviations.select(list, selector, { artist });
  if (entries.length === 0) {
    console.log(`No open deviation matches "${selector}"${artist ? ` for ${artist}` : ''}.`);
    return;
  }

  if (options.dismissDeviations) {
    deviations.save(options.contentDir, deviations.settle(list, entries, 'dismissed'));
    console.log(`Dismissed ${entries.length} deviation(s); they come back only if Bandcamp changes the value again.`);
    return;
  }

  const backupPath = await backupCache(options.cachePath);
  if (backupPath) console.log(`Cache backed up to ${backupPath}`);
  const cache = await readCache(options.cachePath);
  const { applied, missing } = deviations.accept(cache, entries);
  await writeCache(options.cachePath, cache);
  deviations.save(options.contentDir, deviations.settle(list, applied, 'accepted'));
  for (const e of applied) console.log(`  ✓ ${e.artist} / ${e.title || e.release || '(artist)'}: ${e.field} taken from Bandcamp`);
  for (const e of missing) console.log(`  ⚠ ${e.id}: release not found in the cache, entry kept`);
  if (applied.some(e => e.field === 'artwork')) console.log('Artwork changed: node generate.js --download-artwork --upgrade-artwork to refresh the local copy.');
  if (applied.some(e => e.field === 'title')) console.log('Title changed: the slug stays (public URL).');
  console.log(`Accepted ${applied.length} deviation(s).`);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const options = {
    outputDir: './dist',
    contentDir: './content',
    cachePath: './cache.json',
    scrape: false,
    enrich: false,
    force: false,
    initArtists: false,
    initContent: false,
    artistFilter: null,
    deploy: false,
    analyzeCsv: null,
    fillGaps: null,
    importCsv: null,
    rosterSource: null,
    dryRun: false,
    // Deprecated — kept for backward compatibility
    refresh: false,
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--help') {
      printUsage();
      process.exit(0);
    } else if (arg === '--output') {
      options.outputDir = args[++i];
    } else if (arg === '--content') {
      options.contentDir = args[++i];
    } else if (arg === '--cache') {
      options.cachePath = args[++i];
    } else if (arg === '--scrape') {
      options.scrape = true;
    } else if (arg === '--full') {
      options.full = true;
    } else if (arg === '--deviations') {
      options.listDeviations = true;
    } else if (arg === '--accept') {
      options.acceptDeviations = args[++i];
    } else if (arg === '--dismiss') {
      options.dismissDeviations = args[++i];
    } else if (arg === '--refresh') {
      // Deprecated: --refresh is now --scrape (or --force with --enrich)
      options.refresh = true;
    } else if (arg === '--artist') {
      options.artistFilter = args[++i];
    } else if (arg === '--enrich') {
      options.enrich = true;
    } else if (arg === '--enrich-lastfm') {
      options.enrich = true;
      options.enrichLastfmOnly = true;
    } else if (arg === '--force') {
      options.force = true;
    } else if (arg === '--init-artists') {
      options.initArtists = true;
    } else if (arg === '--init-content') {
      options.initContent = true;
    } else if (arg === '--deploy') {
      options.deploy = true;
    } else if (arg === '--check-seo') {
      options.checkSeo = true;
    } else if (arg === '--clean') {
      options.clean = true;
    } else if (arg === '--tidal-only') {
      options.tidalOnly = true;
      options.enrich = true; // implies enrich
    } else if (arg === '--download-artwork') {
      options.downloadArtwork = true;
    } else if (arg === '--upgrade-artwork') {
      options.downloadArtwork = true;
      options.upgradeArtwork = true;
    } else if (arg === '--sync-elasticstage') {
      options.syncElasticStage = true;
    } else if (arg === '--sync-youtube') {
      options.syncYouTube = true;
    } else if (arg === '--sync-live-history') {
      options.syncLiveHistory = true;
    } else if (arg === '--resolve-youtube') {
      options.resolveYouTube = true;
    } else if (arg === '--cleanup') {
      options.cleanup = true;
    } else if (arg === '--rollback') {
      options.rollback = true;
    } else if (arg === '--sync-up') {
      options.syncUp = true;
    } else if (arg === '--sync-down') {
      options.syncDown = true;
    } else if (arg === '--create-campaigns') {
      options.createCampaigns = true;
    } else if (arg === '--analyze-csv') {
      options.analyzeCsv = args[++i]
    } else if (arg === '--fill-gaps') {
      options.fillGaps = args[++i]
    } else if (arg === '--import-csv') {
      options.importCsv = args[++i]
    } else if (arg === '--roster-source') {
      options.rosterSource = args[++i]
    } else if (arg === '--dry-run') {
      options.dryRun = true
    } else if (arg === '--import-subscribers') {
      options.importSubscribers = args[++i] || true
    } else if (arg === '--list') {
      options.listId = args[++i]
    } else if (arg === '--create-list') {
      options.createList = args[++i]
    } else if (arg === '--tag') {
      options.tag = args[++i]
    } else if (arg === '--active-only') {
      options.activeOnly = true
    } else if (arg === '--split-customers') {
      options.splitCustomers = true
    }
  }

  // ── Resolve deprecated --refresh flag ──────────────────────────────────────
  // --refresh with --enrich → --force (re-enrich already-enriched albums)
  // --refresh without --enrich → --scrape (re-scrape from Bandcamp)
  if (options.refresh) {
    if (options.enrich) {
      options.force = true
      console.warn('⚠ --refresh with --enrich is deprecated. Use --enrich --force instead.')
    } else {
      options.scrape = true
      console.warn('⚠ --refresh is deprecated. Use --scrape instead.')
    }
  }

  // ── Backward compat: --artist alone implies --scrape ─────────────────────
  // (Old behavior: --artist without --enrich triggered refreshArtist)
  if (options.artistFilter && !options.enrich && !options.scrape &&
      !options.syncYouTube && !options.syncLiveHistory && !options.syncElasticStage && !options.cleanup &&
      !options.listDeviations && !options.acceptDeviations && !options.dismissDeviations) {
    options.scrape = true
  }

  // ── Scrape modes (LSG-179) ───────────────────────────────────────────────
  //   --scrape         refresh: Bandcamp only adds; other changes go to content/deviations.json
  //   --scrape --full  the old full re-scrape (Bandcamp overwrites its fields), asks first
  if (options.full && !options.scrape) {
    console.error('--full only together with --scrape (node generate.js --scrape --full [--artist "Name"])')
    process.exit(1)
  }
  if (options.scrape) options.scrapeMode = options.full ? 'full' : 'refresh'

  for (const flag of ['acceptDeviations', 'dismissDeviations']) {
    if (flag in options && (!options[flag] || options[flag].startsWith('--'))) {
      console.error(`Usage: ${flag === 'acceptDeviations' ? '--accept' : '--dismiss'} <id | id-prefix | all> [--artist "slug"]`)
      process.exit(1)
    }
  }

  // Validate CSV flags have a file path
  for (const flag of ['analyzeCsv', 'fillGaps', 'importCsv']) {
    if (options[flag] !== null && (options[flag] === undefined || options[flag].startsWith('--'))) {
      const cliFlag = flag === 'analyzeCsv' ? '--analyze-csv'
        : flag === 'fillGaps' ? '--fill-gaps'
        : '--import-csv'
      console.error(`Usage: ${cliFlag} <path-to-csv>`)
      process.exit(1)
    }
  }

  // Full import requires --roster-source
  if (options.importCsv && !options.rosterSource) {
    console.error('Full import requires --roster-source <cache|api> to filter inactive artists')
    process.exit(1)
  }

  return options;
}

const { execSync } = require('child_process');

async function deploy(outputDir) {
  const bucket = process.env.AWS_S3_BUCKET;
  const region = process.env.AWS_S3_REGION;
  const distributionId = process.env.AWS_CLOUDFRONT_DISTRIBUTION_ID;

  if (!bucket) {
    console.error('Deploy error: AWS_S3_BUCKET is not set in .env');
    process.exit(1);
  }

  const regionFlag = region ? ` --region ${region}` : '';

  console.log(`Syncing ${outputDir} to s3://${bucket}${region ? ` (${region})` : ''} ...`);

  // Sync with cache headers by file type:
  // 1. Images, fonts, WebP — immutable, 1 year cache
  execSync(
    `aws s3 sync ${outputDir} s3://${bucket} --delete${regionFlag} --exclude "*" --include "*.jpg" --include "*.jpeg" --include "*.png" --include "*.webp" --include "*.svg" --include "*.ico" --include "*.woff2" --include "*.woff" --cache-control "public, max-age=31536000, immutable"`,
    { stdio: 'inherit' }
  );
  // 2. CSS, JS — 1 week cache with revalidation
  execSync(
    `aws s3 sync ${outputDir} s3://${bucket}${regionFlag} --exclude "*" --include "*.css" --include "*.js" --cache-control "public, max-age=604800, must-revalidate"`,
    { stdio: 'inherit' }
  );
  // 3. XML, txt — 1 day cache (sitemap, robots)
  execSync(
    `aws s3 sync ${outputDir} s3://${bucket}${regionFlag} --exclude "*" --include "*.xml" --include "*.txt" --include "*.webmanifest" --cache-control "public, max-age=86400"`,
    { stdio: 'inherit' }
  );
  // 4. HTML — no-cache (always revalidate via CloudFront)
  execSync(
    `aws s3 sync ${outputDir} s3://${bucket}${regionFlag} --exclude "*" --include "*.html" --cache-control "public, max-age=0, must-revalidate"`,
    { stdio: 'inherit' }
  );
  // 5. Everything else (catch-all; --delete removes files no longer in dist/)
  execSync(
    `aws s3 sync ${outputDir} s3://${bucket} --delete${regionFlag}`,
    { stdio: 'inherit' }
  );
  console.log('S3 sync complete.');

  if (distributionId) {
    console.log(`Creating CloudFront invalidation for distribution ${distributionId} ...`);
    const result = execSync(
      `aws cloudfront create-invalidation --distribution-id ${distributionId} --paths "/*"`,
      { encoding: 'utf8' }
    );
    const parsed = JSON.parse(result);
    console.log(`CloudFront invalidation created: ${parsed.Invalidation.Id} (${parsed.Invalidation.Status})`);
  } else {
    console.log('AWS_CLOUDFRONT_DISTRIBUTION_ID not set — skipping CloudFront invalidation.');
  }
}

const options = parseArgs(process.argv);

// Also parse v5 CLI options for --migrate support
const v5Options = parseArgsV5(process.argv);

async function run() {
  // v5 --migrate command
  if (v5Options.command === 'migrate') {
    await migrate(v5Options.contentDir, { force: v5Options.force })
    return
  }

  // ── Workspace Sync ─────────────────────────────────────────────────────────
  const { syncDown, syncUp, resolveSyncConfig } = require('./src/sync')
  const { loadConfig } = require('./src/configLoader')
  let syncConfig = null
  let loadedConfig = null
  let alreadyScraped = false
  try {
    loadedConfig = await loadConfig(options.contentDir)
    syncConfig = resolveSyncConfig(loadedConfig)
  } catch { /* no config yet */ }

  // --sync-up: push local state to remote (standalone command)
  if (options.syncUp) {
    if (!syncConfig) {
      console.error('[sync] No sync backend configured. Add "sync" section to config.json or set SYNC_BUCKET in .env')
      process.exit(1)
    }
    const ok = await syncUp(syncConfig, { cachePath: options.cachePath, contentDir: options.contentDir, force: options.force })
    if (!ok) process.exit(1)
    return
  }

  // --sync-down: explicit pull (standalone command)
  if (options.syncDown) {
    if (!syncConfig) {
      console.error('[sync] No sync backend configured. Add "sync" section to config.json or set SYNC_BUCKET in .env')
      process.exit(1)
    }
    await syncDown(syncConfig, { cachePath: options.cachePath, contentDir: options.contentDir, force: true })
    return
  }

  // Auto-pull on generate (if sync is configured)
  if (syncConfig && !options.syncUp) {
    await syncDown(syncConfig, { cachePath: options.cachePath, contentDir: options.contentDir })
  }

  if (options.rollback) {
    const fsNode = require('fs/promises');
    const pathNode = require('path');
    const dir = pathNode.dirname(options.cachePath) || '.';
    const ext = pathNode.extname(options.cachePath);
    const base = pathNode.basename(options.cachePath, ext);
    const entries = await fsNode.readdir(dir);
    const backups = entries.filter(f => f.startsWith(`${base}.backup.`) && f.endsWith(ext)).sort();
    if (backups.length === 0) {
      console.error('No backup files found.');
      process.exit(1);
    }
    const latest = backups[backups.length - 1];
    const latestPath = pathNode.join(dir, latest);
    await fsNode.copyFile(latestPath, options.cachePath);
    console.log(`Restored ${latest} → ${options.cachePath}`);
    return;
  }
  if (options.createCampaigns) {
    const { loadNews } = require('./src/news');
    const { createCampaignDrafts } = require('./src/newsletterCampaign');
    const articles = await loadNews(options.contentDir);
    if (articles.length === 0) {
      console.log('No news articles found.');
      return;
    }
    // Standalone command: generate() doesn't run, so apply config.json here
    require('./src/configLoader').applyConfigToEnv(loadedConfig);
    const count = await createCampaignDrafts(articles, options.contentDir, { manual: true });
    if (count > 0) {
      console.log(`Created ${count} newsletter campaign draft(s).`);
    } else {
      console.log('No new articles to create campaigns for.');
    }
    return;
  }
  if (options.analyzeCsv) {
    const fsNode = require('fs/promises')
    const pathNode = require('path')
    const rows = await parseCsv(options.analyzeCsv)
    const csvArtists = groupByArtist(rows)
    printParseSummary(csvArtists)
    const roster = await buildActiveRoster({ cachePath: options.cachePath, contentDir: options.contentDir })
    const cache = await readCache(options.cachePath)
    const report = analyzeGaps(csvArtists, cache, roster)
    console.log(`\nAnalysis Report:`)
    console.log(`  Matched albums:    ${report.matched.length}`)
    console.log(`  Fillable UPCs:     ${report.fillable.upc}`)
    console.log(`  Fillable catalogs: ${report.fillable.catalogNumber}`)
    console.log(`  Fillable BC IDs:   ${report.fillable.bandcampId}`)
    console.log(`  Fillable dates:    ${report.fillable.releaseDate}`)
    console.log(`  Fillable ISRCs:    ${report.fillable.isrc}`)
    console.log(`  Not in cache:      ${report.notInCache.length}`)
    console.log(`  Not in CSV:        ${report.notInCsv.length}`)
    console.log(`  Inactive artists:  ${report.inactive.length}`)
    // Write markdown report
    const reportsDir = pathNode.join('import', 'reports')
    await fsNode.mkdir(reportsDir, { recursive: true })
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const reportPath = pathNode.join(reportsDir, `analysis-${timestamp}.md`)
    await fsNode.writeFile(reportPath, formatAnalysisReport(report), 'utf8')
    console.log(`\nReport written to ${reportPath}`)
    return;
  }
  if (options.fillGaps) {
    const rows = await parseCsv(options.fillGaps)
    const csvArtists = groupByArtist(rows)
    printParseSummary(csvArtists)
    const roster = await buildActiveRoster({ cachePath: options.cachePath, contentDir: options.contentDir })
    const cache = await readCache(options.cachePath)
    const report = fillGaps(csvArtists, cache, roster)
    if (!options.dryRun) {
      await backupCache(options.cachePath)
      await writeCache(options.cachePath, cache)
    }
    console.log(`\nFill Gaps Report${options.dryRun ? ' (dry run)' : ''}:`)
    console.log(`  UPCs filled:        ${report.upc}`)
    console.log(`  Catalogs filled:    ${report.catalogNumber}`)
    console.log(`  BC IDs filled:      ${report.bandcampId}`)
    console.log(`  Dates filled:       ${report.releaseDate}`)
    console.log(`  ISRCs filled:       ${report.isrc}`)
    console.log(`  Unmatched CSV:      ${report.unmatchedCsv}`)
    console.log(`  Skipped (inactive): ${report.skippedInactive}`)
    return;
  }
  if (options.importCsv) {
    const rows = await parseCsv(options.importCsv)
    const csvArtists = groupByArtist(rows)
    printParseSummary(csvArtists)
    const roster = await buildActiveRoster({ cachePath: options.cachePath, contentDir: options.contentDir, rosterSource: options.rosterSource })
    const activeCsvArtists = csvArtists.filter(a => roster.has(a.slug))
    const filteredCount = csvArtists.length - activeCsvArtists.length
    if (filteredCount > 0) {
      console.log(`Filtered out ${filteredCount} inactive artist(s)`)
    }
    const newCache = fullImport(activeCsvArtists)
    if (!options.dryRun) {
      await backupCache(options.cachePath)
      await writeCache(options.cachePath, newCache)
    }
    const importedAlbums = activeCsvArtists.reduce((sum, a) => sum + a.albums.length, 0)
    console.log(`\nImport Summary${options.dryRun ? ' (dry run)' : ''}:`)
    console.log(`  Artists imported: ${activeCsvArtists.length}`)
    console.log(`  Albums imported:  ${importedAlbums}`)
    return;
  }
  if (options.listDeviations || options.acceptDeviations || options.dismissDeviations) {
    await handleDeviations(options);
    return;
  }
  if (options.scrapeMode === 'full' && !(await confirmFullScrape(v5Options))) {
    console.log('Full re-scrape cancelled.');
    process.exit(1);
  }
  if (options.initArtists) {
    console.log('Initialising artists config...');
    await initArtistsConfig(options.cachePath, options.contentDir);
    return;
  }
  if (options.initContent) {
    console.log('Scaffolding content folders...');
    await initContent(options.cachePath, options.contentDir);
    return;
  }
  if (options.artistFilter && !options.enrich && !options.syncYouTube && !options.syncLiveHistory && !options.syncElasticStage && !options.cleanup) {
    // --scrape --artist (or legacy --artist alone)
    const backupPath = await backupCache(options.cachePath);
    if (backupPath) console.log(`Cache backed up to ${backupPath}`);
    console.log(`Re-scraping artist: ${options.artistFilter}`);
    await refreshArtist(options.cachePath, options.artistFilter, { mode: options.scrapeMode, contentDir: options.contentDir });
    return;
  }
  // ── Scrape + Enrich combo: --scrape --enrich [--artist] ─────────────────
  // Order matters: scrape first, then enrich, then render — otherwise the
  // scrape would run after enrichment and the fresh links would be lost.
  if (options.scrape && options.enrich) {
    const backupPath = await backupCache(options.cachePath);
    if (backupPath) console.log(`Cache backed up to ${backupPath}`);
    if (options.artistFilter) {
      console.log(`Re-scraping artist: ${options.artistFilter}`);
      await refreshArtist(options.cachePath, options.artistFilter, { mode: options.scrapeMode, contentDir: options.contentDir });
    } else if (!(loadedConfig && loadedConfig.source && loadedConfig.source.primary === 'archive.org')) {
      // Full Bandcamp re-scrape (keeps existing enrichment). Internet Archive
      // primary mode is scraped by generate() itself and merges with the cache.
      const labelUrl = process.env.BANDCAMP_URL || '';
      if (!/^https:\/\/[a-z0-9-]+\.bandcamp\.com\/?$/.test(labelUrl)) {
        console.error('[error] BANDCAMP_URL must be set to a valid Bandcamp URL (https://name.bandcamp.com/) for --scrape.');
        process.exit(1);
      }
      console.log('Re-scraping all artists from Bandcamp...');
      await scrapeToCache({ labelUrl, cachePath: options.cachePath, contentDir: options.contentDir, nonInteractive: v5Options._nonInteractive || false, mode: options.scrapeMode });
      alreadyScraped = true;
    }
    console.log('Enriching cache with streaming links...');
    await enrichCache(options.cachePath, options.contentDir, {
      tidalOnly: options.tidalOnly,
      artistFilter: options.artistFilter || null,
      refresh: options.force || false,
      serviceFilter: v5Options.serviceFilter || null,
      lastfmOnly: options.enrichLastfmOnly || false
    });
  } else if (options.enrich) {
    const backupPath = await backupCache(options.cachePath);
    if (backupPath) console.log(`Cache backed up to ${backupPath}`);
    console.log('Enriching cache with streaming links...');
    await enrichCache(options.cachePath, options.contentDir, {
      tidalOnly: options.tidalOnly,
      artistFilter: options.artistFilter || null,
      refresh: options.force || false,
      serviceFilter: v5Options.serviceFilter || null,
      lastfmOnly: options.enrichLastfmOnly || false
    });
  }
  if (options.downloadArtwork) {
    console.log('Downloading remote artwork to content/...');
    await downloadArtwork(options.cachePath, options.contentDir, {
      force: options.upgradeArtwork || false,
      upgradeResolution: options.upgradeArtwork || false
    });
  }
  if (options.syncElasticStage) {
    const esUrl = process.env.ELASTICSTAGE_LABEL_URL;
    if (!esUrl) {
      console.error('Error: ELASTICSTAGE_LABEL_URL is not set in .env');
      process.exit(1);
    }
    console.log('Syncing ElasticStage releases...');
    await syncElasticStage(esUrl, options.cachePath, options.contentDir);
    return;
  }
  if (options.syncLiveHistory) {
    // Concert archive: Bandsintown past events -> cache artist.pastEvents (LSG-185)
    const { syncPastEvents } = require('./src/liveHistory');
    const { loadConfig } = require('./src/configLoader');
    const cfg = (await loadConfig(options.contentDir).catch(() => null)) || {};
    const data = await readCache(options.cachePath);
    if (!data) { console.error('No cache found. Run --scrape first.'); process.exit(1); }
    const backupPath = await backupCache(options.cachePath);
    if (backupPath) console.log(`Cache backed up to ${backupPath}`);
    const only = options.artistFilter ? options.artistFilter.split(',').map((x) => x.trim()) : null;
    const results = await syncPastEvents(data, cfg, { only, contentDir: options.contentDir });
    for (const r of results) console.log(`  ${r.artist}: ${r.fetched} from Bandsintown, ${r.total} in the archive`);
    await writeCache(options.cachePath, data);
    console.log(`Live history updated for ${results.length} artist(s).`);
    return;
  }
  if (options.syncYouTube) {
    const ytKey = process.env.YOUTUBE_API_KEY;
    if (!ytKey) {
      console.error('Error: YOUTUBE_API_KEY is not set in .env');
      process.exit(1);
    }
    console.log('Syncing YouTube videos...');
    await syncYouTube(ytKey, options.cachePath, options.contentDir, { artistFilter: options.artistFilter || null });
    return;
  }
  if (options.resolveYouTube) {
    const ytKey = process.env.YOUTUBE_API_KEY;
    if (!ytKey) {
      console.error('Error: YOUTUBE_API_KEY is not set in .env');
      process.exit(1);
    }
    console.log('Resolving YouTube @handles to channel IDs...');
    await resolveYouTubeHandles(ytKey, options.contentDir);
    return;
  }
  if (options.cleanup) {
    const { reportOrphanedContent, auditCache, printAuditReport } = require('./src/cleanup');
    await reportOrphanedContent(options.cachePath, options.contentDir);
    const report = await auditCache(options.cachePath);
    if (report) printAuditReport(report);
    return;
  }

  // ── Subscriber Import ────────────────────────────────────────────────────────
  // The subscriber import module is not part of this build — fail clearly
  // instead of crashing with "Cannot find module".
  if (options.importSubscribers) {
    console.error('Error: --import-subscribers is not available in this version.');
    process.exit(1);
  }

  // Full re-scrape without --enrich: back up the cache first (the scrape
  // rewrites it). The --enrich path above already made a backup.
  if (options.scrape && !options.artistFilter && !options.enrich) {
    const backupPath = await backupCache(options.cachePath);
    if (backupPath) console.log(`Cache backed up to ${backupPath}`);
  }

  // Auto-convert any bio.docx files before generating
  await convertAllDocs(options.contentDir);
  // Pass scrape flag to generator (full re-scrape mode)
  const generateOptions = {
    ...options,
    refresh: options.scrape && !options.artistFilter,
    alreadyScraped,
    _nonInteractive: v5Options._nonInteractive || false
  }
  const { pageCount, outputDir } = await generate(generateOptions);
  console.log(`Generated ${pageCount} pages to ${outputDir}`);

  if (options.deploy) {
    const seoResult = runSeoCheck(outputDir);
    printSeoReport(seoResult);
    if (seoResult.issues && options.checkSeo) {
      console.error('\n  ✖ SEO issues found. Fix before deploying or remove --check-seo to skip.');
      process.exit(1);
    }
    await deploy(outputDir);
  } else if (options.checkSeo) {
    const seoResult = runSeoCheck(outputDir);
    printSeoReport(seoResult);
  }
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
