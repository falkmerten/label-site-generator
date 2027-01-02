# Changelog

## Label Site Generator

---

### Unreleased

**Docs: everything on the state of v6.0.0 (LSG-190)**

- README, QUICKSTART, WORKFLOW, API-SETUP, SECURITY, `.env.example` and the package description describe v6.0.0: refresh with deviation list, release overrides, smartlinks, Apple Music API, live history, `llms.txt`. SoundCloud and setlist.fm are no longer announced (their API terms do not allow it)
- Fix: README and API-SETUP named `STORAGE_S3_BUCKET` for the workspace sync; the generator reads `SYNC_BUCKET` / `SYNC_DIR`. Bandsintown events are fetched on every build, not by `--enrich`, and `bandsintown.json` needs `app_id`
- Test fix: the `multiLabelSupport` property test failed now and then because generated label names could differ only in spaces; names are now unique the way the code compares them
- The commits of 31 December 2026 and 1 January 2027 were combined into the v6.0.0 release commit; the tags v5.2.9 to v5.4.0 keep the original commits. Existing clones: `git fetch && git reset --hard origin/master` (without own commits)

---

### v6.0.0 — 2027-01-01

Major release: the command-line version takes over the label features of the Pro line (LSG-174).

**Changed behaviour (check before upgrading)**

- External links on every page open in a new tab (`target="_blank" rel="noopener"`)
- Links with a script scheme (`javascript:` and similar) and `data:` links are rendered as `#`
- `--scrape --artist` takes only the artist's own releases; for band accounts split into several artists it keeps the artist's name, bio and photo, and compilations stay with the compilation group
- Spotify artist albums skip remixes and guest appearances on other artists' releases
- Bandcamp band links fill empty social links on every build; the events attribution no longer names Soundcharts
- `--enrich` reads `content/smartlinks.json` when present

**Security: script-scheme links neutralised on every page (LSG-187)**

- Links in the templates come from scraped and third-party data (Bandcamp band links, Bandsintown, Discogs, smartlinks). Autoescape stops an attribute breakout, not a `javascript:` URL. Every rendered page now turns `href`/`src`/`action` values with a script scheme (`javascript:`, `vbscript:`, also with whitespace or entity tricks) and `data:` links into `#`; inline `data:` images stay (`src/externalLinks.js` `neutraliseUnsafeUrls`, `src/renderer.js`)
- Audit: 5 high findings remain in `domutils` 3 under `cheerio` 1.2 (deeply nested HTML, CPU and stack use). The fix is `domutils` 4, which drops functions `css-select` 5 needs; `cheerio` 1.2 is the latest release. Accepted until cheerio moves: it only parses Bandcamp pages

**Feature: Apple Music API as link source (LSG-176)**

- New `src/appleMusic.js`: with `APPLE_MUSIC_TEAM_ID`, `APPLE_MUSIC_KEY_ID` and `APPLE_MUSIC_PRIVATE_KEY_FILE` (MusicKit key) the enrich run asks the Apple Music API by UPC first, which is exact; the keyless iTunes Search stays the fallback and the default (`src/enricher.js`)
- Developer token signed locally (JWT ES256, 12 hours), no new dependency; storefront from `APPLE_MUSIC_STOREFRONT` (default `us`)
- Only album and artist URLs are stored, no artwork or texts from the API
- Tests `test/unit/appleMusic.test.js`; docs `.env.example`, wiki API-Setup

**Feature: live history (concert archive) (LSG-185)**

- New `--sync-live-history [--artist "Name"]` (ported from Pro): fetches the past Bandsintown shows of every artist with `links.bandsintown` in `config.json` and stores them as `pastEvents` in the cache. Bandsintown is the source (deleted shows disappear); an empty answer keeps the stored list (`src/liveHistory.js`, `generate.js`)
- Own shows Bandsintown does not have: `content/{artist}/live-history.json` (date as `YYYY-MM-DD`, `YYYY-MM` or `YYYY`, `approx`, `type: "festival"`, `name`, `note`); a show on the same day in the same city as a Bandsintown show is not repeated
- The artist page shows a collapsible Live History section grouped by year (all three themes)
- `fetchArtistEvents` takes a `date` argument (`past`, `all`, range); events keep the Bandsintown id; festivals are recognised by `festival_start_date` (the v3 API no longer sends `festival_datetime`) (`src/bandsintown.js`)
- Fix: the events attribution fell back to Soundcharts, which this version does not use; without a source no attribution line is shown (`templates/label/artist.njk`)
- Tests `test/unit/liveHistory.test.js`, `test/unit/bandsintown.test.js`

**Feature: streaming links from smartlink pages (LSG-183)**

- New `src/smartlinks.js` (ported from Pro): `--enrich` reads `content/smartlinks.json` (`{ "artist-slug": { "release-slug": "https://…" } }`), fetches each smartlink page (Feature.fm / LabelCaster Base64 payloads, Linkfire / Makewaves links) and fills the release's streaming links; tracking parameters are removed, Pandora deep links become web links, YouTube album playlists become YouTube Music. When `smartlinks.json` is newer than the last run, changed links are updated (`src/enricher.js`)
- Release keys match the cached slug, a slug set in `releaseOverrides` or an old slug; artists match by slug first (split band accounts share one URL)
- `APPLE_MUSIC_STOREFRONT` (e.g. `us`) gives every Apple Music link one storefront; unset keeps the link's own
- Fetching: one page at a time with a pause, plain client name as User-Agent, http(s) only, 20 s timeout, 5 MB limit
- Tests `test/unit/smartlinkNormalize.test.js` (fixture pages, local test server)

**Feature: llms.txt for label sites (LSG-186)**

- New `src/llmsTxt.js` (ported from Pro): label-mode builds with a site URL write `dist/llms.txt` after llmstxt.org (label summary from the about page, website pages, roster with genres and location, the 12 latest released releases, label profiles); only public pages, no upcoming releases (`src/renderer.js`)
- Tests `test/unit/llmsTxt.test.js`

**Feature: Bandcamp social links, external links in a new tab (LSG-184)**

- New `src/socialLinks.js` (ported from Pro): the Bandcamp band links (Facebook, Instagram, TikTok, X, Linktree) fill empty `socialLinks` keys, in the enrich run and in every build before Bandsintown fills gaps; `config.json` links still win (`src/enricher.js`, `src/generator.js`)
- New `src/externalLinks.js` (ported from Pro): every link to another host gets `target="_blank" rel="noopener"` on every rendered page, templates and Markdown alike; an explicit `target` is kept (`src/renderer.js`)
- Tests `test/unit/externalLinks.test.js`

**Feature: release overrides (LSG-181)**

- New `releaseOverrides` in `content/config.json` (ported from Pro): per-release `title`, `slug`, `type`, `formats`, `labels`, keyed by Bandcamp release id; wins over every automatic source (`src/releaseOverrides.js`, `src/configSchema.js`)
- A changed slug keeps the old one in `previousSlugs`; the build writes a redirect page from the old URL (label and artist mode). `content/redirects.json` wins over generated redirects (`src/generator.js`, `src/redirects.js`)
- `assignSlugs` takes pinned slugs first (`src/slugs.js`); `classifyReleaseType` honours an explicit `type` (`src/releaseType.js`); new format badge `USB Stick`; co-labels set by hand show without `otherLabelContent` (`templates/label/album.njk`)
- The merger keeps the Bandcamp id as `bcId` on merged releases
- Security: redirect pages escape their target, accept only site paths and http(s) URLs, and never write outside the output folder
- Tests `test/unit/releaseOverrides.test.js`; docs README, wiki Configuration and Templates-and-Modules

**Feature: release ownership, fixes for split band accounts (LSG-182)**

- New `src/releaseOwnership.js` (ported from Pro): a release belongs to an artist only when the artist is its main artist. Spotify artist albums skip remixes and guest appearances on other bands' releases (`src/spotify.js`, both album fetchers); `--scrape --artist` skips releases of another band on the artist's Bandcamp page
- Fix, band accounts split into several artists (regrouping): `--scrape --artist` for one of them added all releases of the account to it and took the account's name, bio and photo (refresh: as deviations); it now takes only the artist's own releases and keeps its artist data. The full mode looked the artist up by URL and could overwrite another artist of the same account
- Fix: artists of one account share the Bandcamp URL; refresh and full re-scrape matched them by URL and only got it right because of the scrape order. New `src/matchArtist.js` decides by name when the URL is shared
- Compilations of a split account stay with the compilation group instead of being added to every artist
- Tests `test/unit/releaseOwnership.test.js`, `test/unit/refreshFlow.test.js`; docs README, WORKFLOW, wiki

**Security: scraped text escaped in templates, shared helpers (LSG-187)**

- Album descriptions and Last.fm bios were printed with `nl2br | safe` without escaping, and a Bandcamp artist description without `bio.md` went into the artist page as raw HTML: markup in scraped text reached the page (XSS). `nl2br` now escapes first; the plain-text biography is escaped and split into paragraphs (`src/merger.js` `textToHtml`)
- JSON-LD blocks used `| dump | safe`, so a `</script>` in a title could end the block; all 13 templates now use the new `jsonld` filter
- Nunjucks filters moved from `src/renderer.js` into `src/templateFilters.js` (`registerFilters`); new `src/escapeHtml.js` (`escapeHtml`, `safeUrl`) and `src/decodeEntities.js` (named, numeric and hex entities; used by `src/lastfm.js`, no crash on out-of-range code points). Ported from Pro
- Pro's `newsParser.js` is not ported: Pro does not use it, and GPL keeps one file per article (`src/news.js`)
- Tests `test/unit/templateFilters.test.js`, `test/unit/decodeEntities.test.js`; template tests register the shared filters

---

### v5.4.0 — 2027-01-01

**Fix: runs without a terminal, Font Awesome from any folder (LSG-188)**

