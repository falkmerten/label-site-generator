'use strict'

/**
 * Deviation list: what Bandcamp changed since the last accepted state (LSG-179, ported from Pro).
 *
 * File: content/deviations.json (next to config.json; synced with content/ by --sync-up).
 *   { "updatedAt": "...", "entries": [ {
 *       id, artist, release, title, bcId, field,
 *       cached,      // last accepted Bandcamp value (compact)
 *       bandcamp,    // value Bandcamp shows now (compact)
 *       payload,     // what --accept writes into the cache entry
 *       status,      // "open" | "dismissed"
 *       firstSeen, lastSeen
 *   } ] }
 *
 * A refresh run replaces the entries of the artists it refreshed: still-detected deviations
 * are updated (firstSeen and a dismissal kept while Bandcamp shows the same value), gone ones
 * are removed (Bandcamp went back, or the entry was accepted).
 */

const fs = require('fs')
const path = require('path')
const { WATCHED } = require('./refreshMerge')
const { bcIdOf } = require('./slugs')

const FILE = 'deviations.json'

function filePath (contentDir) {
  return path.join(contentDir || './content', FILE)
}

function load (contentDir) {
  try {
    const data = JSON.parse(fs.readFileSync(filePath(contentDir), 'utf8'))
    return { updatedAt: data.updatedAt || null, entries: Array.isArray(data.entries) ? data.entries : [] }
  } catch {
    return { updatedAt: null, entries: [] }
  }
}

function save (contentDir, list) {
  const out = { updatedAt: new Date().toISOString(), entries: list.entries }
  fs.writeFileSync(filePath(contentDir), JSON.stringify(out, null, 2) + '\n')
}

const idOf = (d) => `${d.artist}/${d.bcId || d.release || norm(d.title)}/${d.field}`
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '')
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * Merges the deviations of one refresh run into the list.
 * @param {object} list - from load()
 * @param {Array} detected - from refreshMerge
 * @param {string[]} artists - slugs of the artists this run refreshed
 * @param {string} [today]
 * @param {{ unchecked?: Array<{ bcId?: string, release?: string }> }} [opts] - releases whose
 *   Bandcamp page could not be loaded in this run: their entries are kept as they are
 *   (neither resolved nor reopened), since nothing was compared
 * @returns {{ list, opened: number, kept: number, resolved: number, unchecked: number }}
 */
function merge (list, detected, artists, today = new Date().toISOString().slice(0, 10), opts = {}) {
  const scope = new Set(artists)
  const before = new Map(list.entries.map(e => [e.id, e]))
  const outside = list.entries.filter(e => !scope.has(e.artist))
  const inScope = []
  let opened = 0
  let kept = 0
  for (const d of detected) {
    const id = idOf(d)
    const prev = before.get(id)
    const entry = { id, ...d, firstSeen: prev ? prev.firstSeen : today, lastSeen: today }
    // a dismissal holds while Bandcamp shows the same value; a new value reopens it
    entry.status = prev && prev.status === 'dismissed' && same(prev.bandcamp, d.bandcamp) ? 'dismissed' : 'open'
    if (!prev || (entry.status === 'open' && prev.status !== 'open')) opened++
    else kept++
    inScope.push(entry)
  }
  const stillThere = new Set(inScope.map(e => e.id))
  const notLoaded = opts.unchecked || []
  const isUnchecked = (e) => notLoaded.some(u =>
    (u.bcId && e.bcId && String(u.bcId) === String(e.bcId)) || (u.release && e.release && u.release === e.release))
  const carried = list.entries.filter(e => scope.has(e.artist) && !stillThere.has(e.id) && isUnchecked(e))
  const resolved = list.entries.filter(e => scope.has(e.artist) && !stillThere.has(e.id) && !isUnchecked(e)).length
  return { list: { ...list, entries: [...outside, ...inScope, ...carried] }, opened, kept, resolved, unchecked: carried.length }
}

/** Entries matching a selector: an id, an id prefix ("artist/" or "artist/bcId/"), or "all". */
function select (list, selector, { artist, status = 'open' } = {}) {
  return list.entries.filter(e =>
    (status === 'any' || e.status === status) &&
    (!artist || e.artist === artist) &&
    (selector === 'all' || e.id === selector || e.id.startsWith(selector.endsWith('/') ? selector : selector + '/')))
}

function findAlbum (cache, entry) {
  const artist = (cache.artists || []).find(a => (a.slug || '') === entry.artist || norm(a.name) === norm(entry.artist))
  if (!artist) return { artist: null, album: null }
  if (!entry.release && !entry.bcId) return { artist, album: null }
  const album = (artist.albums || []).find(a =>
    (entry.bcId && bcIdOf(a) === String(entry.bcId)) || (entry.release && a.slug === entry.release))
  return { artist, album }
}

/**
 * Takes the Bandcamp value of each entry over into the cache (mutates cache).
 * @returns {{ applied: object[], missing: object[] }}
 */
function accept (cache, entries) {
  const applied = []
  const missing = []
  for (const e of entries) {
    const { artist, album } = findAlbum(cache, e)
    if (e.field.startsWith('artist.')) {
      if (!artist) { missing.push(e); continue }
      const f = e.field.slice('artist.'.length)
      artist[f] = e.payload[f]
      applied.push(e)
      continue
    }
    const w = WATCHED[e.field]
    if (!album || !w) { missing.push(e); continue }
    w.apply(album, e.payload)
    applied.push(e)
  }
  return { applied, missing }
}

/** Removes the given entries from the list (accepted) or marks them dismissed. */
function settle (list, entries, how) {
  const ids = new Set(entries.map(e => e.id))
  if (how === 'accepted') return { ...list, entries: list.entries.filter(e => !ids.has(e.id)) }
  return { ...list, entries: list.entries.map(e => ids.has(e.id) ? { ...e, status: 'dismissed' } : e) }
}

/** Human-readable lines for the console. */
function format (entries) {
  const lines = []
  let last = null
  const short = (v) => {
    const s = Array.isArray(v) ? v.join(' | ') : String(v == null ? '' : v)
    const one = s.replace(/\s+/g, ' ').trim()
    return one.length > 160 ? one.slice(0, 157) + '...' : one
  }
  for (const e of entries) {
    const head = `${e.artist} / ${e.title || e.release || '(artist)'}`
    if (head !== last) { lines.push(head); last = head }
    lines.push(`  [${e.status}] ${e.field}  (${e.id})`)
    lines.push(`      ours:     ${short(e.cached)}`)
    lines.push(`      Bandcamp: ${short(e.bandcamp)}`)
  }
  return lines
}

module.exports = { load, save, merge, select, accept, settle, format, idOf, filePath }
