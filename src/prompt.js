'use strict'

/**
 * Interactive CLI prompt helper (LSG-179, ported from Pro).
 *
 * Wraps the `readline.createInterface` / `rl.question` / `rl.close` boilerplate.
 *
 * @module src/prompt
 */

const readline = require('readline')

/**
 * True when a person can answer prompts: stdin is a terminal and CI is not set.
 * Without a terminal, readline never answers and the process would end silently
 * mid-run (LSG-188), so callers must take the default instead of asking.
 *
 * @returns {boolean}
 */
function isInteractive () {
  return Boolean(process.stdin.isTTY) && !process.env.CI
}

/**
 * Asks a single question and resolves with the (untrimmed) answer. Opens and
 * closes its own readline interface, so it is safe to call standalone.
 *
 * @param {string} question - the prompt text
 * @returns {Promise<string>}
 */
function ask (question) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  return new Promise(resolve => {
    rl.question(question, (answer) => {
      rl.close()
      resolve(answer)
    })
  })
}

/**
 * Opens one readline interface and runs an async callback with a bound
 * `question(prompt) → Promise<string>` helper, then always closes the
 * interface. Use this when several prompts must share one interface.
 *
 * @param {(question: (prompt: string) => Promise<string>) => Promise<T>} fn
 * @returns {Promise<T>}
 * @template T
 */
async function withPrompt (fn) {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout })
  const question = (prompt) => new Promise(resolve => rl.question(prompt, resolve))
  try {
    return await fn(question)
  } finally {
    rl.close()
  }
}

module.exports = { ask, withPrompt, isInteractive }
