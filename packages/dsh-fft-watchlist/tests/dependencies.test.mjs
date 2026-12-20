import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('bundle-internal build leaves base dependency declaration to the bundle root', () => {
  // Until this package is distributed independently, ftshare/settings are
  // provided by the bundle. The dependency note lives in README and src/index.js.
  assert.equal(manifest.dependencies?.['@dsh-ft/dsh-fft-ftshare'], undefined)
  assert.equal(manifest.dependencies?.['@dsh-ft/dsh-fft-settings'], undefined)
  assert.equal(manifest.peerDependencies['@dsh-ft/dsh-fft-ftshare'], undefined)
  assert.equal(manifest.peerDependencies['@dsh-ft/dsh-fft-settings'], undefined)
  assert.match(manifest.peerDependencies['@deepseek-ai/dsh-tools'], /^>=\d+\.\d+\.\d+/u)
})
