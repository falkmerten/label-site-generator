'use strict'

/**
 * Dependency-free HTML entity decoder (ported from Pro, LSG-187).
 *
 * Decodes numeric (`&#233;`), hex (`&#xE9;`) and a broad set of named character
 * references into their literal characters. Used for scraped text (Last.fm bios,
 * meta descriptions) so a common entity like `&eacute;` is not left undecoded.
 * Out-of-range code points are left as they are instead of throwing.
 *
 * @module src/decodeEntities
 */

// Named entities beyond the five HTML-significant ones. Covers the Latin-1
// accented letters and the typographic punctuation that actually turns up in
// scraped bios (Last.fm, Bandcamp). Not exhaustive vs. the full HTML spec —
// unknown names are left untouched rather than mangled.
const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  // punctuation / symbols
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  deg: '°',
  middot: '·',
  bull: '•',
  dagger: '†',
  Dagger: '‡',
  sect: '§',
  para: '¶',
  euro: '€',
  pound: '£',
  cent: '¢',
  yen: '¥',
  // Latin-1 accented lowercase
  agrave: 'à',
  aacute: 'á',
  acirc: 'â',
  atilde: 'ã',
  auml: 'ä',
  aring: 'å',
  aelig: 'æ',
  ccedil: 'ç',
  egrave: 'è',
  eacute: 'é',
  ecirc: 'ê',
  euml: 'ë',
  igrave: 'ì',
  iacute: 'í',
  icirc: 'î',
  iuml: 'ï',
  ntilde: 'ñ',
  ograve: 'ò',
  oacute: 'ó',
  ocirc: 'ô',
  otilde: 'õ',
  ouml: 'ö',
  oslash: 'ø',
  ugrave: 'ù',
  uacute: 'ú',
  ucirc: 'û',
  uuml: 'ü',
  yacute: 'ý',
  yuml: 'ÿ',
  szlig: 'ß',
  // Latin-1 accented uppercase
  Agrave: 'À',
  Aacute: 'Á',
  Acirc: 'Â',
  Atilde: 'Ã',
  Auml: 'Ä',
  Aring: 'Å',
  AElig: 'Æ',
  Ccedil: 'Ç',
  Egrave: 'È',
  Eacute: 'É',
  Ecirc: 'Ê',
  Euml: 'Ë',
  Igrave: 'Ì',
  Iacute: 'Í',
  Icirc: 'Î',
  Iuml: 'Ï',
  Ntilde: 'Ñ',
  Ograve: 'Ò',
  Oacute: 'Ó',
  Ocirc: 'Ô',
  Otilde: 'Õ',
  Ouml: 'Ö',
  Oslash: 'Ø',
  Ugrave: 'Ù',
  Uacute: 'Ú',
  Ucirc: 'Û',
  Uuml: 'Ü',
  Yacute: 'Ý'
}

/**
 * Decode numeric, hex and named HTML entities in a string. Unknown named
 * entities are left as-is (not deleted). Named-entity matching is
 * case-sensitive so `&Eacute;` and `&eacute;` map to the correct case.
 * @param {string} [text]
 * @returns {string}
 */
function decodeEntities (text) {
  if (!text) return ''
  return String(text)
    .replace(/&#(\d+);/g, (match, code) => codePointOr(Number(code), match))
    .replace(/&#x([0-9a-fA-F]+);/g, (match, hex) => codePointOr(parseInt(hex, 16), match))
    .replace(/&([a-zA-Z][a-zA-Z0-9]*);/g, (match, name) =>
      Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, name) ? NAMED_ENTITIES[name] : match)
}

/**
 * Return the character for a code point, or the original match if the code
 * point is out of range. `String.fromCodePoint` throws a RangeError for values
 * > 0x10FFFF or < 0 (e.g. a malformed `&#99999999;` in a scraped bio), which
 * would otherwise abort the whole build. Leave such a broken reference as-is
 * rather than crashing. (#N10)
 * @param {number} cp
 * @param {string} match - the original entity text, used as fallback
 * @returns {string}
 */
function codePointOr (cp, match) {
  return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : match
}

module.exports = { decodeEntities, NAMED_ENTITIES }
