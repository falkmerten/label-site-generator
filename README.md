# Label Site Generator

**v6.0.0** — Static website generator for independent music labels and bands. Supports multiple data sources (Bandcamp, Internet Archive), enriches with streaming links, generates a complete branded website.

[Quickstart](QUICKSTART.md) | [Full Documentation](https://github.com/falkmerten/label-site-generator/wiki)

> **Active development** (since 31 December 2026): Label Site Generator is developed further as a full command-line tool. v6.0.0 (1 January 2027) took over the label features of the commercial line. The latest release receives bugfixes and security fixes; new features follow as separate issues.

---

## Features

- **One-command setup**: Run `node generate.js`, choose your data source, get a website
- **Two site modes**: `label` (multi-artist roster) or `artist` (single band website)
- **Built-in themes**: `standard` (light), `dark`, `bandcamp` (auto-colors from your page)
- **Single config file**: All content configuration in `content/config.json` (auto-generated on first run)
- **Multiple data sources**: Bandcamp (default), Internet Archive (CC-licensed catalogs)
- Streaming link enrichment (Spotify, Apple Music, Deezer, Tidal, YouTube Music; Amazon Music and SoundCloud via MusicFetch, smartlinks or by hand)
- Automatic gap-fill via YouTube Music, iTunes and Deezer (no API key needed), Tidal and MusicFetch optional
- **Safe refresh**: `--scrape` only adds; everything else Bandcamp changed goes to a deviation list you accept or dismiss
- **Release overrides**: correct title, slug, type, formats or labels per release; old URLs redirect
- Streaming links from your own smartlink pages (Feature.fm, LabelCaster, Linkfire, Makewaves)
- Exact Apple Music links by UPC with a MusicKit key (optional)
- Live history (concert archive) from past Bandsintown shows plus your own list
- `llms.txt` for label sites, next to sitemap and RSS feed
- Artist metadata from Last.fm (bios, listener stats, tags, similar artists)
- Physical release data from Discogs (Vinyl, CD, Cassette, sell links)
- Tour dates from Bandsintown (fetched on every build, no API key needed)
- Newsletter integration (Sendy, Listmonk, Keila) with auto-campaign drafts
- Ghost CMS for news (headless mode with local file fallback)
- SEO optimized (JSON-LD, Open Graph, sitemap, RSS feed)
- One-command deploy to AWS S3 + CloudFront

---

## Quick Start

```bash
git clone https://github.com/falkmerten/label-site-generator.git
cd label-site-generator
npm install
```

Needs Node.js 20.19+ or 22.12+ (Node 24 LTS recommended). Run:

```bash
node generate.js
```

The interactive onboarding asks for your data source:

1. **Bandcamp** — paste your Bandcamp URL (default, most common)
2. **Internet Archive** — enter a collection identifier (for netlabels / CC catalogs)
3. **Spotify** — listed, but not implemented yet

After source selection, the generator detects your account type, asks a few questions (theme, extra artists), scrapes your catalog, creates `content/config.json`, and builds a complete website to `dist/`.

Use `--yes` to skip prompts (non-interactive mode, requires `BANDCAMP_URL` in `.env`). Without a terminal (CI, cron, piped input) the generator behaves as if `--yes` were given, except `--scrape --full`, which still needs `--yes`.

---

## Data Sources

| Source | Use case | Config |
|--------|----------|--------|
| **Bandcamp** (default) | Labels and bands with a Bandcamp page | `source.primary: "bandcamp"` |
| **Internet Archive** | Netlabels, CC-licensed catalogs, archive collections | `source.primary: "archive.org"` |

Internet Archive mode supports three strategies:
- **primary** — IA as sole data source (no Bandcamp needed)
- **secondary** — merge IA releases with Bandcamp catalog
- **archive** — fill gaps only (releases not on Bandcamp)

Set `source.ccOnly: true` to skip non-Creative Commons releases.

---

## Configuration

### `.env` — Secrets only

| Variable | Required | Description |
|---|---|---|
| `BANDCAMP_URL` | For Bandcamp source | Your Bandcamp page URL |
| `SPOTIFY_CLIENT_ID` / `SECRET` | No | For streaming link enrichment |
| `LASTFM_API_KEY` | No | For artist bios, tags, listener stats |
| `DISCOGS_TOKEN` | No | For physical release data |
| `TIDAL_CLIENT_ID` / `SECRET` | No | For Tidal links |
| `APPLE_MUSIC_TEAM_ID` / `KEY_ID` / `PRIVATE_KEY_FILE` | No | Apple Music API, exact links by UPC (without it: iTunes Search) |
| `APPLE_MUSIC_STOREFRONT` | No | One storefront for Apple Music links, e.g. `us` |
| `SYNC_BUCKET` or `SYNC_DIR` | No | For workspace sync (--sync-up/--sync-down) |
| `AWS_S3_BUCKET` / `AWS_CLOUDFRONT_DISTRIBUTION_ID` | No | For deployment |

Internet Archive requires no API credentials.

### `content/config.json` — Site configuration

Auto-generated on first run. Key sections:

```json
{
  "site": {
    "name": "Your Label",
    "url": "https://www.your-label.com/",
    "mode": "label",
    "theme": "standard"
  },
  "source": {
    "primary": "bandcamp",
    "url": "https://your-label.bandcamp.com/",
    "accountType": "label"
  },
  "artists": { },
  "stores": ["bandcamp"],
  "newsletter": { "provider": null },
  "releaseOverrides": { }
}
```

`releaseOverrides` holds manual per-release corrections (title, slug, type, formats, labels), keyed by Bandcamp release id. A changed slug gets a redirect from the old URL. See the wiki page Configuration.

---

## CLI

```bash
node generate.js                    # Generate from cache (offline, fast, ~2s)
node generate.js --scrape           # Refresh from data source (only adds; changes go to the deviation list)
node generate.js --deviations       # What Bandcamp changed; --accept / --dismiss
node generate.js --scrape --full    # Full re-scrape (Bandcamp overwrites its fields)
node generate.js --enrich           # Add streaming links (Spotify + Last.fm + gap-fill)
node generate.js --scrape --enrich  # Full update
node generate.js --deploy           # Generate + deploy to S3
node generate.js --sync-live-history # Store past Bandsintown shows (concert archive)
node generate.js --sync-up          # Upload workspace to S3 (backup/multi-machine)
node generate.js --sync-down        # Download workspace from S3
node generate.js --rollback         # Restore the latest cache backup
node generate.js --migrate          # Convert v4 config files to config.json
```

### Filters

```bash
node generate.js --scrape --artist "Name"   # Refresh one artist
node generate.js --enrich --artist "Name"   # Enrich one artist
node generate.js --enrich --force           # Re-enrich already-enriched albums
```

Run `node generate.js --help` for the full list.

---

## Enrichment

The enrichment pipeline adds streaming links and metadata to your albums:

**Spotify** → **YouTube Music** → **Last.fm** → **Apple Music/Deezer/Tidal** → **Discogs**

- **Spotify** (requires API key) — Spotify links, album matching, UPCs with `--force`
- **Smartlinks** (`content/smartlinks.json`) — links from your own smartlink pages
- **Apple Music** — iTunes Search (no key) or the Apple Music API by UPC (MusicKit key)
- **Deezer** (automatic, no key) and **Tidal** (requires API key)
- **MusicFetch** (optional, RapidAPI key) — Amazon Music, SoundCloud and other links
- **YouTube Music** (automatic, no key) — YouTube Music search fallback
- **Last.fm** (requires API key, free) — Artist bios, listener stats, genre tags, similar artists
- **Discogs** (requires token) — Physical formats, sell links

**Bandsintown** events are fetched on every build, not by `--enrich`; `--sync-live-history` stores past shows.

SoundCloud and setlist.fm are not queried: their API terms do not allow storing the data on a label site. SoundCloud links can be set by hand or come from smartlink pages.

See [API-SETUP.md](API-SETUP.md) for credential setup.

---

## Themes

Set `site.theme` in `config.json` (or choose during first-run prompt):

- **`standard`** — Clean light theme
- **`dark`** — Dark background, light text
- **`bandcamp`** — Auto-extracts colors from your Bandcamp page

Custom CSS: Place `style.css` in `content/global/` to override the theme entirely.

---

## Deployment

```bash
node generate.js --deploy
```

Generates the site, syncs `dist/` to S3, and invalidates CloudFront. Requires `AWS_S3_BUCKET` and `AWS_CLOUDFRONT_DISTRIBUTION_ID` in `.env`.

---

## Source Modules

| Module | Purpose |
|--------|---------|
| `generate.js` | CLI entry point |
| `src/generator.js` | Pipeline orchestrator |
| `src/scraper.js` | Bandcamp scraper (config-aware) |
| `src/refreshArtist.js` | Single-artist scrape, full re-scrape field preservation |
| `src/appleMusic.js` | Apple Music API by UPC (opt-in, MusicKit key, ES256 developer token); iTunes Search without a key |
| `src/liveHistory.js` | Concert archive: Bandsintown past events (`--sync-live-history`) plus own shows from `content/{artist}/live-history.json` |
| `src/llmsTxt.js` | `llms.txt` for label sites: roster, latest releases, news, contact (after llmstxt.org) |
| `src/smartlinks.js` | Streaming links from the label's smartlink pages (`content/smartlinks.json`: Feature.fm, LabelCaster, Linkfire, Makewaves), tracking removed |
| `src/socialLinks.js` | Bandcamp band links (Facebook, Instagram, TikTok, X, Linktree) fill empty social links |
| `src/externalLinks.js` | Links to other hosts open in a new tab (`target="_blank" rel="noopener"`) on every page |
| `src/releaseOverrides.js` | Manual per-release corrections from `config.json` (title, slug, type, formats, labels) |
| `src/releaseOwnership.js` | A release belongs to its main artist only (Spotify, Bandcamp band pages) |
| `src/matchArtist.js` | Cached artist for a scraped one (URL, then name; name for split band accounts) |
| `src/refreshMerge.js` | Refresh: Bandcamp only adds, other changes become deviations |
| `src/deviations.js` | Deviation list `content/deviations.json` (`--deviations`, `--accept`, `--dismiss`) |
| `src/mergeTracks.js` | Keeps track ISRCs, credits and Spotify-only tracks on re-scrape |
| `src/normKey.js` | Comparison key for names and titles |
| `src/prompt.js` | Interactive CLI prompt |
| `src/archive.js` | Internet Archive data source |
| `src/enricher.js` | Enrichment pipeline (Spotify/Last.fm/Discogs) |
| `src/lastfm.js` | Last.fm API (bios, tags, listener stats, similar artists) |
| `src/youtubeMusic.js` | YouTube Music album search |
| `src/bandsintown.js` | Bandsintown API (live events, fan engagement) |
| `src/sync.js` | Workspace sync (S3 upload/download) |
| `src/configLoader.js` | Config loading with legacy fallback |
| `src/configGenerator.js` | Auto-generates config.json from scrape |
| `src/configValidator.js` | JSON Schema validation |
| `src/rateLimiter.js` | Per-service rate limiting with backoff |
| `src/migrator.js` | v4 → v5 config migration |
| `src/themeResolver.js` | Theme CSS resolution |
| `src/renderer.js` | Nunjucks template rendering |
| `src/templateFilters.js` | Nunjucks filters (`nl2br` escapes, `jsonld` for JSON-LD blocks) |
| `src/escapeHtml.js` | HTML escaping and http(s)-only URL check |
| `src/decodeEntities.js` | HTML entity decoder for scraped text |
| `src/merger.js` | Cache + content override merging |
| `src/assets.js` | Asset copying + image optimization |

---

## Support

If you find this tool useful for your label or band, you can support the ongoing work behind it.

[Support via Buy Me a Coffee](https://buymeacoffee.com/aenaosrecords) | [Support via PayPal](https://paypal.me/afmusic)

---

GPL-3.0-or-later — see [LICENSE](LICENSE). Websites generated with it may be published under any terms (additional permission in [LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md#generated-websites-additional-permission-gpl-30-section-7)). A commercial license is also available, see [LICENSE-COMMERCIAL.md](LICENSE-COMMERCIAL.md). Contributions need the Contributor License Agreement in [CONTRIBUTING.md](CONTRIBUTING.md).
