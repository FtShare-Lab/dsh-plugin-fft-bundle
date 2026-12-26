#!/usr/bin/env node
/**
 * Set the release version of the bundle (and any workspace packages named on
 * the command line) in one command.
 *
 * Published dependencies (settings, ftshare, plot, paper, gallery, kline) are
 * registry lower bounds with independent release lines; this script never
 * rewrites them. Publish those first, then update their lower bounds in the
 * bundle manifest when the release needs a newer floor.
 *
 * Usage: `node scripts/bump-version.mjs --help`.
 */

import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** The package whose version names the release: the repository itself. */
const BUNDLE = 'package.json'

/** Repository root, resolved from this script's location. */
const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

/** A version npm would accept. */
const VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u

const HELP = `bump-version — set the release version fields

USAGE
  node scripts/bump-version.mjs <version> [options]

ARGUMENTS
  <version>            New version for the repository package (faio), e.g. 1.6.3.

OPTIONS
  --pkg <name=version> Also set one workspace package's version (repeatable),
                       e.g. --pkg @dsh-ft/dsh-fft-watchlist=0.2.2. Only packages
                       you name are touched.
  --dry-run            Print the changes without writing them.
  -h, --help           Print this help.

WHAT IT CHANGES
  package.json                           version
  packages/<you named>/package.json       version

Published registry lower bounds are not rewritten: publish a new component
version first, then update the bundle's lower bound when the release needs it.

EXAMPLES
  node scripts/bump-version.mjs 1.6.3
  node scripts/bump-version.mjs 1.6.3 --pkg @dsh-ft/dsh-fft-watchlist=0.2.2

NEXT STEPS
  pnpm build && git status          # the committed lib/ must match the sources
  git add -A && git commit -m 'release: v1.6.3'
  git tag v1.6.3`

/** Split the command line into the version to write and what to touch. */
function parseArgs(argv) {
  const options = { packages: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '-h' || arg === '--help') return { help: true }
    if (arg === '--dry-run') {
      options.dryRun = true
      continue
    }
    if (arg === '--pkg') {
      const value = argv[index + 1]
      if (value === undefined || value.startsWith('-')) throw new Error('--pkg needs a value')
      options.packages.push(value)
      index += 1
      continue
    }
    if (arg.startsWith('-')) throw new Error(`unknown option ${arg} (try --help)`)
    if (options.version !== undefined) throw new Error(`one version at a time: ${options.version} and ${arg} were both given`)
    options.version = arg
  }
  return options
}

/** Map every workspace package name to its manifest path. */
function manifestPaths() {
  const paths = new Map()
  for (const entry of readdirSync(resolve(repoRoot, 'packages'), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const path = `packages/${entry.name}/package.json`
    const manifest = JSON.parse(readFileSync(resolve(repoRoot, path), 'utf8'))
    paths.set(manifest.name, path)
  }
  return paths
}

/** Write one manifest's version, returning the change that happened. */
function setVersion(path, version, dryRun) {
  const absolute = resolve(repoRoot, path)
  const manifest = JSON.parse(readFileSync(absolute, 'utf8'))
  const before = manifest.version
  if (before === version) return `${manifest.name}: already ${version}`
  if (dryRun !== true) {
    manifest.version = version
    writeFileSync(absolute, `${JSON.stringify(manifest, null, 2)}\n`)
  }
  return `${manifest.name}: ${before} -> ${version}`
}

/** Apply the version changes, or only report them. */
function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help === true) {
    console.log(HELP)
    return
  }
  const version = options.version
  if (version === undefined) throw new Error('a version is required (try --help)')
  if (!VERSION.test(version)) throw new Error(`${version} is not a version npm would accept`)

  const paths = manifestPaths()
  const changes = [setVersion(BUNDLE, version, options.dryRun)]
  for (const assignment of options.packages) {
    const at = assignment.lastIndexOf('=')
    const [name, next] = at === -1 ? [assignment, undefined] : [assignment.slice(0, at), assignment.slice(at + 1)]
    if (next === undefined || !VERSION.test(next)) throw new Error(`--pkg wants <name=version>, got ${assignment}`)
    const path = paths.get(name)
    if (path === undefined) throw new Error(`no workspace package named ${name}`)
    changes.push(setVersion(path, next, options.dryRun))
  }

  const prefix = options.dryRun === true ? 'would ' : ''
  console.log(`bump-version: ${prefix}set ${changes.length} version field(s)`)
  for (const change of changes) console.log(`  ${change}`)
}

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (invokedDirectly) {
  try {
    main()
  } catch (error) {
    console.error(`bump-version: ${error instanceof Error ? error.message : String(error)}`)
    process.exitCode = 1
  }
}
