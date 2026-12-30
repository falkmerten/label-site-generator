'use strict'

const { spawnSync } = require('child_process')
const path = require('path')

const PAGE = `<html><body><p id="band-name-location">Artist Name</p>
  <a href="/track/song-title">Song Title</a>
  <a href="/track/song-title?action=download">Buy Digital Track</a>
  <a href="/album/album-title">Album Title</a></body></html>`

// Runs in a plain Node process: cheerio pulls in ESM-only packages that jest cannot load.
const SCRIPT = `
  const { getAlbumUrls } = require(${JSON.stringify(path.join(__dirname, '../../src/bandcamp'))})
  const server = require('http').createServer((req, res) => res.end(${JSON.stringify(PAGE)}))
  server.listen(0, '127.0.0.1', async () => {
    const urls = await getAlbumUrls('http://127.0.0.1:' + server.address().port)
    console.log(JSON.stringify(urls.map(u => u.replace(/^http:..[^/]+/, ''))))
    process.exit(0)
  })`

test('a release that is also linked with ?action=download is returned once', () => {
  const run = spawnSync(process.execPath, ['-e', SCRIPT], { encoding: 'utf8', timeout: 20000 })

  expect(run.stderr).toBe('')
  expect(JSON.parse(run.stdout)).toEqual(['/track/song-title', '/album/album-title'])
}, 30000)
