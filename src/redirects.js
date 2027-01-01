'use strict'

const fs = require('fs/promises')
const path = require('path')
const { escapeHtml } = require('./escapeHtml')

/**
 * Generates HTML redirect pages for each entry in content/redirects.json.
 * Each old path gets an index.html with a meta refresh + canonical link.
 *
 * Format of redirects.json:
 * {
 *   "/old-path": "/new-path/",
 *   "/another-old": "https://external.url/"
 * }
 *
 * Generated redirects (old release slugs from releaseOverrides, LSG-181) can be passed in
 * `extraRedirects`. Entries from redirects.json win over them. The caller must only pass
 * paths that are not real pages of the current build; a file already at that path is
 * treated as stale and replaced.
 *
 * Safety: a target must be a site path ("/…") or an http(s) URL and is HTML-escaped; a
 * source path that would leave the output folder ("../") is skipped.
 *
 * @param {string} contentDir
 * @param {string} outputDir
 * @param {Object<string, string>} [extraRedirects] - generated "/old/" → "/new/" map
 * @returns {Promise<number>} number of redirects written
 */
async function generateRedirects (contentDir, outputDir, extraRedirects = {}) {
  const redirectsPath = path.join(contentDir, 'redirects.json')
  let fileRedirects = {}
  try {
    const raw = await fs.readFile(redirectsPath, 'utf8')
    fileRedirects = JSON.parse(raw)
  } catch {
    // no redirects file — only generated redirects (if any)
  }

  const normalise = p => String(p).replace(/^\//, '').replace(/\/$/, '')
  const fileKeys = new Set(Object.keys(fileRedirects).map(normalise))
  const entries = [
    ...Object.entries(fileRedirects),
    ...Object.entries(extraRedirects || {}).filter(([from]) => !fileKeys.has(normalise(from)))
  ]

  const root = path.resolve(outputDir)
  let count = 0
  for (const [from, to] of entries) {
    const slug = normalise(from)
    if (!slug) continue
    if (!isSafeTarget(to)) {
      console.warn(`[redirects] Skipped "${from}": target must be a site path or an http(s) URL`)
      continue
    }
    const dir = path.resolve(root, slug)
    if (dir !== root && !dir.startsWith(root + path.sep)) {
      console.warn(`[redirects] Skipped "${from}": path leaves the output folder`)
      continue
    }
    await fs.mkdir(dir, { recursive: true })

    const href = escapeHtml(to)
    const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="refresh" content="0; url=${href}">
  <link rel="canonical" href="${href}">
  <title>Redirecting...</title>
</head>
<body>
  <p>Redirecting to <a href="${href}">${href}</a>...</p>
  <script>window.location.replace(${JSON.stringify(to).replace(/</g, '\\u003c')});</script>
</body>
</html>`

    await fs.writeFile(path.join(dir, 'index.html'), html, 'utf8')
    count++
  }

  if (count > 0) console.log(`Generated ${count} redirect(s).`)
  return count
}

/**
 * A redirect target is a site path ("/…", not "//host") or an absolute http(s) URL.
 * @param {*} to
 * @returns {boolean}
 */
function isSafeTarget (to) {
  if (typeof to !== 'string' || !to.trim()) return false
  if (to.startsWith('/') && !to.startsWith('//')) return true
  try {
    const u = new URL(to)
    return u.protocol === 'http:' || u.protocol === 'https:'
  } catch {
    return false
  }
}

module.exports = { generateRedirects, isSafeTarget }
