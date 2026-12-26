#!/usr/bin/env node
/**
 * Verify the composition bundle's public dependency anchors.
 *
 * faio consumes every published plugin as a registry lower bound (`>=x.y.z`):
 * those packages have independent release lines, and an exact pin or a git spec
 * would either freeze the bundle to one build or install a source tree without
 * its built `lib/`. The lowest version named here is the oldest build the bundle
 * promises to work with.
 *
 * Usage: `node scripts/registry-pins.mjs check`
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Repository root, resolved from this script's location. */
export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/**
 * A registry lower bound (`>=x.y.z`). An exact pin would freeze the bundle to
 * one component build, and a caret/tilde would drop the promise that the pair
 * was tested together; the lower bound is what the release notes state.
 */
export const LOWER_BOUND = /^>=\d+\.\d+\.\d+$/u

/**
 * Dependencies published to the registry. They are release artifacts consumed
 * by version, not by commit.
 */
export const REGISTRY_PINS = [
  { manifestPath: 'package.json', name: '@dsh-ft/dsh-fft-settings' },
  { manifestPath: 'package.json', name: '@dsh-ft/dsh-fft-ftshare' },
  { manifestPath: 'package.json', name: '@dsh-ft/dsh-fft-plot' },
  { manifestPath: 'package.json', name: '@dsh-ft/dsh-fft-paper-trading' },
  { manifestPath: 'package.json', name: 'superkline' },
]

/**
 * Every published package's declaration, read from its manifest. A missing declaration
 * is reported with an empty spec so `check` fails instead of silently passing.
 * @returns {Array<{ name: string, spec: string, manifestPath: string }>} the pins.
 */
export function readRegistryPins() {
  return REGISTRY_PINS.map(({ manifestPath, name }) => {
    const manifest = JSON.parse(readFileSync(resolve(repoRoot, manifestPath), 'utf8'))
    return { name, spec: manifest.dependencies?.[name] ?? '', manifestPath }
  })
}

/**
 * Verify every published dependency is declared as a registry lower bound.
 */
export function check() {
  const pins = readRegistryPins()
  const unpinned = pins.filter(pin => !LOWER_BOUND.test(pin.spec))
  if (unpinned.length > 0) {
    console.error(
      'registry-pins: published packages must be declared as a registry lower bound (>=x.y.z), not a git spec, an exact pin or a caret range:\n'
      + unpinned.map(pin => `  ${pin.manifestPath}: ${pin.name} -> ${pin.spec || '(not declared)'}`).join('\n')
      + '\n  Publish the package first, then declare >=X.Y.Z in the bundle manifest.',
    )
    process.exitCode = 1
    return
  }
  console.log(`registry-pins: ${pins.length} published packages on a lower bound`)
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (invokedDirectly) {
  if (process.argv[2] === 'check' && process.argv.length === 3) {
    check()
  } else {
    console.error('registry-pins: usage: registry-pins.mjs check')
    process.exitCode = 1
  }
}
