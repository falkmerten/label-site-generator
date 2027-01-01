'use strict'

const { mergePastEvents, groupByYear, syncPastEvents, withOwnShows, formatShowDate } = require('../../src/liveHistory')

const ev = (date, venueName, cityName, extra = {}) => ({ date, venueName, cityName, countryCode: 'SE', ...extra })

describe('liveHistory', () => {
  test('merge: Bandsintown replaces the stored list (deleted shows go), drops future dates and duplicates', () => {
    const stored = [ev('2015-05-01', 'Club One', 'City A', { eventId: '1' }), ev('2017-01-12', 'Other Band Club', 'City D', { eventId: '8' })]
    const fresh = [
      ev('2015-05-01', 'Club One', 'City A', { eventId: '1' }),
      ev('2015-05-01', 'Club One ', 'City A', { eventId: '99' }), // same show, other id
      ev('2018-03-02', 'Hall Two', 'City A', { eventId: '2' }),
      ev('2030-01-01', 'Future Hall', 'Oslo', { eventId: '3' })
    ]
    const out = mergePastEvents(stored, fresh, '2026-11-21')
    expect(out.map((e) => e.eventId)).toEqual(['2', '1'])
  })

  test('merge: an empty fetch (API error) keeps the stored list', () => {
    const stored = [ev('2015-05-01', 'Club One', 'City A', { eventId: '1' })]
    expect(mergePastEvents(stored, [], '2026-11-21')).toHaveLength(1)
  })

  test('groupByYear: years newest first, festival names, counts', () => {
    const g = groupByYear([
      ev('2019-08-02', 'Agra', 'City B', { countryCode: 'DE', type: 'festival', name: 'Wave-Gotik-Treffen' }),
      ev('2019-03-01', 'Klubb', 'Malmö'),
      ev('2012-10-10', 'Club', 'Oslo', { countryCode: 'NO' })
    ])
    expect(g.total).toBe(3)
    expect(g.countries).toBe(3)
    expect(g.since).toBe('2012')
    expect(g.years.map((y) => y.year)).toEqual(['2019', '2012'])
    expect(g.years[0].shows[0]).toMatchObject({ venue: 'Agra', city: 'City B', country: 'DE', festival: 'Wave-Gotik-Treffen' })
    expect(g.years[0].shows[1].festival).toBeNull()
  })

  test('sync: only artists with a Bandsintown config, filter by slug, past date requested', async () => {
    const cache = { artists: [{ name: 'Artist Name', slug: 'artist-name' }, { name: 'Other', slug: 'other' }, { name: 'No Bit', slug: 'no-bit' }] }
    const config = { artists: { 'artist-name': { links: { bandsintown: { appId: 'a', artistId: '12345' } } }, other: { links: { bandsintown: { appId: 'b', artistId: '2' } } } } }
    const calls = []
    const fetch = async (name, appId, id, date) => { calls.push([name, id, date]); return [ev('2016-01-01', 'Venue', 'Town')] }
    const r = await syncPastEvents(cache, config, { only: ['artist-name'], today: '2026-11-21', fetch })
    expect(calls).toEqual([['Artist Name', '12345', 'past']])
    expect(r).toEqual([{ artist: 'Artist Name', fetched: 1, total: 1 }])
    expect(cache.artists[0].pastEvents).toHaveLength(1)
    expect(cache.artists[1].pastEvents).toBeUndefined()
  })
})

describe('own shows (content/{artist}/live-history.json)', () => {
  test('are added to the Bandsintown archive, newest first', () => {
    const out = withOwnShows([ev('2013-05-20', 'Open Air', 'City B')], [ev('2012-09-15', 'Venue Three', 'City C'), ev('2009', 'Bar Four', 'City A')])
    expect(out.map((e) => e.date)).toEqual(['2013-05-20', '2012-09-15', '2009'])
  })

  test('a show on the same day in the same city stays the Bandsintown entry', () => {
    const out = withOwnShows([ev('2012-09-08', 'Summer Fest', 'City B', { eventId: '1' })], [ev('2012-09-08', 'Summer Festival', 'City B')])
    expect(out).toHaveLength(1)
    expect(out[0].eventId).toBe('1')
  })

  test('year-only shows sort after the dated shows of their year and keep note and approx', () => {
    const g = groupByYear([ev('2009', 'Bar Five', 'City A'), ev('2009-05-30', 'Open Air', 'City B', { note: 'first show abroad', approx: true })])
    expect(g.years[0].shows.map((s) => s.date)).toEqual(['2009-05-30', '2009'])
    expect(g.years[0].shows[0]).toMatchObject({ note: 'first show abroad', approx: true })
  })

  test('formatShowDate handles full dates, year-month, year and approximate dates', () => {
    expect(formatShowDate('2009')).toBe('2009')
    expect(formatShowDate('2011-06', true)).toMatch(/^c\. Jun 2011$/)
    expect(formatShowDate('2012-09-15')).toMatch(/^15 Sept? 2012$/)
  })
})

describe('syncPastEvents legacy config (LSG-185)', () => {
  const fs = require('fs')
  const os = require('os')
  const path = require('path')
  const { syncPastEvents } = require('../../src/liveHistory')
  test('falls back to content/{slug}/bandsintown.json', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lsg-live-'))
    fs.mkdirSync(path.join(dir, 'artist-name'))
    fs.writeFileSync(path.join(dir, 'artist-name', 'bandsintown.json'), JSON.stringify({ app_id: 'site', artist_name: 'Artist Name Official' }))
    const calls = []
    const fetch = async (...a) => { calls.push(a); return [{ date: '2020-01-01', venueName: 'Club', cityName: 'City' }] }
    const cache = { artists: [{ name: 'Artist Name' }] }
    const r = await syncPastEvents(cache, {}, { fetch, contentDir: dir, today: '2027-01-01' })
    expect(calls).toEqual([['Artist Name Official', 'site', undefined, 'past']])
    expect(r[0].total).toBe(1)
  })
})
