'use strict'

/**
 * Comparison key for names and titles (LSG-179, ported from Pro): accents removed (NFKD),
 * lowercase, only letters and digits of any script. "Café" → "cafe"; names in Cyrillic or
 * other scripts keep their letters instead of collapsing to "" like ASCII-only `[^a-z0-9]` keys.
 * @param {string} s
 * @returns {string}
 */
function normKey (s) {
  return String(s || '').normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
}

/**
 * True when both values give the same non-empty key. An empty key (empty title, or only
 * punctuation) never counts as a match.
 */
function sameKey (a, b) {
  const ka = normKey(a)
  return ka !== '' && ka === normKey(b)
}

module.exports = { normKey, sameKey }