- Without a terminal (CI, cron, piped input) the generator no longer stops at a question: the run ended silently with exit 0 at the Bandcamp catalogue CSV question and nothing was scraped. It now takes the defaults, as with `--yes`; `--scrape --full` still needs `--yes` (`src/prompt.js` `isInteractive`, `src/generator.js`, `generate.js`)
- Font Awesome is found from the generator's own install, so `node /path/to/generate.js` run from another folder copies the icons (`src/assets.js`)
- Test `test/unit/nonInteractive.test.js`; docs README, WORKFLOW, wiki Getting-Started

**Chore: placeholders instead of real names in code and tests (LSG-189)**

- Tests and code comments used real artist and label names; they now use placeholders ("Artist Name", "Your Label", example URLs). Test behaviour is unchanged
- `src/archive.js`: the Internet Archive tag filter no longer lists two label-specific names
- Files: `src/archive.js`, `src/bandsintown.js`, `src/configLoader.js`, `src/discogs.js`, `src/elasticstage.js`, `src/scraper.js`, `src/youtube.js`, WORKFLOW, 7 test files

**Fix: full re-scrape keeps missing releases and artists (LSG-180)**

- `--scrape --full` for the whole label no longer drops releases or artists the scrape did not return (a Bandcamp outage could delete them from the cache). They are kept, Bandcamp releases stamped `missingSince`; the run prints how many. Other cached artist fields the scrape does not deliver and the artist slug are kept too (port of Pro's mergeEnrichment into `preserveEnrichment`, `src/refreshArtist.js`)
- Single-artist `--scrape --full --artist`: a release whose page failed to load was dropped; it is now kept. Releases no longer on the artist's /music page get `missingSince`
- `--cleanup` lists releases with `missingSince` (`src/cleanup.js`)
- Tests `test/unit/preserveEnrichment.test.js`, `test/unit/refreshFlow.test.js`, new `test/unit/cleanupMissing.test.js`; docs WORKFLOW, wiki

---

### v5.3.0 — 2027-01-01

**Feature: refresh with deviation list (LSG-179)**

- `--scrape` (whole label or `--artist`) is now a refresh: Bandcamp only adds new releases and artists, fills empty fields and appends tracks it added. Every other Bandcamp change (title, about text, credits, artwork, track list, packages, tags, URL, artist location, bio, photo and band links) goes to `content/deviations.json` instead of overwriting the cache. The comparison uses the last accepted Bandcamp state in `raw`, so corrections in the cache are no deviation
- New flags: `--deviations` lists open entries, `--accept <sel>` takes Bandcamp's value (entry id, `artist/`, `artist/bcId/` or `all`), `--dismiss <sel>` keeps ours until Bandcamp changes the value again
- `--scrape --full` keeps the old full re-scrape; it asks first (`--yes` to skip). It now also keeps track ISRCs, credits and lyrics and Spotify-only tracks (`src/mergeTracks.js`)
- Releases missing from a refresh are kept with `missingSince`; releases whose page failed to load keep their deviation entries. Spotify title normalisation on a single-artist refresh only applies to newly added releases
- New modules `src/refreshMerge.js`, `src/deviations.js`, `src/mergeTracks.js`, `src/normKey.js`, `src/prompt.js` (ported from Pro); changed `src/refreshArtist.js`, `src/generator.js`, `generate.js`; tests `test/unit/refreshMerge.test.js`, `test/unit/refreshFlow.test.js`; docs README, WORKFLOW, QUICKSTART, wiki

---

### v5.2.10 — 2027-01-01

**Fix: Songlink removed, no Spotify images (LSG-175)**

- Songlink/Odesli closed its keyless API on 31 July 2026; every lookup failed, and `--enrich` retried all albums on every run without finding anything. The step and `src/songlink.js` are removed. `"songlink"` in `source.enrichment` is still accepted so older configs validate, but it does nothing. YouTube Music, iTunes, Deezer and Tidal keep their own lookups; Amazon Music and SoundCloud links come from MusicFetch (optional) or by hand
- Spotify Developer Terms from 7 January 2027 allow storing only Spotify IDs and URLs. Enrichment no longer fetches Spotify artist images (`_spotifyImageUrl` is cleared from the cache on the next `--enrich`), the build has no Spotify artist-photo fallback, and Spotify-only albums no longer take their cover from Spotify; covers and photos come from Bandcamp or your own files
- `src/enricher.js`, `src/spotify.js`, `src/assets.js`, `src/generator.js`, `src/merger.js`, `src/configSchema.js`; docs `README.md`, `API-SETUP.md` (Terms note, MusicFetch needs a key), `WORKFLOW.md`, wiki
- Test fix: the `multiLabelSupport` property test failed now and then because generated names containing "/" fused with the " / " join separator; generators now exclude any "/"

**Project status: active development again (LSG-174)**

- Label Site Generator leaves maintenance mode and is developed further as a full command-line tool; planned are more data sources (Apple Music, SoundCloud, Setlist.fm) and workflow features
- The latest release receives bugfixes and security fixes; the end date 31 December 2027 no longer applies
- `README.md`, `CONTRIBUTING.md` (feature pull requests welcome after an issue), `SECURITY.md`, `WORKFLOW.md`

**License: scope of the permission for generated websites (LSG-171)**

- `LICENSE-COMMERCIAL.md`: the permission for generated websites covers only the copyright holder's parts and contributions under the CLA. Third-party files copied into the output keep their licenses: Font Awesome Free (`fa/`; icons CC BY 4.0, fonts SIL OFL 1.1, code MIT), whose license comment in `fa/css/all.min.css` must stay

**Security: dependency updates (LSG-173)**

- `parse5` 8.1.1 with `parse5-htmlparser2-tree-adapter` 8 and `parse5-parser-stream` 8 via `overrides` (high: denial of service through incorrect low-surrogate pairing; used by cheerio and jsdom)
- `mammoth` 1.13 (high: regular expression denial of service in the style map; Word import), `js-yaml` 3.15.3 (high, dev only), `glob` 15.0.20 and `rimraf` 6.1.7 overrides (moderate, dev only)
- Checked: `npm test` 279/279, a scrape of a real Bandcamp label page gives byte-identical results with the old and the new dependencies
- Still open: `domutils` 3 (high, denial of service on very deeply nested or wide HTML) through cheerio. An override to `domutils` 4 breaks every CSS selector in cheerio (`adapter.isTag is not a function`), because cheerio 1.2 and css-select 5 still need domutils 3; no cheerio release supports domutils 4 yet. Accepted until then: the generator only parses pages it fetches from Bandcamp and your own news and Word files, on your own machine

---

### v5.2.9 — 2026-12-31

**Bugfix: build crash (LSG-172, PR #2 by @Cyber-Elements)**

- Fix: every build stopped with "Cannot access 'siteConfig' before initialization", because the upcoming-releases step used the site config before it was built. It is now built before that step. The error was in every release since v5.2.2: update if you are on v5.2.2 to v5.2.8

**Bugfix: duplicate releases from download links (LSG-172, PR #3 by @Cyber-Elements)**

- Fix: a release that the Bandcamp page also links with `?action=download` was scraped twice. The query is now dropped before duplicates are removed

**Node.js requirement (LSG-172)**

- Node.js **20.19+ or 22.12+** is required (Node 24 LTS recommended), now stated in `package.json` `engines`, QUICKSTART and the wiki (was "18+"). The `css-what` 8.1 override from the 2026-12-17 audit fix is ESM-only and is loaded with `require()`, which older Node versions cannot do: Node 18 and 20.18 stop with `ERR_REQUIRE_ESM`
- Tests: `npm test` starts jest with `--experimental-vm-modules`. Calling jest directly (`npx jest`) fails to load three suites (`slugStability`, `preserveEnrichment`, `cacheIntegrity`) with "Must use import to load ES Module"; this is not a Node 24 problem
- Security: `css-what` overridden to ^8.1.0 (moderate advisories via cheerio → cheerio-select → css-select)

**License wording (LSG-171)**

- `LICENSE`: the GPL option no longer says "non-commercial". GPL-3.0 allows any use, commercial use included; obligations apply only when the software is distributed. The commercial license is described as the option for closed products distributed without source code. No change to the license itself
- `LICENSE` now contains only the full GPL-3.0 text (verbatim from gnu.org), so GitHub detects the license; the dual-license note moved to the new `LICENSE-COMMERCIAL.md`, linked from the README
- New `CONTRIBUTING.md`: fixes only (maintenance mode), Contributor License Agreement for every contribution so the code stays dual-licensable; `.github/pull_request_template.md` asks for the CLA confirmation
- Additional permission under GPL-3.0 section 7 for generated websites (`LICENSE-COMMERCIAL.md`): the files of a generated site, including parts copied from or based on the templates, styles and scripts, may be used and published under any terms; the generator itself stays GPL-3.0-or-later

---

### v5.2.8 — 2026-12-07

**Security: dependency updates (LSG-170)**

- Security: DOMPurify updated to 3.5.1 (via `isomorphic-dompurify`). Older versions let template expressions through `SAFE_FOR_TEMPLATES` (GHSA high and medium). This affects sanitised HTML in generated pages; rebuild your site after updating
- Dev dependencies: jest 30, and `overrides` in `package.json` for `glob` (^14.0.8), `rimraf` under `flat-cache` (^6.1.3) and `minimatch` under `test-exclude` (^11.0.11). `npm audit` reports 0 vulnerabilities

---

### v5.2.7 — 2026-11-01

**Stable page URLs (ported from v6, LSGPRO-58/56)**

- Fix: album page URLs (slugs) were recalculated from the title on every build, so the slug kept in the cache was ignored. A title change on Bandcamp, Spotify title normalization, or an upcoming release going live could change a page URL and break links. Albums now keep their established slug
- Fix: when several new releases share a title, the slug no longer depends on the order Bandcamp lists them in: the release with most tracks (then earliest date) gets the plain slug, others get `-single` / `-ep` by track count and length (new `src/releaseType.js`), `-2` only as a last resort. Existing slugs (including `-2`) are not changed
- Fix: re-scrapes recognise an album by its Bandcamp release ID first (then URL, UPC, title), so enrichment data and the slug stay attached even when Bandcamp changes the album URL or title
- `--scrape --artist` now settles slugs for new releases at scrape time

---

### v5.2.6 — 2026-11-01

**Security: Sendy admin API key no longer published in the signup form**

- Security: the Sendy signup form (shared partial and label homepage) included the Sendy admin API key (`NEWSLETTER_API_TOKEN` / `NEWSLETTER_API_KEY`) in the page HTML. The key is no longer passed to templates; Sendy's public `/subscribe` endpoint works with the list ID alone. Campaign drafts still use the key server-side only. **If you used Sendy with an earlier version, generate a new Sendy API key and rebuild your site.**
- Security: "already subscribed" now gets the same reply as a new signup (Sendy and Listmonk), so the form can't be used to check whether an email address is on your list
- Security policy: v5 receives security fixes until 31 December 2027

---

### v5.2.5 — 2026-11-01

**Bugfixes: Internet Archive scrape crash, footer Bandcamp link, newsletter campaigns**

- Fix: `--scrape` crashed (`archiveMode is not defined`) on Bandcamp sites with an Internet Archive collection. The mode is now set via `source.archiveMode` (`secondary` default, or `archive`) in config.json
- Fix: footer Bandcamp link now uses `site.social.bandcamp` from config.json (fallback `BANDCAMP_URL`)
- Fix: `--create-campaigns` ignored the newsletter settings in config.json and did nothing unless `autoCampaign` was on; it now reads config.json and always creates drafts when run explicitly
- Fix: campaign emails use `site.name` from config.json instead of falling back to "Newsletter"

---

### v5.2.4 — 2026-11-01

**Re-scrape keeps enrichment, Bandcamp anti-bot handling, workflow fixes (LSG-168)**

- Full `--scrape` now keeps enrichment data (streaming links, UPCs, Discogs/Last.fm data, release dates, slugs) instead of wiping it, and backs up the cache first
- `--scrape --enrich` now scrapes before enriching (enrichment was previously lost to the scrape)
- Single-artist re-scrape now also keeps Last.fm data
- Slug preservation from cache, upcoming → live transition, presave/privateUrl logic, physical formats from Bandcamp packages
- Bandcamp "Client Challenge" anti-bot page detected and retried with backoff; browser-like request headers
- Malformed album data no longer crashes the scrape; single-track releases get their track list from raw data
- Catalog CSV (`private/imports/*_digital.csv`) parsed per RFC 4180 — titles with commas no longer shift columns
- Event dedup by date + city (venue names differ between sources)
- Artist hero shows the artist photo when available
- `--theme` only skips the theme prompt (no longer implies `--yes`)
- `--import-subscribers` exits with a clear error (module not in this build)
- `--help` lists `--sync-up/--sync-down`, `--upgrade-artwork`, `--yes`, `--theme`, `--migrate`, `--spotify/--discogs`
- WORKFLOW.md rewritten to match the current code
- npm audit fixes (1 critical, 8 high)

---

### v5.2.3 — 2026-05-30

**Hi-res artwork download, album/track slug collision fix (LSG-159)**

- Bandcamp scraper now downloads 1200x1200 artwork (`_10.jpg`) instead of 350x350 thumbnails (`_2.jpg`)
- New `--upgrade-artwork` CLI flag: re-downloads all existing artwork in hi-res and upgrades cache URLs
- Album/track slug collision fix: when an album and a single share the same title, the single gets a `-single` suffix instead of `-2`
- `downloadArtwork` now runs `assignSlugs()` before downloading to prevent content directory collisions
- `assignSlugs()` detects Bandcamp `/track/` URLs and applies `-single` suffix for disambiguation

---

### v5.2.2 — 2026-05-19

**Config refactoring: direct config.json read (LSG-150)**

- Add `getSiteConfig()` to configLoader — builds a frozen config object from config.json
- Remove process.env propagation from generator.js (SITE_*, LABEL_*, HOMEPAGE_LABELS, PHYSICAL_STORES, LABEL_ALIASES, social links)
- Modules now receive config as parameter: renderer, assets, upcoming, markdown, enricher
- Add `markdown.configure({ siteUrl })` for explicit initialization
- `extra` source in artist config is mapped to `bandcamp` (backward compat)
- process.env now only contains real secrets (BANDCAMP_URL, API keys, AWS credentials)

---

### v5.2.1 — 2026-05-09

**Last.fm Enrichment, Bandsintown Live Events, Workspace Sync (LSG-158, LSG-88)**

- Add `src/lastfm.js` — Last.fm as primary free enrichment source for artist metadata (bios, listener stats, genre tags, similar artists)
- Add `--enrich-lastfm` flag — run only Last.fm enrichment without the full pipeline
- Bandsintown live events integration: automatic tour date fetching, fan engagement CTAs (Follow, RSVP, Notify Me)
- Workspace sync via S3: `--sync-up` and `--sync-down` CLI flags for backup and multi-machine workflows
- Stale upcoming release fix: expired upcoming entries are now correctly filtered
- YouTube video priority: videos from official artist channels are preferred over third-party uploads
- Security: robust HTML stripping in Last.fm bio processing (resolves CodeQL alerts)
- Enrichment pipeline is now: Spotify → Songlink → YouTube Music → Last.fm → iTunes/Deezer/Tidal → Discogs
- Soundcharts removed

---

### v5.2.0 — 2026-05-08

**Internet Archive Integration (LSG-140)**

- Add `src/archive.js` — Internet Archive as alternative/supplementary data source
- Three modes: primary (IA only), secondary (merge with Bandcamp), archive (fill gaps)
- CC-only filter: skip non-Creative Commons releases when `source.ccOnly: true`
- Interactive onboarding: source selection prompt (Bandcamp / Internet Archive / Spotify)
- Custom template selection during onboarding
- Configuration lives in `config.json` → `source.primary: "archive.org"`

---

### v5.1.0 — 2026-05-08

**Enrichment Refactor (LSG-158)**

- Remove Soundcharts integration from GPL version
- Add `src/songlink.js` — Odesli API for YouTube Music, Amazon Music, SoundCloud, Pandora, Napster links
- Add `src/youtubeMusic.js` — YouTube Music album search via youtubei internal API
- Simplified enrichment pipeline: Spotify → Songlink → YouTube Music → iTunes/Deezer/Tidal → Discogs
- ~800 lines of code removed (net), cleaner architecture
- Legacy fields (UPC, ISRC, soundchartsUuid) preserved in cache but no longer actively populated

---

### v5.0.2 — 2026-05-04

**Bugfixes & Developer Experience**

- `dist/` is now cleaned before every generate run, preventing stale files from previous builds (LSG-112)
- SEO validation integrated as `--check-seo` flag and auto-runs before `--deploy` (LSG-154)
- Soundcharts quota exhaustion message corrected: resets on billing cycle, not 1st of month
- Wiki updated for v5: config.json references, Songkick removed, private link redacted
- `lsg-landing/` removed from repo (binaries hosted separately)
- Utility scripts moved to workspace-level `scripts/` folder

---

### v5.0.1 — 2026-05-03

**Content & Template Fixes**

- Social links (Spotify, SoundCloud, YouTube, Discogs Store) now read from `config.json` (`site.social`) instead of env vars
- Physical release section simplified: one link per store (Bandcamp, Discogs), format badges show what's available
- Discogs links now point to Master Release marketplace (shows all format editions)
- `discogsMasterId` added to merger output for master marketplace linking
- Discogs enricher: Artist name included in search query for better matching (LSG-152)
- Songkick references removed from templates (service discontinued)
- `bandcampPhysicalFormats` correctly extracted from Bandcamp packages in cache
- CodeQL #13: URL hostname validation for social links in configGenerator

---

### v5.0.0 — 2026-05-01

**Interactive Onboarding (LSG-140)**

- One env var (`BANDCAMP_URL`), one command (`node generate.js`) — the generator handles the rest
- Interactive first-run flow: CSV check, account-type detection, extra artists prompt, theme selection
- `config.json` as single source of truth — replaces `artists.json`, `extra-artists.txt`, `compilations.json`, `youtube.json`, `stores.json`
- Automatic account-type detection: Label (API or /artists page), Single account (regrouping)
- Site mode auto-resolved after scrape: 1 artist → Artist mode, 2+ artists → Label mode
- Detection confirmation with Y/n/edit override in interactive mode
- `--yes` flag for non-interactive mode (CI/CD, scripting)
- `--migrate` flag converts v4 configuration to v5 format
- Top-level `source` object in config.json: primary, url, accountType, detection, confidence
- `stores` array in config.json: controls which purchase/physical store links are shown
- Discogs enrichment gated on stores config — only runs if "discogs" in stores array
- `compilations` as object with manual Spotify URL mapping (prevents false matches)
- `content/global/` for user assets (logo, custom CSS, banner) — replaces manual `assets/` editing
- Site name auto-detected from Bandcamp page title (no SITE_NAME env var needed)
- config.json write-back per artist during enrichment (no lost progress on interruption)
- CSV auto-detection in `private/imports/` with direct Bandcamp export link
- UPC priority corrected: Manual > Soundcharts > BC CSV > BC scrape > Spotify (--force) > Discogs
- Connected accounts detected and saved as disabled with `relationship` field
- Unicode-normalized artist deduplication (handles accented names)
- Artist placeholder SVG for missing photos
- Bandcamp profile image auto-downloaded as site logo
- Spotify artist photos auto-downloaded when no local photo exists

**Breaking changes:**
- `SITE_MODE` env var no longer required (auto-detected, stored in config.json)
- `SITE_NAME` env var no longer required (auto-detected from Bandcamp page title)
- `site.source` and `site.sourceUrl` removed from config.json (use top-level `source` object)
- `compilations` changed from array of slugs to object with Spotify URL mapping
- Discogs no longer runs by default — add "discogs" to stores array in config.json
- Legacy config files (`artists.json`, `extra-artists.txt`, etc.) no longer read — use `--migrate`

---

### v4.11.0 — 2026-04-29

**Template Theme System (LSG-137)**

- Built-in theme system with three CSS themes: `standard` (light), `dark`, `bandcamp` (auto-colors from Bandcamp page)
- Site mode selection via `SITE_MODE` env var: `label` (multi-artist roster) or `artist` (single band website)
- Templates restructured into mode-specific directories: `templates/label/`, `templates/artist/`, `templates/shared/`
- New `src/themeResolver.js` module for theme CSS resolution and color override generation
- `DEFAULT_CSS` constant removed from `src/assets.js` — replaced by theme files in `templates/themes/`
- Shared template partials extracted for reuse across modes (release-card, artist-card, event-row, streaming-links, physical-release, newsletter-form, meta-tags, nav-mobile)
- Artist mode: homepage shows bio hero + discography + shows, album pages at `/releases/{slug}/`
- Label mode: unchanged behavior, full backward compatibility
- Custom CSS override (`content/global/style.css`) still takes absolute precedence over theme system
- New env vars: `SITE_THEME`, `SITE_MODE`, `THEME_COLOR_BACKGROUND`, `THEME_COLOR_TEXT`, `THEME_COLOR_LINK`

**Newsletter Spam Protection (LSG-139)**

- Added secondary honeypot field with off-screen positioning against modern spam bots
- Triple anti-spam: display:none honeypot + off-screen honeypot + timing check

**Bandsintown Signup Form Theming**

- Signup form colors now derive from active theme via template context variables
- Configurable per-artist via `bandsintown.json` email_signup overrides
- Button border radius configurable (default: 8px)

---

### v4.10.0 - 2026-04-27

**Combined release: Band account support, auto-logo, theme colors, CLI summary**

Enrichment improvements (LSG-125):
- Spotify-only albums from other labels are now filtered out by default during enrichment
- `LABEL_ALIASES` env var - comma-separated alternative label names for matching (e.g. "Metropolis,Metropolis Records")
- Early filter after Spotify album list fetch - saves metadata, ISRC, and gap-fill API calls
- Artist mode (`SITE_MODE=artist`) skips the filter - full discography always shown
- Label info now extracted during `fetchArtistAlbums` (no extra API calls)

Auto artist photos from Spotify (LSG-125):
- Spotify artist images auto-downloaded to `content/{artist}/photo.jpg` when no local photo exists
- Works in both Soundcharts and legacy enrichment modes
- Various Artists excluded

Bug fixes:
- Fixed trailing-slash mismatch causing duplicate compilation scraping on band accounts
- Fixed auto-logo download failing when `assets/` directory doesn't exist
- Fixed Spotify artist search matching wrong artist when no exact name match exists (e.g. artist removed from Spotify)

Environment variable cleanup (LSG-123):
- New `SITE_NAME`, `SITE_EMAIL`, `SITE_ADDRESS`, `SITE_VAT_ID` as primary names (works for both labels and bands)
- Old `LABEL_*` names still work as fallbacks for backward compatibility
- `.env.example` reorganized with clear sections and `SITE_*` as primary
- Simplified README focused on essentials with links to detailed docs

Unified BANDCAMP_URL (LSG-122):
- Single `BANDCAMP_URL` replaces `BANDCAMP_LABEL_URL` and `BANDCAMP_ARTIST_URL`
- Auto-detects label vs. artist account (tries /artists page, falls back to /music)
- Auto-detects labels using artist accounts (multiple artists in album data)
- Old variables still work as fallbacks for backward compatibility

Clean SITE_MODE separation (LSG-121):
- `BANDCAMP_LABEL_URL` for labels, `BANDCAMP_ARTIST_URL` for bands - site mode auto-derived from which URL is set
- No more confusing 404 fallback - artist accounts go directly to `/music`, skipping the `/artists` page entirely
- `SITE_MODE` env var for manual override (label, artist, epk)
- Auto-logo only downloads for label mode (uses `_siteMode` instead of heuristic)
- `getArtistUrls` in bandcamp.js no longer silently swallows 404 - error handling moved to scraper
- Label mode still falls back gracefully if `/artists` returns 404, with a helpful message

Bandcamp band account support (LSG-115):
- Auto-detect band vs. label accounts: when `/artists` returns 404, treats URL as single artist/band
- Albums from band accounts regrouped by artist field - labels using band accounts get separate artist pages
- Fixed lazy-loading: parse `data-client-items` on `ol#music-grid` for all albums (not just first 16)
- `BANDCAMP_ARTIST_URL` works as fallback when `BANDCAMP_LABEL_URL` is not set
- Clear error message when no Bandcamp URL is configured

Auto-retrieve logo and theme colors (LSG-117):
- Auto-download Bandcamp profile image as site logo - only for label accounts, not bands
- Auto-extract Bandcamp theme colors (background, text, link, button) as CSS variables
- Labels and bands get their Bandcamp color scheme automatically
- Manual override via `THEME_COLOR_BACKGROUND`, `THEME_COLOR_TEXT`, `THEME_COLOR_LINK` env vars

CLI summary after generate:
- Summary printed after every run: artists, albums, news, logo status, configuration hints
- Highlights missing content (photos, bios, streaming links) and unconfigured integrations
- Manual override via `THEME_COLOR_BACKGROUND`, `THEME_COLOR_TEXT`, `THEME_COLOR_LINK` env vars

---

### v4.9.0 - 2026-04-26

**Ghost CMS integration (LSG-111)**
- New `src/ghost.js` module fetches published posts from a self-hosted Ghost CMS via the Content API
- Uses native `https` module (same pattern as `src/soundcharts.js`) - no new dependencies
- Auto-paginates Ghost API responses (Ghost 6.0 max 100 per page)
- When `GHOST_URL` and `GHOST_CONTENT_API_KEY` are set, Ghost is the exclusive news source - local `content/news/` files are skipped entirely
- Graceful degradation: if Ghost API fails at build time, falls back to local news files
- Ghost post HTML sanitized with `isomorphic-dompurify` before rendering
- Ghost images served as absolute URLs from the Ghost origin (no local download)
- New env vars in `.env.example`: `GHOST_URL`, `GHOST_CONTENT_API_KEY`
- Existing templates, sitemap, RSS feed, and SEO tags work with Ghost articles without modification

---

### v4.8.1 — 2026-04-20

**Upcoming release tiers (LSG-105)**
- Three-tier system for upcoming releases: announce (title + date), preview (+ pre-save/description), full (Bandcamp private URL)
- Tier auto-derived from fields present in `upcoming.json` — no explicit tier field needed
- Announce/preview entries load on every generate (no `--scrape` needed)
- Full entries load only during `--scrape` (existing behavior preserved)
- Content directories auto-created for new announce/preview entries with CLI hints
- Template: announce/preview hide Bandcamp embed, streaming links, and tracklist; pre-save button works for all tiers
- Backward compatible: existing bare URL strings and `{url, presaveUrl}` objects continue to work

**Environment variable cleanup**
- Consolidated `NEWSLETTER_API_KEY` into `NEWSLETTER_API_TOKEN` — one credential var for all providers (Sendy, Listmonk, Keila). Backward compatible: `NEWSLETTER_API_KEY` still works as fallback
- Removed duplicate `LABEL_BANDCAMP_URL` — use `BANDCAMP_LABEL_URL` only (already the primary, now also used for social links)
- Clarified S3 bucket comments: `AWS_S3_BUCKET` for website deployment, `STORAGE_S3_BUCKET` for data sync

---

### v4.8.0 — 2026-04-20

**Subscriber import CLI (LSG-100)**
- New `--import-subscribers` CLI flag imports subscriber CSV files into Sendy, Listmonk, or Keila
- Bandcamp-first processing: Bandcamp mailing list CSVs (detected by `num purchases` header) are processed first as the primary data source, secondary sources (Sendy, Listmonk, Keila exports) enrich and update existing contacts
- Auto-tagging: Bandcamp `num purchases > 0` = customer, `0` = subscriber; Sendy `Kundennummer` column also detected as customer indicator; all other CSVs default to subscriber tag
- `--split-customers` flag: Listmonk creates two lists (Newsletter + Customers), Keila creates two segments with `$in` filters on `data.source`
- `--create-list <name>` auto-creates Listmonk lists (double opt-in for future signups) or Keila segments
- Proper case name normalization: `john doe` → `John Doe`, `JEAN-PIERRE` → `Jean-Pierre`, `o'brien` → `O'Brien`
- Name enrichment on re-import: existing contacts get improved names (longer/more complete) and case normalization from secondary sources
- Spam bot filtering: garbage names (random strings, hash-like tokens) filtered by `sanitizeName()`
- Local deduplication across all CSV files before API calls — most restrictive status wins, customer tag wins over subscriber
- Unconfirmed contacts always skipped (never completed double opt-in = no GDPR consent)
- Status mapping: active/unsubscribed/bounced preserved per provider (Listmonk: enabled/blocklisted, Keila: active/unsubscribed/unreachable)
- Listmonk: all imported subscribers preconfirmed (`preconfirm_subscriptions: true`) — no confirmation emails sent during import
- Keila: tag append on duplicate contacts, status downgrade (most restrictive wins), PATCH for non-active status
- Anti-spam measures on newsletter signup form: JS timing check (3s minimum), email pattern filter (4+ dots in local part), honeypot field
- `--tag`, `--active-only`, `--dry-run`, `--list` flags for fine-grained control
- Header alias map handles Bandcamp, Sendy, Listmonk, Keila, Mailchimp CSV formats automatically
- 74 unit tests + 15 property-based tests

---

### v4.7.0 — 2026-04-19

**Keila newsletter provider support (LSG-61)**
- Added Keila as a third newsletter provider alongside Sendy and Listmonk
- Signup form: standard HTML form POST to Keila's public form endpoint (`/forms/{formId}`) with `contact[email]` field and `h[url]` honeypot
- Campaign drafts: auto-created via `POST /api/v1/campaigns` with Bearer auth and Markdown body
- Bearer auth support added to `postRequest()` helper (6th positional parameter, takes precedence over basic auth)
- New env vars: `NEWSLETTER_KEILA_FORM_ID`, `NEWSLETTER_KEILA_SENDER_ID`
- 6 property-based tests (config validation, campaign body structure, Bearer auth) and 9 unit tests
- Docker test stack updated: Mailpit now supports insecure SMTP auth for Keila sender testing

---

### v4.6.0 — 2026-04-19

**Bandsintown email signup form (LSG-96)**
- Embedded Bandsintown email signup iframe on artist pages when `artist_id` is set in `bandsintown.json`
- Fans can subscribe to the artist's Bandsintown mailing list directly from the site
- Default styling uses site brand colors, optional `email_signup` object for per-artist overrides
- Form placed after events section as the last content block on artist pages

**Artist page layout improvements**
- Photo gallery moved before events section (content-first, actions last)
- Added spacing between discography and gallery sections

**Bug fixes**
- Fixed Spotify title normalization failing with `invalid_client` during `--scrape --artist` — `getAccessToken()` was called without credentials
- Restored `scripts/update-lsg-site.js` (accidentally deleted in a previous commit)

**Security: Upgrade DOMPurify (LSG-95)**
- Upgrade `isomorphic-dompurify` from 2.36.0 → 3.9.0 (pulls in `dompurify@3.4.0`)
- Fixes Dependabot alert #32 — security vulnerability in dompurify < 3.4.0

**Documentation**
- FAQ: added Bandsintown email signup, pre-save link workflow, cache backup rotation, conflict detection, enrichment fallback, sales reports, `--force` flag updates
- README: updated `bandsintown.json` format with `artist_id` and `email_signup` fields
- SECURITY.md: updated supported versions to 4.x

---

### v4.5.0 — 2026-04-12

**Cache Integrity & Enrichment Resilience (LSG-89)**
- Backup rotation: automatic cleanup keeps at most 5 cache backups (`cache.backup.*.json`)
- Enrichment preservation: all enrichment fields (streaming links, UPCs, labels, Soundcharts UUIDs, Discogs data) survive `--scrape --artist` re-scrapes
- Artist-level enrichment fields (social links, events, discovery links) preserved during re-scrape
- Cached albums not found during re-scrape are retained with a warning (no silent data loss)
- Conflict detection: significant changes (title, track count, description >20% diff) prompt for resolution in interactive mode, default to keep-cached in CI
- Enrichment fallback chain: Soundcharts quota exhaustion mid-run switches to legacy Spotify path; Spotify 429 disables Spotify for remaining artists
- Per-artist progress saving: cache written after each artist during enrichment (no lost progress on interruption)
- Content-first merge priority: `pickFirst()` helper enforces Content_Store > Cache > Scraped for all fields
- Enhanced audit report (`--cleanup`): empty tracklists, missing labels/streaming links/UPCs, label name inconsistencies, duplicate albums
- 20 property-based tests covering all correctness properties

---

### v4.4.0 — 2026-04-12

**Bandsintown Fan Engagement Integration (LSG-88)**
- New `src/bandsintown.js` module — fetches artist info and events from Bandsintown API at build time
- Per-artist opt-in via `content/{artist-slug}/bandsintown.json` (requires `app_id` and `artist_name`)
- Three-tier event merge: Soundcharts > Bandsintown > tourdates.json with field grafting (eventUrl, offers, source preserved from Bandsintown on deduplicated events)
- Fan engagement CTAs on artist pages: Follow, RSVP, Notify Me, Play My City
- Tracker count shown next to Follow link when available
- "Powered by Bandsintown" attribution in events section when Bandsintown events are present
- All errors non-fatal — API failures, timeouts, and network errors log warnings without breaking generation
- Property-based tests (6 properties): config validation, event transformation, artist info extraction, three-source merge with dedup/priority/sort, field preservation on merge, Follow CTA URL construction
- Unit tests for API call construction, error handling, and merge scenarios (SC-only, BIT-only, tourdates-only, all three combined)

---

### v4.3.0 — 2026-04-11

**Sales Reports (LSG-87)**
- New `--sales-report` CLI workflow: generates per-artist GFM Markdown settlement reports from Bandcamp sales data and CSV/XLSX imports
- Async Bandcamp Sales API integration via OAuth2 (`generate_sales_report` + `fetch_sales_report` endpoints)
- Year range support: `--year 2015-2026` generates all years in a single run (one auth, one CSV import)
- CSV/XLSX import from 5 platforms: ElasticStage (physical), Discogs Marketplace (physical, parsed from order items export), Amuse (XLSX, USD), MakeWaves, LabelCaster (digital)
- Discogs order items parser extracts artist and release from `"Artist - Title (Format)"` description field
- XLSX support via SheetJS (`xlsx` package) for Amuse exports
- ECB Data Portal integration for monthly GBP/USD→EUR exchange rates (free, no auth, falls back to fixed rates)
- Import tracking via `sales/import/.imported.json` — checksums prevent double-counting, `--force` re-imports all
- Physical/digital classification from Bandcamp `package` field (CD, Vinyl, Cassette, digital download)
- Empty Bandcamp transactions filtered (fee adjustments, zero-quantity rows)
- Multi-currency support with per-currency grouping and subtotals
- Refunds included as negative line items
- Non-roster artist transactions routed to "Various Artists" bucket
- Period options: `--period monthly` (12 reports), `quarterly` (4), `half-yearly` (2), annual (default)
- `--business-report` flag generates consolidated label-wide report with Revenue by Artist, Revenue by Source, Revenue by Month, Top 20 Releases
- `--pdf` flag converts generated reports to PDF via `md-to-pdf` (year-aware, only converts current run)
- `--dry-run` prints reports to stdout without writing files
- `--sync-s3` uploads reports + PDFs to S3 (runs after PDF conversion, auto-syncs when `STORAGE_MODE=s3`)
- `.gitignore` check warns if `sales/` is not excluded from version control
- New modules: `src/salesRenderer.js`, `src/bandcampSales.js`, `src/salesImport.js`, `src/salesReport.js`
- `src/bandcampApi.js` now exports `getAccessToken`, `getMyBands`, `httpsPost` for reuse
- 20 unit tests for report rendering

---

### v4.2.0 — 2026-04-07

**Enrichment caching (LSG-59)**
- Albums not found on Discogs marked `discogsChecked` — no repeated API calls on `--enrich`
- Per-platform `enrichmentChecked` object tracks iTunes/Deezer/Tidal/MusicFetch lookups
- Bandcamp-only albums (no Spotify, no UPC) skip gap-fill pipeline entirely
- `--force` clears all checked flags for re-querying
- Discogs sell URLs verified against marketplace `num_for_sale` on every `--enrich` run
- Albums with zero active listings have sell URLs cleared automatically
- False streaming links cleaned from 9 Bandcamp-only releases (title search false matches)

**Extra search stores (`content/stores.json`)**
- New `content/stores.json` config for search-based physical stores (Poponaut, Going Underground, etc.)
- Supports both GET (URL with query params) and POST (hidden form) methods
- `{artist}` and `{album}` placeholders replaced with actual values
- Physical section now shows whenever album has physical formats (not gated on Discogs sell URLs)
- Amazon search link no longer disappears when Discogs has no listings

**Per-album `hidePhysical` flag**
- `content/{artist}/{album}/stores.json` with `{ "hidePhysical": true }` suppresses the physical section
- Object format supports both `hidePhysical` and custom `stores` array
- Array format for custom store links still works (backward compatible)

**LSG landing page automation**
- `scripts/update-lsg-site.js` syncs `CHANGELOG.md` to gh-pages landing page
- Parses changelog, converts to HTML, updates `index.html`, commits and pushes
- Skips versions before v3.0.0
- HTML-escapes `<` and `>` to prevent broken tags
- Imprint added to footer

---

### v4.1.0 — 2026-04-07

**Discogs sell URL verification (LSG-59)**
- Sell URLs are now verified against Discogs marketplace on every `--enrich` run
- Albums with zero active listings have their sell URLs cleared — no more "Buy on Discogs" buttons for unavailable releases
- Release listing checks are deduplicated across artists (shared cache)

---

### v4.0.2 — 2026-04-07

**Discogs caching fix (LSG-59)**
- Albums not found on Discogs are now marked `discogsChecked: true` — no more repeated API calls on every `--enrich` run
- Albums not found on iTunes/Deezer/Tidal/MusicFetch are now tracked via `enrichmentChecked` object — per-platform skip on future runs
- Bandcamp-only albums (no Spotify link, no UPC) are now skipped in the gap-fill pipeline — nothing to search with
- `--force` clears all checked flags to allow re-querying when needed

---

### v4.0.0 — 2026-04-07

**First production-ready release.**

**CLI overhaul (LSG-51)**
- New `--scrape` flag replaces confusing `--refresh` for Bandcamp re-scraping
- New `--force` flag for re-enrichment (replaces `--refresh --enrich`)
- `--scrape --enrich --artist "Name"` works in one run (previously required two commands)
- `--refresh` and `--artist` alone still work as deprecated aliases
- Updated `--help` with common workflows and clearer descriptions

**Discogs label linking (LSG-50)**
- Discogs labels now rendered as clickable links to their Discogs label pages
- Multi-label releases (e.g. "Label A / Label B / Label C") — each label linked individually
- Duplicate labels filtered (label appearing in both Spotify and Discogs not shown twice)
- `discogsLabelUrls` array stored alongside `discogsLabel` for per-label URLs
- Label URL map in merger backfills missing URLs from other albums in the cache
- New `buildLabelData` pure function with property-based tests

**Bandcamp data updates on re-scrape (LSG-54)**
- `description`, `releaseDate`, `slug` removed from enrichment preservation — Bandcamp changes now come through
- Release dates preserved from Spotify/Soundcharts (authoritative) — Bandcamp dates only used as fallback for new albums
- Slug preserved when title unchanged, regenerated when title changes

**Upcoming releases improvements (LSG-52, LSG-53, LSG-55)**
- `loadUpcoming` re-scrapes existing upcoming releases to pick up new info (description, tracks, artwork)
- `upcoming.json` presaveUrl is authoritative — empty value correctly clears cache
- Default label (`LABEL_NAME`) set on upcoming releases
- Upcoming releases skipped in all enrichment pipelines (prevents false matches)
- `loadUpcoming` no longer called on plain generate/deploy — only during `--scrape`

**Local tour dates (LSG-49)**
- `content/{artist-slug}/tourdates.json` for manual tour date entries
- Merged with Soundcharts events, deduplicated by date+city
- Past dates automatically filtered out
- Ticket purchase URLs supported

---

### v3.8.0 — 2026-04-07

### v3.6.0 — 2026-04-06

**Production Hardening — 15 Verbesserungen aus Review (LSG-29)**
- Atomic cache writes: `writeCache` schreibt in Temp-Datei, dann atomares Rename (verhindert Korruption bei Crash)
- Per-artist cache checkpoints im Enrichment (verifiziert — bereits implementiert)
- Bandcamp exponential backoff: 429 Retry mit 5s × 2^attempt, max 3 Retries, capped 30s
- `--rollback` CLI Flag: stellt den neuesten Cache-Backup wieder her
- `.env` Validierung: Warnung wenn BANDCAMP_CLIENT_ID/SECRET oder SITE_URL fehlt
- Credential-Leakage: Spotify/Bandcamp API Fehler-Responses werden vor dem Logging gekürzt
- Release-Date-Validierung: `normalizeDate()` Helper validiert ISO 8601 Format
- Fortschrittsanzeige: `[1/N] ArtistName` Counter im Enrichment
- Remix-Suffix-Normalisierung: "Track - Remix Version" matched jetzt "Track (Remix)"

---

### v3.5.0 — 2026-04-06

**Auto-create newsletter campaign drafts from news articles (LSG-28)**
- When `NEWSLETTER_AUTO_CAMPAIGN=true`, new news articles automatically create campaign drafts
- Sendy: POST to `/api/campaigns/create.php` with `send_campaign=0` (draft only)
- Listmonk: POST to `/api/campaigns` with `status: draft` (requires BasicAuth via `NEWSLETTER_API_USER`/`NEWSLETTER_API_TOKEN`)
- Campaign contains: title, excerpt, "Read more" button linking to article, feature image
- Tracking via `content/news/.campaigns-created` file — only new articles trigger campaigns
- Campaigns are never auto-sent — always created as drafts for manual review

---

### v3.4.0 — 2026-04-06

**Newsletter API Integration (LSG-27)**
- Provider-agnostic newsletter integration with `NEWSLETTER_PROVIDER` env var (sendy, listmonk)
- Sendy: switched from `mode: 'no-cors'` HTML endpoint to API mode (`boolean=true` + `api_key`) with real response parsing
- Listmonk: JSON POST to `/api/public/subscription` (no auth required) with proper HTTP status handling
- Specific error messages for subscriber states:
  - "Already subscribed" (Sendy plain-text / Listmonk HTTP 409)
  - "Bounced email address" → contact label email
  - "Email is suppressed" → contact label email
- Honeypot spam protection: Sendy sends `hp` field server-side, Listmonk checks client-side
- Double opt-in: DOI-aware success messages ("Check your inbox" vs "Successfully subscribed")
- Sendy `silent=true` parameter when DOI is disabled
- Backward compatible: no `NEWSLETTER_PROVIDER` + `NEWSLETTER_ACTION_URL` set = sendy default
- Provider config via extensible `NEWSLETTER_PROVIDERS` map in renderer (add new providers with one entry)
- `resolveNewsletter()` exported for testing

---

### v3.3.0 — 2026-04-06

**Spotify searchAlbum fallback (LSG-2)**
- After `fetchArtistAlbums` builds the album list, Bandcamp albums without a Spotify match now get a title-based search fallback via `searchAlbum`
- Catches albums that Spotify's artist page doesn't list (e.g., one artist had 9 of 20 albums missing from the artist endpoint)
- `albumBelongsToArtist` filter applied to search fallback — skips albums from other artists on shared Bandcamp pages (e.g., other artists' releases on shared Bandcamp pages)
- Works in both Soundcharts and legacy enrichment paths
- Rate limit (429) propagated correctly — disables Spotify for remaining artists
- Hardened `searchAlbum` scoring validation:
  - Artist-only match (score 1) removed — was causing false positives
  - Short artist names (≤3 chars after normalisation) require exact album match
  - Artists normalising to <2 chars (e.g. `Artist` → `a`) skip search entirely
  - Partial album match (score 2) requires target album ≥6 chars and only accepted with single candidate
  - `scoreSearchResult` extracted as testable function with 20 property-based tests
- Verified against live Spotify API: missing albums confirmed not on Spotify, short-name artist correctly blocked by short-name protection

---

### v3.2.5 — 2026-04-06

**Improvements**
- Spotify title normalization during `--artist` refresh (LSG-10) — after re-scraping, titles are normalized against Spotify catalog if artist has a configured Spotify URL
- Cache integrity property-based tests (LSG-4) — 20 tests covering backup rotation, enrichment preservation, conflict detection, content-first priority, and audit report completeness

---

### v3.2.4 — 2026-04-06

**Bug fixes**
- Fixed Bandcamp URL verification not scraping album data after HEAD request (LSG-25) — verified albums now get full metadata (albumId for embedded player, tracks, tags, artwork)

---

### v3.2.3 — 2026-04-06

**Bug fixes**
- Fixed news article image auto-detection not finding date-prefixed image files (e.g. `02-27-my-article.jpg`) — now checks both `{slug}.ext` and `{MM-DD-slug}.ext` naming conventions

---

### v3.2.2 — 2026-04-06

**Bug fixes — Mobile image variants**
- Fixed missing mobile `<source>` entries in `artist.njk` (hero, gallery, discography) and `album.njk` (hero) — mobile browsers now receive optimized `-mobile.webp` variants via `toMobileWebp` filter with `media="(max-width: 640px)"`
- Fixed missing mobile `<source>` in homepage news section (`index.njk`)
- Fixed image optimizer skipping mobile variant generation for images ≤ 600px wide — now always generates `-mobile.webp` and `-mobile.jpg` (at original size for small images, resized to 600px for larger ones)

---

### v3.2.1 — 2026-04-05

**Security fixes (CodeQL)**
- Fixed incomplete HTML tag sanitization in news excerpt extraction — iterative stripping prevents nested tag bypass (e.g. `<scr<script>ipt>`)
- Fixed incomplete URL substring check for Bandcamp domain — now validates hostname properly instead of substring match
- Added `permissions: contents: read` to GitHub Actions workflow (least privilege)
- Updated Actions to v4, Node test matrix to 18/20/22

**Bug fixes**
- Fixed Discogs physical format misattribution for singles sharing album title (LSG-20) — singles (≤3 tracks, `/track/` URL, or itemType track) skip physical format assignment
- Fixed "Coming Soon" badge covering entire card — now overlays artwork only
- Fixed Bandcamp player showing for private/upcoming releases
- Fixed `content/news/` flagged as orphaned artist folder
- Fixed label inconsistencies: inconsistent label name casing normalized

---

### v3.2.0 — 2026-04-05

**Upcoming / Coming Soon releases**
- `content/upcoming.json` — add private Bandcamp stream links for unreleased albums
- Private stream links (`https://bandcamp.com/private/{CODE}`) are scraped for metadata (title, artist, artwork, release date)
- "Coming Soon" badge on album cards for releases with future release dates (pre-orders and upcoming)
- Album pages show "Pre-order" instead of "Released" for future dates
- Upcoming releases bypass the homepage label filter — always shown
- `--artist` refresh now loads upcoming releases for the refreshed artist

**Dual label support (digital vs physical)**
- When Spotify and Discogs report different labels, both are stored
- `discogsLabel` field preserves the physical release label from Discogs
- Album pages show both labels separated by " / " when they differ
- Only set when the Discogs label comes from an actual physical release (Vinyl/CD/Cassette)

**Spotify improvements**
- Label extraction now prefers C-line (© = label) over P-line (℗ = sound recording copyright)
- Spotify release dates are authoritative — override Bandcamp dates when different
- Batch album endpoint (`/v1/albums?ids=`) blocked in dev mode — reverted to per-album calls
- Release dates extracted from Bandcamp raw data for 34 albums that were missing them
- UPCs fetched for 18 albums that had Spotify URLs but no UPC

**Enrichment & data quality**
- `compilations.json` — direct Spotify album ID mapping for Various Artists compilations
- Various Artists excluded from Spotify/Soundcharts enrichment (prevents junk matches)
- `albumBelongsToArtist` uses NFD normalization for accented artist names (fixes accented artist names)
- `refreshArtist` preserves Spotify-only and upcoming albums during re-scrape
- `releaseDate` and `slug` added to enrichment field preservation list
- Artist slug mismatch fixed in `artists.json`
- Inconsistent label name normalized

**Performance & Lighthouse**
- Self-hosted Font Awesome (no CDN dependency, served from own CloudFront)
- Font preloading (`woff2` files) + `font-display: swap` override
- `fetchpriority="high"` on hero banner image
- Mobile image variants (600px WebP) for all images
- `<picture>` tags with mobile srcset on grid cards
- Banner and logo converted to WebP with mobile variants
- S3 deploy with per-file-type `Cache-Control` headers
- `SiteNavigationElement` structured data for Google sitelinks
- Hamburger menu breakpoint raised to 960px for tablets
- Image optimizer skip logic fixed (small images no longer re-processed)

**News system**
- File-based news: `content/news/{year}/MM-DD-slug.md` (or `.docx`)
- Homepage shows latest 10 articles, `/news/` listing with pagination
- Individual article pages at `/news/{slug}/`
- Front-matter: `title`, `excerpt`, `image` fields
- News heading styles fixed (no section border/uppercase)
- Front-matter parsing handles Windows CRLF line endings

**Other**
- Compilation album pages link back to `/releases/` (not non-existent VA artist page)
- Duplicate detection considers item type and URL (no false positives)
- Removed spurious `appears_on` artifact from cache
- Cleaned up licensing: single `LICENSE` file with dual-license header
- FAQ updated with troubleshooting section
- YouTrack project tracking (LSG)

---

### v3.1.2 — 2026-04-04

**News system (markdown-first)**
- New file-based news system: `content/news/{year}/MM-DD-slug.md` (or `.docx`)
- Homepage shows latest 10 articles with title, excerpt, date, and feature image
- Dedicated `/news/` listing page with pagination (12 per page)
- Individual article pages at `/news/{slug}/`
- Front-matter support: `title`, `excerpt`, `image` fields
- Auto-detection of feature images by slug name in year folder
- "News" nav link appears in header when articles exist
- Backward compatible: no `content/news/` folder = existing behavior unchanged

**Bug fixes**
- Fixed `albumBelongsToArtist` dropping albums with accented artist names (e.g. accented vs non-accented artist names) — NFD normalization now decomposes accents before comparison
- Fixed news article `h2`/`h3` headings inheriting section border-bottom and uppercase styling
- Fixed news item titles on listing pages inheriting section heading styles
- Fixed front-matter parsing failing on Windows CRLF line endings

---

### v3.1.1 — 2026-04-04

**Bug fixes — Enrichment fallback chain**
- Fixed Soundcharts pre-check wasting 35+ seconds retrying on rate limit — now uses a single API call with no retry
- Fixed Soundcharts quota exhaustion mid-artist not triggering immediate fallback to Spotify — previously only detected after the artist was fully processed
- Fixed Spotify label fallback blocked when SC credentials exist but quota is exhausted — guard now checks actual mode, not just credential presence
- Fixed `fetchArtistAlbums` silently returning empty on Spotify rate limit — now throws a typed error so the enricher disables Spotify for remaining artists immediately
- Fixed `fetchArtistAlbums` rate limit error crashing the enrichment run in Soundcharts mode — now caught and handled gracefully
- Fixed Spotify `limit` parameter rejected by API (HTTP 400 "Invalid limit") — removed explicit limit, uses Spotify's default page size with `data.next` pagination
- Optimized `fetchArtistAlbums` UPC fetching — batch endpoint (`/v1/albums?ids=`) replaces per-album calls, reducing Spotify API calls from ~263 to ~62 for a full enrich

**Bug fixes — Compilation handling**
- Fixed scraper classifying all unscraped label page albums as "Various Artists" — now checks actual Bandcamp artist field, only albums with artist "Various Artists"/"various" are treated as compilations
- Fixed `fetchArtistAlbums` pulling `appears_on` compilations into individual artist catalogs — reverted to `album,single` groups only
- Fixed compilation album pages not being created — renderer now generates album pages for Various Artists while skipping the artist page and grid entry
- Fixed compilation album page back-links pointing to non-existent `/artists/various-artists/` — now links to `/releases/` page
- Fixed renderer label filter excluding label Bandcamp albums without a matching homepage label — albums from `BANDCAMP_LABEL_URL` origin always included

**Bug fixes — Audit & data quality**
- Fixed duplicate album detection false positives for album+single pairs with same title (multiple artists) — now considers item type and URL
- Normalized inconsistent label names across catalog
- Removed spurious `appears_on` artifact from cache

**Data recovery**
- Restored missing album from cache backup
- Scraped and added missing EP from Bandcamp
- Added "Join the dark side, we have the music!" compilation under Various Artists

---

### v3.1.0 — 2026-04-03

**Bandcamp URL verification**
- Spotify-only albums are now automatically verified against Bandcamp by constructing URLs from the title and checking with HEAD requests
- Catches albums the Bandcamp scraper misses due to `/music` page limitations (e.g. older releases not listed)
- Bandcamp-style slug generation drops apostrophes (Heart's → hearts) matching Bandcamp's URL format

**Bandcamp scraper improvements**
- `/music` page now parses the `#pagedata` data-blob JSON for album URLs, with fallback to `<a>` tag parsing
- Finds more albums on pages where Bandcamp embeds the catalog in JSON rather than HTML links

**Enrichment pipeline restructured**
- Pipeline order: Bandcamp → Spotify (album list) → Bandcamp verification → Soundcharts → gap-fill → Discogs
- Spotify builds the album catalog with title matching, Soundcharts enriches without adding extra releases
- Automatic cache backup before `--artist` re-scrape and `--enrich` operations

**Documentation**
- New "New release workflow" section in README
- Updated enrichment pipeline documentation

---

### v3.0.1 — 2026-04-03

**Bug fixes**
- Fixed artwork resolution for duplicate-title albums (e.g. self-titled album + EP) — merger now checks URL-derived and year-deduped content folder slugs
- Fixed missing label URLs — labels known from other albums (e.g. known from other albums) now get their Discogs link across the catalog
- Fixed `--sync-youtube --artist` triggering a Bandcamp re-scrape instead of filtering YouTube sync
- Fixed CLI argument parsing for `--sync-youtube`, `--sync-elasticstage`, `--cleanup` — no longer exits early, allows combining with `--artist`

**Improvements**
- Automatic cache backup before destructive operations (`--artist` re-scrape, `--enrich`) — saved as `cache.backup.{timestamp}.json`
- `--sync-youtube --artist "Name"` — sync YouTube videos for a single artist only

---

### v3.0.0 — 2026-04-03

**Soundcharts API integration**
- Soundcharts replaces Spotify/iTunes/Deezer/Tidal as the primary enrichment source when credentials are configured
- All streaming links (Spotify, Apple Music, Deezer, Tidal, Amazon Music, YouTube, SoundCloud) fetched in 1 API call per artist + 2 per album
- Album metadata: UPC, label, distributor, copyright (P-line) from Soundcharts
- Social media links auto-populated: Facebook, Instagram, TikTok, X/Twitter, Linktree
- Discovery links: Genius, Last.fm, MusicBrainz
- Upcoming shows/tour dates from Soundcharts events endpoint, rendered on artist pages
- Bandsintown and Songkick "More dates" links on artist pages
- Gap-fill: iTunes/Deezer/Tidal called only for links Soundcharts didn't return
- Legacy mode: full existing pipeline runs when Soundcharts credentials are absent
- Quota tracking: logs remaining credits, warns below 100, stops at 0
- Incremental: skips already-enriched artists/albums, only processes new or changed data

**Single-artist enrichment**
- `--enrich --artist "Name"` enriches a single artist without processing the full roster
- `--enrich --artist "Name" --refresh` forces re-enrichment (clears Soundcharts UUIDs)

**Artist pages**
- Unified links section: website + social media links with branded icons, then streaming links
- "Upcoming Shows" section with date, venue, city, country, festival badges
- Social links merged from both Bandcamp and Soundcharts (no duplicates)

**Bandcamp scraper rewrite**
- Replaced the original bandcamp-scraper library (MIT) with a native implementation (GPL-3.0)
- New `src/bandcamp.js` using native `https` + `cheerio` with async/await
- Removed `lib/`, `schemas/`, `spec/` directories and `LICENSE-MIT`
- Dropped dependencies: `tinyreq`, `scrape-it`, `ajv`, `json5`, `linez`, `jasmine`
- Codebase is now fully GPL-3.0

**Content & enrichment tools**
- `--cleanup` command to report orphaned content folders not matching any album in cache
- `links.json` support for manual artist link overrides (social, streaming, websites)
- Album discovery from Soundcharts — releases not on Bandcamp are automatically added (matched by title, UPC, and Soundcharts UUID)
- Fuzzy title matching for dedup (strips Single/Remastered suffixes, preserves Deluxe/Remixes/EP)

**UI fixes**
- Mobile navigation scroll fix (max-height + overflow-y on mobile nav)
- "Built with Label Site Generator" footer credit with GitHub link

---

### v2.7.0 — 2026-04-02

**Multi-label support**
- Each label on a release now links to its own Discogs page (previously all labels shared the first label's URL)
- `labelUrls` array added to the data model — carries per-label Discogs URLs through enricher → cache → merger → templates
- Album pages render each label as a separate link (or plain text when no URL exists), separated by ` / `
- Merger normalizes old cache entries automatically — existing `labelUrl` string becomes `[url, null, …]` so no re-enrichment is required
- Enricher collects labels from all versions of a master release, capturing co-releasing labels across pressings
- Extracted `buildLabelData` as a pure function for testability
- Property-based tests (fast-check) for enricher consistency, URL distinctness, dedup/exclusion, template rendering, format filter, and merger normalization
- Unit tests for edge cases (single label, mixed null URLs, old/new cache formats, empty label name)

---

### v2.6.0 — 2026-04-03

**Label enrichment**
- Spotify label extraction from copyright P-line (label field removed in Spotify Feb 2026 API changes)
- 172 of 181 albums now have label names
- Copyright prefix cleanup: strips `(C)`, `(P)`, `©`, `℗`, year, catalog numbers
- `HOMEPAGE_LABELS` env var — filter which labels' releases appear on homepage and releases page
- Albums without a label still shown (benefit of doubt)

**Bug fixes**
- Fixed wrong Discogs matches for short artist names — marked as checked to prevent re-fetch
- Discogs enricher skips albums marked as `discogsChecked`

---

### v2.5.2 — 2026-04-03

**SEO improvements**
- JSON-LD on all pages: `WebSite` (index), `CollectionPage` (releases), `WebPage` (static pages), `MusicGroup` (artists), `MusicAlbum` (albums)
- Video sitemap entries with YouTube thumbnails, titles, and player URLs
- Sitemap namespace extended with `video:` schema

**Bug fixes**
- Newsletter form: "Stay in the loop" heading now hides after submission, only success message shown
- Discogs title search re-enabled as fallback for label names (physical formats still UPC-only)
- Short artist names (e.g. very short names) require exact match in Discogs results

---

### v2.5.1 — 2026-04-03

**Bug fixes**
- Fixed wrong Discogs matches for short artist names — short artist names (1-2 chars after normalisation) now require exact match
- Label names now sourced from the physical release itself (not the master) when physical sell links exist
- Multiple labels on a release shown as `Label 1 / Label 2` instead of just the first one
- Cleared wrong Discogs matches for affected albums

---

### v2.5.0 — 2026-04-02

**Label name enrichment**
- Label names shown on album cards: `(CD, Digital — Label Name)`
- Label names shown on album pages with Discogs link: `Released: 29 January 2021 · Label Name`
- Discogs disambiguation numbers stripped from label names (e.g. `Label (3)` → `Label`)
- "Not On Label" entries filtered out
- Digital-only Discogs releases now contribute label name (without setting physical formats)
- Spotify label fallback — fills `labelName` when Discogs has no data
- Label mismatch warning when Discogs and Spotify report different labels
- Additive enrichment — existing label data never overwritten

**Other**
- Newsletter subscription form with inline AJAX, double opt-in support
- Bandcamp "video" track entries filtered from tracklists

---

### v2.4.0 — 2026-04-02

**New features**
- Newsletter subscription form on homepage (News section)
  - Inline AJAX submission — no page redirect
  - Configurable via `NEWSLETTER_ACTION_URL`, `NEWSLETTER_LIST_ID`
  - Double opt-in support (`NEWSLETTER_DOUBLE_OPTIN=true`) — shows confirmation email message
  - Honeypot spam protection
  - GDPR consent checkbox
  - Responsive layout (stacks on mobile)
- Compatible with Sendy, Listmonk, and similar subscribe endpoints

---

### v2.3.1 — 2026-04-02

**Bug fixes**
- Filtered out Bandcamp "video" entries from tracklists (36 removed from cache, merger now filters automatically)
- Content folder matching now uses cache slug first, fixing duplicate-title albums getting wrong videos/stores
- Responsive video grid: single video full width, 2+ videos in two columns
- Video items now properly fill their grid cells

---

### v2.3.0 — 2026-04-02

**New features**
- YouTube video sync (`--sync-youtube`) — searches YouTube Data API v3 for each album and creates `videos.json` files automatically
- Responsive video grid — single video shows full width, 2+ videos show in two columns
- `API-SETUP.md` — comprehensive setup guide for all external APIs (Bandcamp, Spotify, Tidal, Discogs, YouTube, MusicFetch, Google Analytics, AWS, ElasticStage)

---

### v2.2.0 — 2026-04-02

**New features**
- Album reviews/press quotes via `content/{artist}/{album}/reviews.md` — rendered as styled blockquotes under a "Press" heading on album pages
- Video grid now shows two videos per row (wider layout)

---

### v2.1.2 — 2026-04-02

**Bug fixes**
- Fixed URL normalizer regex that was truncating `bandcamp.com` to `bandcamp.co`
- Repaired 86 corrupted Bandcamp URLs in cache

---

### v2.1.1 — 2026-04-02

**Bug fixes**
- Fixed double slash in Bandcamp album URLs (e.g. `bandcamp.com//album/`)
- Scraper now normalises URLs to prevent double slashes in future scrapes
- ElasticStage sync gracefully handles JS-rendered pages, reports existing stores.json links

**UI**
- Artist bios and album descriptions now use justified text alignment

---

### v2.1.0 — 2026-04-02

**Custom physical store links**
- `PHYSICAL_STORES` env var controls which stores appear on album pages and in what order (default: `bandcamp,discogs`)
- Custom stores defined via env vars: `STORE_{ID}_URL`, `STORE_{ID}_LABEL`, `STORE_{ID}_ICON`
- URL templates support `{artist}` and `{album}` placeholders (auto URL-encoded)
- Per-album `stores.json` override for direct product URLs on specific releases
- Custom stores appear after built-in stores in the configured order

**Bandcamp physical products**
- Physical format badges (Vinyl, CD etc.) now sourced directly from Bandcamp `packages` data
- "Buy on Bandcamp" button shown in physical section when physical packages exist
- No Discogs enrichment needed for Bandcamp-sold physical releases

**Artist biography**
- Biography text now fills full page width (removed 65ch max-width constraint)

---

### v2.0.1 — 2026-04-02

**Bug fixes**
- Discogs: per-format sell links (Vinyl/CD) now correctly resolved from master release versions endpoint
- Discogs: ambiguous format strings (e.g. "Album") now resolved by fetching full release object
- Discogs: title search fallback disabled when UPC exists but returns no results — prevents wrong physical data being attached to releases sharing a title with unrelated Discogs entries
- Navigation dropdown: removed gap between nav item and dropdown that caused it to close when moving the mouse into it
- Tidal: `searchAlbum` no longer falls back to first result — requires title match to prevent wrong links
- Tidal: `lookupByUpc` now verifies returned album title matches before accepting

---

### v2.0.0 — 2026-04-01

**SEO & Analytics**
- Meta descriptions, Open Graph tags, Twitter Card tags on all pages
- JSON-LD structured data (`MusicGroup`, `MusicAlbum`, `MusicRecording`) for rich search results
- Canonical URLs on all pages
- Auto-generated `sitemap.xml` with priorities and `robots.txt`
- Google Analytics 4 integration via `GA_MEASUREMENT_ID` env var
- Dynamic copyright year in footer

**Artwork**
- `--download-artwork` flag — downloads all remote artwork to `content/{artist}/{album}/artwork.jpg`
- Artwork served locally — no dependency on external CDN URLs
- SVG placeholder image for albums without artwork
- Correct artwork resolution for duplicate-slug albums (e.g. two releases with same title)

**Discogs improvements**
- Master release detection — uses `/masters/{id}/versions` for accurate per-format sell links
- Per-format sell links: separate "Buy Vinyl on Discogs" and "Buy CD on Discogs" buttons
- Digital-only releases filtered out — no physical section shown for digital-only Discogs entries
- Release dates no longer sourced from Discogs (Bandcamp/Spotify only)
- Catalogue numbers removed from album pages

**Tidal improvements**
- Artist-level Tidal URL fetched from album relationships (no separate artist search needed)
- `--tidal-only` flag — re-checks Tidal links without running other enrichment
- Title verification on UPC lookup — rejects mismatched results
- `searchAlbum` requires title match — no longer falls back to first result blindly
- `tidalArtistUrl` support in `content/artists.json` for manual override

**Enrichment pipeline**
- iTunes and Deezer: title search preferred over UPC (more reliable, avoids UPC mismatches)
- Concurrent enrichment — iTunes, Deezer, Tidal, MusicFetch run in parallel per album
- Discogs throttle reduced to 1100ms (from 2000ms) with shared global rate limiter
- Bandcamp-only releases preserved when Spotify rebuilds album list
- Artist field validation prevents cross-artist album contamination
- Improved album type matching (album/EP/single) for Spotify ↔ Bandcamp pairing

**Album cards (homepage, artist pages, releases page)**
- Format availability shown: `(Digital)`, `(Vinyl, Digital)`, `(CD, Vinyl, Digital)` etc.
- Release date shown on homepage and artist page album cards

**Videos**
- `videos.json` support — add YouTube links manually per album in `content/{artist}/{album}/videos.json`
- Discogs video import removed (unreliable)

**AWS deployment**
- `--deploy` flag — syncs `dist/` to S3 and creates CloudFront invalidation
- `AWS_S3_BUCKET`, `AWS_S3_REGION`, `AWS_CLOUDFRONT_DISTRIBUTION_ID` env vars
- CloudFront invalidation output suppressed, single log line with invalidation ID

**Bug fixes**
- Fixed duplicate slug collision for albums with same title (appends release year)
- Fixed artwork path resolution for deduplicated slugs
- Fixed cross-artist album contamination (releases from one artist appearing under another)
- Fixed Tidal artist links pointing to album URLs
- Fixed 1985 placeholder dates from Discogs
- Fixed `Content-Type` header for Tidal API requests

---

### v1.0.0 — 2026 (Initial Label Site Generator release)

**Core pipeline**
- Static site generator for Bandcamp music labels
- Bandcamp API integration for label roster (OAuth2 client_credentials)
- JSON cache (`cache.json`) — incremental scraping, skip Bandcamp on re-runs
- Single-artist refresh (`--artist <name>`)
- `albumBelongsToArtist()` filter — prevents cross-artist album contamination
- NFD slug normalisation

**Streaming link enrichment (`--enrich`)**
- Spotify, iTunes/Apple Music, Deezer, Tidal, Discogs, MusicFetch
- `content/artists.json` — Spotify artist URL map
- `--init-artists` — auto-generates `artists.json`

**Content system**
- Artist bios (Markdown or Word .docx), photos, gallery images, album artwork
- Dynamic static pages from `content/pages/`
- `--init-content` — scaffolds content folders

**Design**
- Brand colours `#0c0032` / `#cacadb`
- Hero banners, artist photo gallery with lightbox
- Physical release badges, streaming links, YouTube video embeds
- Font Awesome 6, responsive layout
