# API Setup

The Label Site Generator works without any API credentials — you get a complete website from Bandcamp data alone. APIs add streaming links and metadata.

## Data Sources

The generator supports multiple primary data sources (set in `config.json` → `source.primary`):

- **Bandcamp** (default) — Scrapes your Bandcamp page for artist/album data
- **Archive.org** — Fetches CC-licensed releases from Internet Archive collections (no API credentials needed)
- **Spotify** — listed in the onboarding, but not implemented yet

Internet Archive requires no API key, no authentication, and no rate limit configuration. Just set `source.primary: "archive.org"` and provide a collection identifier in `source.collection`.

## Enrichment Priority

1. **Spotify** (recommended) — Streaming links and album matching. Free developer tier is sufficient.
2. **Last.fm** (recommended) — Artist bios, listener stats, genre tags, similar artists. Free, unlimited.
3. **Discogs** — Physical release formats and sell links. Complements Spotify + Last.fm.
4. **Bandsintown** — Live events and tour dates. No API key needed (automatic).

## Spotify (streaming links)

Free tier is sufficient. ~3-5 API calls per artist.

1. Go to [developer.spotify.com/dashboard](https://developer.spotify.com/dashboard)
2. Create an app (any name, any description)
3. Copy Client ID and Client Secret

```env
SPOTIFY_CLIENT_ID=your_client_id
SPOTIFY_CLIENT_SECRET=your_client_secret
```

```bash
node generate.js --enrich
```

**Note**: The generator uses a lightweight approach — it fetches the album list from your Spotify artist page and matches titles to your Bandcamp albums. Combined with Last.fm for artist metadata, this covers most enrichment needs.

**Tip**: Add Spotify artist URLs to `config.json` (`links.spotify`) to skip the search step and save API calls.

**Spotify Developer Terms (from 7 January 2027)**: only Spotify IDs and URLs may be stored; Spotify content such as cover art, artist images and other metadata may not be kept. The generator therefore no longer downloads Spotify artist images or covers: artwork comes from Bandcamp or your own files. Release dates, labels and track lists read from Spotify are still written to `cache.json`; check the Terms for your use, the safe setup is to keep such facts in `content/` and use Spotify for links. Development Mode (now "Personal") is for personal, non-commercial use; a label site may need the Business tier.

## Last.fm (artist metadata — recommended)

Provides artist bios, listener/play count stats, genre tags, and similar artist recommendations. Free, unlimited API access.

1. Go to [last.fm/api/account/create](https://www.last.fm/api/account/create)
2. Log in with your Last.fm account (or create one)
3. Fill in the application form (any name, e.g. "Label Site Generator")
4. Copy your **API Key**

```env
LASTFM_API_KEY=your_api_key
```

```bash
node generate.js --enrich
```

No rate limit concerns for typical label usage. Last.fm allows up to 5 requests/second.

## Discogs (physical releases)

Adds physical format information (Vinyl, CD, Cassette) and Discogs sell links.

1. Go to [discogs.com/settings/developers](https://www.discogs.com/settings/developers)
2. Generate a personal access token

```env
DISCOGS_TOKEN=your_token
```

## Tidal (streaming links)

Adds Tidal streaming links. Requires a free developer account.

1. Go to [developer.tidal.com](https://developer.tidal.com)
2. Create an application
3. Copy Client ID and Client Secret

```env
TIDAL_CLIENT_ID=your_client_id
TIDAL_CLIENT_SECRET=your_client_secret
```

## Apple Music API (exact links — optional)

Without a key, Apple Music links come from the keyless iTunes Search API. With a MusicKit key (Apple Developer Program, paid) the enrich run asks the Apple Music API by UPC first.

```env
APPLE_MUSIC_TEAM_ID=your_team_id
APPLE_MUSIC_KEY_ID=your_key_id
APPLE_MUSIC_PRIVATE_KEY_FILE=/path/to/AuthKey_XXXXXXXXXX.p8
APPLE_MUSIC_STOREFRONT=us
```

Only album and artist URLs are stored.

## Smartlinks (your own smartlink pages)

No credentials. List your Feature.fm, LabelCaster, Linkfire or Makewaves pages in `content/smartlinks.json`; `--enrich` fills the streaming links from them and removes tracking parameters:

```json
{ "artist-slug": { "release-slug": "https://ffm.to/your-link" } }
```

## Bandsintown (live events — automatic)

Fetches artist events and tour dates from Bandsintown. No API key required — the generator queries the public Bandsintown API on every build for artists with `links.bandsintown` (`appId`, `artistId`) in `config.json` or a `bandsintown.json` file.

Create `content/{artist-slug}/bandsintown.json`:

```json
{
  "app_id": "your-site-name",
  "artist_name": "Artist Name"
}
```

Both fields are required.

Events are merged with local `tourdates.json` entries (deduplicated by date + city). Fan engagement CTAs (Follow, RSVP, Notify Me) are shown on artist pages when events are available.

`node generate.js --sync-live-history [--artist "Name"]` stores past shows for the Live History section. Shows Bandsintown does not have go into `content/{artist-slug}/live-history.json` (format: [wiki, API Setup](https://github.com/falkmerten/label-site-generator/wiki/API-Setup)).

## YouTube (video embeds)

Enables YouTube video embedding and channel sync on artist pages.

1. Go to [console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials)
2. Create a project and enable the YouTube Data API v3
3. Create an API key

```env
YOUTUBE_API_KEY=your_api_key
```

## Gap-Fill APIs

During `--enrich`, the generator queries these services to fill streaming links that Spotify didn't return:

- **YouTube Music** — album search (free, no auth)
- **Apple Music / iTunes** — UPC lookup via iTunes Search API (free, no auth)
- **Deezer** — UPC lookup via Deezer public API (free, no auth)
- **MusicFetch** — Amazon Music, SoundCloud and other platform links (optional, needs `MUSICFETCH_RAPIDAPI_KEY`)

SoundCloud and setlist.fm are not queried: their API terms do not allow storing the data on a label site.

These run automatically after Spotify enrichment. If a link is already present, the gap-fill skips it.

Songlink/Odesli was removed in v5.2.10: Odesli closed its keyless API on 31 July 2026. `"songlink"` in `source.enrichment` is still accepted but does nothing.

## Ghost CMS (news)

Optional headless CMS for news articles. When configured, Ghost is the exclusive news source. Falls back to local `content/news/` files if Ghost is unavailable.

1. Set up a Ghost instance (self-hosted or Ghost Pro)
2. Create a Custom Integration in Ghost Admin → Integrations
3. Copy the Content API Key

```env
GHOST_URL=https://news.your-label.com
GHOST_CONTENT_API_KEY=your_content_api_key
```

## Newsletter (Keila / Sendy / Listmonk)

Configure in `content/config.json`:

```json
"newsletter": {
  "provider": "keila",
  "actionUrl": "https://news.your-label.com",
  "formId": "nfrm_xxxxx"
}
```

API credentials for campaign auto-creation (optional):

```env
NEWSLETTER_API_TOKEN=your_api_token
```

## AWS Deployment

```env
AWS_S3_BUCKET=your-bucket-name
AWS_S3_REGION=eu-central-1
AWS_CLOUDFRONT_DISTRIBUTION_ID=EXXXXXXXXX
```

Requires AWS CLI configured with appropriate credentials (`aws configure`).

## Workspace Sync (S3)

Sync your workspace data (cache, content, config) to S3 or a local folder for backup or multi-machine workflows.

```env
SYNC_BUCKET=your-storage-bucket   # S3 backend
# or
SYNC_DIR=D:/lsg-sync              # local/network folder
```

```bash
node generate.js --sync-up      # Upload workspace to S3
node generate.js --sync-down    # Download workspace from S3
```

Uses a separate bucket from deployment (`AWS_S3_BUCKET` is for the website, `SYNC_BUCKET` is for data sync). AWS CLI must be configured with appropriate credentials.

## Rate Limiting

The generator handles rate limits automatically:
- **Spotify**: 600ms between calls, exponential backoff on 429
- **Last.fm**: 200ms between calls (limit: 5 req/sec)
- **Tidal**: 600ms between calls
- **Discogs**: 1000ms between calls
- **iTunes/Deezer/MusicFetch**: 300ms between calls (generous public limits)

No configuration needed. If a rate limit is hit, the generator waits and retries. If retries are exhausted for one album, it skips and continues.

## Enrichment Tiers

| Tier | APIs | What you get |
|------|------|-------------|
| None | — | Complete website with Bandcamp links only |
| Basic | Spotify | + Spotify, Apple Music, Deezer, YouTube Music links (via gap-fill) |
| Recommended | Spotify + Last.fm + Discogs + Tidal | + All streaming links, bios, tags, listener stats, physical formats, live events |

YouTube Music search runs automatically at all tiers — no API key needed. Bandsintown events are fetched on every build when configured.
