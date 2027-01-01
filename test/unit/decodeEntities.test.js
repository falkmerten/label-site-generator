const { decodeEntities } = require('../../src/decodeEntities')

describe('decodeEntities', () => {
  // Empty / nullish
  test('returns empty string for empty, null, undefined', () => {
    expect(decodeEntities('')).toBe('')
    expect(decodeEntities(null)).toBe('')
    expect(decodeEntities(undefined)).toBe('')
  })

  // Named entities — the five significant ones
  test('decodes the HTML-significant named entities', () => {
    expect(decodeEntities('Rock &amp; Roll')).toBe('Rock & Roll')
    expect(decodeEntities('a &lt; b &gt; c')).toBe('a < b > c')
    expect(decodeEntities('&quot;quoted&quot;')).toBe('"quoted"')
    expect(decodeEntities('it&apos;s')).toBe("it's")
    expect(decodeEntities('a&nbsp;b')).toBe('a b')
  })

  // Named entities — broad Latin-1 table (the N9 gap)
  test('decodes accented Latin-1 named entities', () => {
    expect(decodeEntities('caf&eacute;')).toBe('café')
    expect(decodeEntities('Bj&ouml;rk')).toBe('Björk')
    expect(decodeEntities('Se&ntilde;or')).toBe('Señor')
    expect(decodeEntities('&Eacute;cole')).toBe('École')
    expect(decodeEntities('stra&szlig;e')).toBe('straße')
  })

  // Named entities — case-sensitive
  test('named-entity matching is case-sensitive', () => {
    expect(decodeEntities('&Eacute;')).toBe('É')
    expect(decodeEntities('&eacute;')).toBe('é')
  })

  // Numeric + hex
  test('decodes numeric and hex references', () => {
    expect(decodeEntities('&#233;cole')).toBe('école')
    expect(decodeEntities('&#xE9;cole')).toBe('école')
    expect(decodeEntities('&#38;')).toBe('&')
    expect(decodeEntities('&#x26;')).toBe('&')
  })

  // Unknown named entities are left intact (not deleted)
  test('leaves unknown named entities untouched', () => {
    expect(decodeEntities('a &unknownent; b')).toBe('a &unknownent; b')
    expect(decodeEntities('plain text')).toBe('plain text')
  })

  // #N10 — out-of-range numeric code points must not throw
  test('leaves out-of-range numeric references intact instead of throwing (#N10)', () => {
    expect(() => decodeEntities('broken &#99999999; code')).not.toThrow()
    expect(decodeEntities('broken &#99999999; code')).toBe('broken &#99999999; code')
    // Just above the Unicode maximum (0x10FFFF)
    expect(decodeEntities('&#x110000;')).toBe('&#x110000;')
    // The maximum itself still decodes
    expect(decodeEntities('&#x10FFFF;')).toBe(String.fromCodePoint(0x10FFFF))
  })

  // A mixed real-world-ish string still processes fully
  test('decodes a mixed string in one pass', () => {
    expect(decodeEntities('Caf&eacute; &amp; Bar &#8212; est. &#x27;99'))
      .toBe("Café & Bar — est. '99")
  })
})
