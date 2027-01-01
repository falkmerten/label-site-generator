'use strict'

// Bandcamp bandLink name → unified socialLinks key.
const BAND_LINK_SOCIAL_MAP = {
  facebook: 'facebook',
  instagram: 'instagram',
  tiktok: 'tiktok',
  'x.com': 'twitter',
  twitter: 'twitter',
  'linktr.ee': 'linktree'
}

/**
 * Merges Bandcamp-sourced bandLinks into artist.socialLinks, without
 * overwriting existing keys. Bandcamp links thus take priority over later
 * gap fills (Bandsintown at build time), as long as this runs BEFORE them.
 *
 * Idempotent: the `!socialLinks[key]` guard makes a repeat call a no-op.
 * Called by the enrich run (src/enricher.js) and by the build before the
 * Bandsintown backfill (src/generator.js). Ported from Pro (LSG-184).
 *
 * @param {object} artist - artist object (mutated: artist.socialLinks)
 */
function mergeBandLinksIntoSocial (artist) {
  if (!artist) return
  artist.socialLinks = artist.socialLinks || {}
  for (const bl of (artist.bandLinks || [])) {
    const blName = (bl && bl.name ? bl.name : '').toLowerCase()
    const socialKey = BAND_LINK_SOCIAL_MAP[blName]
    if (socialKey && bl.url && !artist.socialLinks[socialKey]) {
      artist.socialLinks[socialKey] = bl.url
    }
  }
}

module.exports = { BAND_LINK_SOCIAL_MAP, mergeBandLinksIntoSocial }
