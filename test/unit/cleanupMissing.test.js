'use strict'

/**
 * --cleanup lists albums a scrape no longer returned (kept with missingSince, LSG-180).
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { auditCache } = require('../../src/cleanup')

test('auditCache reports albums with missingSince', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-cleanup-'))
  const cachePath = path.join(dir, 'cache.json')
  fs.writeFileSync(cachePath, JSON.stringify({
    artists: [{
      name: 'Artist Name',
      albums: [
        { title: 'Album Title', url: 'https://band.bandcamp.com/album/a', tracks: [{ name: 'One' }] },
        { title: 'Taken Down', url: 'https://band.bandcamp.com/album/b', tracks: [{ name: 'One' }], missingSince: '2027-01-01' }
      ]
    }]
  }))
  const report = await auditCache(cachePath)
  expect(report.missingFromScrape).toEqual([
    { artist: 'Artist Name', album: 'Taken Down', url: 'https://band.bandcamp.com/album/b', missingSince: '2027-01-01' }
  ])
})
