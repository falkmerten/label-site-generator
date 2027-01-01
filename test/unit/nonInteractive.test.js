'use strict'

/**
 * LSG-188: runs without a terminal never wait for an answer, and Font Awesome is
 * found from the generator's own install, not the working directory.
 */

const fs = require('fs')
const path = require('path')
const { isInteractive } = require('../../src/prompt')
const { fontAwesomeDir } = require('../../src/assets')

describe('isInteractive', () => {
  const tty = process.stdin.isTTY
  const ci = process.env.CI
  afterEach(() => {
    process.stdin.isTTY = tty
    if (ci === undefined) delete process.env.CI
    else process.env.CI = ci
  })

  test('false without a terminal', () => {
    process.stdin.isTTY = undefined
    delete process.env.CI
    expect(isInteractive()).toBe(false)
  })

  test('false when CI is set, even with a terminal', () => {
    process.stdin.isTTY = true
    process.env.CI = '1'
    expect(isInteractive()).toBe(false)
  })

  test('true with a terminal and no CI', () => {
    process.stdin.isTTY = true
    delete process.env.CI
    expect(isInteractive()).toBe(true)
  })
})

describe('fontAwesomeDir', () => {
  test('resolves to the installed package regardless of the working directory', () => {
    const cwd = process.cwd()
    try {
      process.chdir(require('os').tmpdir())
      const dir = fontAwesomeDir()
      expect(path.isAbsolute(dir)).toBe(true)
      expect(fs.existsSync(path.join(dir, 'css', 'all.min.css'))).toBe(true)
    } finally {
      process.chdir(cwd)
    }
  })
})
