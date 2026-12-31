'use strict'

const { spawnSync } = require('child_process')
const fs = require('fs')
const os = require('os')
const path = require('path')

const GENERATE = path.join(__dirname, '..', '..', 'generate.js')
let dir

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-cache-')) })
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }) })

test('builds a site from the cache without scraping', () => {
  fs.mkdirSync(path.join(dir, 'content'))
  fs.writeFileSync(path.join(dir, 'content', 'config.json'), JSON.stringify({
    site: { name: 'Label Name', mode: 'label', theme: 'standard' },
    source: { primary: 'bandcamp', url: 'https://label-name.bandcamp.com/', accountType: 'label' },
    artists: {}
  }))
  fs.writeFileSync(path.join(dir, 'cache.json'), JSON.stringify({ artists: [{ name: 'Artist Name', url: 'https://artist.example.com', albums: [] }] }))

  const run = spawnSync(process.execPath, [GENERATE, '--yes'], { cwd: dir, encoding: 'utf8', timeout: 60000 })

  expect(run.stdout + run.stderr).not.toContain("Cannot access 'siteConfig' before initialization")
  expect(run.status).toBe(0)
  expect(fs.existsSync(path.join(dir, 'dist', 'index.html'))).toBe(true)
}, 70000)
