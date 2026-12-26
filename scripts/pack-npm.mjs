#!/usr/bin/env node
/**
 * Pack the sub-packages that ship on their own as standalone npm tarballs.
 *
 * A package published to npm cannot carry a git, URL or local-path dependency:
 * pnpm classifies it as an exotic sub dependency and the consumer's default
 * profile rejects it. faio only consumes published plugins from the registry;
 * the one unpublished workspace plugin it needs (watchlist) ships inside its
 * artifact. This script copies each publishable package into a staging
 * directory, resolves workspace edges to their published form and inlines the
 * unpublished workspace payload. The repository manifests stay untouched; the
 * published manifest differs only by that rewrite (plus dropping `scripts` /
 * `devDependencies`, which only matter in a checkout).
 *
 * Usage:
 *   node scripts/pack-npm.mjs [options]
 *
 * Options:
 *   --pkg <name>   Package to pack (repeatable; default: every publishable one)
 *   --out <dir>    Tarball directory (default: releases/npm)
 *   --dry-run      Stage and print the rewritten manifests, skip `npm pack`
 *   -h, --help     Print this help
 *
 * The tarballs and the `manifest.json` recording their versions, hashes and the
 * commit they came from are build output under `releases/npm/` (git-ignored);
 * `node scripts/upload.mjs --npm` publishes them.
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Repository root, resolved from this script's location. */
export const repoRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))

const PACKAGES_DIR = join(repoRoot, 'packages')
const DEFAULT_OUT = join(repoRoot, 'releases', 'npm')
const STAGING_ROOT = join(repoRoot, 'tmp', 'npm')
const GIT = 'git'

/**
 * Workspace packages carried inside the artifact rather than resolved from a
 * registry. These serve the composition bundle alone and are not published on
 * their own, so a registry consumer has no name to resolve; publishing them
 * would make them independently installable products, which they are not.
 */
const INLINE_WORKSPACE = new Set(['@dsh-ft/dsh-fft-watchlist'])

/**
 * Workspace packages that are also published on their own, so a bundle edge to
 * one must stay a registry lower bound (`>=x.y.z`) instead of being rewritten
 * to `^<version>`: the two release independently, and a caret would pin the
 * bundle to one gallery minor line forever.
 */
export const PUBLISHED_WORKSPACE = new Set(['@dsh-ft/dsh-fft-gallery'])

/** Fields a published manifest keeps; everything else is repository-only. */
const PUBLISHED_FIELDS = [
  'name',
  'version',
  'description',
  'type',
  'main',
  'types',
  'license',
  'author',
  'homepage',
  'repository',
  'bugs',
  'keywords',
  'icon',
  'exports',
  'files',
  'publishConfig',
  'dependencies',
  'peerDependencies',
  'peerDependenciesMeta',
  'bundledDependencies',
  'engines',
  'dsh',
]

/** A dependency spec that can never reach a default-profile consumer. */
const EXOTIC_SPEC = /^(?:git\+|git@|github:|gitlab:|bitbucket:|gist:|https?:|file:|link:|workspace:|path:)/iu

/** Files that must never reach a published tarball, whatever `files` says. */
const NEVER_COPY = new Set(['node_modules', '.git', '__pycache__', '.DS_Store', '.env'])

/**
 * Packages published to npm from this repository, in publish order (a package
 * must be published before anything that depends on it from the registry).
 *
 * Settings and ftshare are not here: they live in the standalone `dsh-fft-base`
 * repository and are published from its own release tag. This repository
 * consumes them by exact registry version.
 *
 * `dropDependencies` is an optional per-package policy for build-only edges a
 * published manifest must not carry. faio itself needs none: every dependency
 * left in its manifest is either a registry package or the inlined watchlist.
 *
 * @type {{dir: string, dropDependencies?: string[], inlineWorkspace?: string[]}[]}
 */
export const PUBLISH_TARGETS = [
  {
    dir: '.',
    inlineWorkspace: [...INLINE_WORKSPACE],
  },
]

/**
 * Read every package manifest of the workspace, plus the repository root when
 * the root is the composition bundle itself.
 *
 * The bundle used to live under `packages/`; it is now the repository's own
 * package, so the root joins the map under the same rules. A root that is not a
 * bundle (an older checkout or a bare workspace) is ignored.
 *
 * @param {string} [packagesDir] - Directory holding the packages.
 * @returns {Map<string, {dir: string, manifest: object}>} Manifest by package name.
 */
export function readWorkspace(packagesDir = PACKAGES_DIR) {
  const workspace = new Map()
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const packageDir = join(packagesDir, entry.name)
    const manifestPath = join(packageDir, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    workspace.set(manifest.name, { dir: packageDir, manifest })
  }
  const rootManifestPath = join(repoRoot, 'package.json')
  if (existsSync(rootManifestPath)) {
    const manifest = JSON.parse(readFileSync(rootManifestPath, 'utf8'))
    if (manifest.dsh?.bundle !== undefined && !workspace.has(manifest.name)) {
      workspace.set(manifest.name, { dir: repoRoot, manifest })
    }
  }
  return workspace
}

/**
 * Build the manifest that goes into the published tarball.
 *
 * Workspace edges resolve to the form a registry consumer can install: an
 * unpublished inlined workspace package pins the exact version it ships, an
 * independently published one keeps its declared lower bound, and any other
 * workspace edge becomes `^<workspace version>`. `dropDependencies` removes
 * build-only edges. Every other spec must already be resolvable from a
 * registry; the function throws otherwise, because such a tarball would fail to
 * install in the default profile.
 *
 * @param {object} manifest - The package's manifest in this repository.
 * @param {{workspace: Map<string, {dir: string, manifest: object}>, dropDependencies?: string[]}} context - Workspace and per-package policy.
 * @returns {object} The published manifest.
 */
export function publishManifest(manifest, { workspace, dropDependencies = [] }) {
  const published = {}
  for (const field of PUBLISHED_FIELDS) {
    if (manifest[field] !== undefined) published[field] = structuredClone(manifest[field])
  }

  const dependencies = {}
  for (const [name, spec] of Object.entries(published.dependencies ?? {})) {
    if (dropDependencies.includes(name)) continue
    const dependency = workspace.get(name)
    if (dependency !== undefined) {
      // A workspace package that is not published on its own travels inside the
      // artifact instead of asking a consumer to resolve a name no registry has.
      if (INLINE_WORKSPACE.has(name)) {
        dependencies[name] = dependency.manifest.version
        continue
      }
      // A workspace package that IS published on its own keeps the range the
      // manifest declared; its release cadence is independent of this bundle.
      if (PUBLISHED_WORKSPACE.has(name)) {
        if (!/^>=\d+\.\d+\.\d+/u.test(spec)) {
          throw new Error(`${manifest.name}: dependency ${name}@${spec} must be a registry lower bound (>=x.y.z); it is published on its own`)
        }
        dependencies[name] = spec
        continue
      }
      dependencies[name] = `^${dependency.manifest.version}`
      continue
    }
    // Nothing outside the workspace may stay exotic: git, URL and filesystem
    // specs fail in a default profile.
    if (EXOTIC_SPEC.test(spec) || spec.includes('&path:')) {
      throw new Error(`${manifest.name}: dependency ${name}@${spec} is not registry-resolvable; publish it or drop it from the manifest`)
    }
    dependencies[name] = spec
  }
  if (Object.keys(dependencies).length > 0) published.dependencies = dependencies
  else delete published.dependencies

  published.publishConfig = { ...(published.publishConfig ?? {}), access: 'public' }
  return published
}

/**
 * Expand one `files` entry into concrete source paths.
 *
 * `files` may name a file, a directory, or one segment of globbing
 * (`locale/*.json`, `lib/** /*.d.ts`). Negations are ignored: the publishable
 * packages do not use them, and a negation that silently changed the tarball
 * would be worse than failing the pack check.
 *
 * @param {string} packageDir - Package root.
 * @param {string} entry - One `files` entry.
 * @returns {string[]} Paths relative to the package root.
 */
function expandFilesEntry(packageDir, entry) {
  if (entry.startsWith('!')) return []
  if (!entry.includes('*')) return [entry]
  const base = entry.slice(0, entry.indexOf('*')).replace(/\/$/u, '')
  const pattern = new RegExp(`^${entry.split('/').map(part => part.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replace(/\*\*/gu, '.*').replace(/\*/gu, '[^/]*')).join('/')}$`, 'u')
  const out = []
  const walk = directory => {
    for (const child of readdirSync(join(packageDir, directory), { withFileTypes: true })) {
      const candidate = directory === '' ? child.name : `${directory}/${child.name}`
      if (NEVER_COPY.has(child.name)) continue
      if (child.isDirectory()) {
        if (entry.includes('**')) walk(candidate)
        continue
      }
      if (pattern.test(candidate)) out.push(candidate)
    }
  }
  walk(base)
  return out
}

/**
 * Copy a package's `files` into the staging tree.
 *
 * @param {{dir: string, manifest: object}} target - Package being staged.
 * @param {string} stagingDir - Destination package directory.
 * @returns {string[]} Copied paths relative to the package root.
 */
/**
 * Every file one package's `files` field ships, excluding `package.json`.
 * @param {string} dir - absolute package directory.
 * @param {object} manifest - the package manifest.
 * @returns {string[]} `/`-joined relative paths.
 */
function shippedPaths(dir, manifest) {
  return (manifest.files ?? []).flatMap(entry => entry === 'package.json' ? [] : expandFilesEntry(dir, entry))
}

/**
 * Copy one package's shipped files into a destination directory.
 * @param {string} from - absolute source package directory.
 * @param {string} to - absolute destination directory.
 * @param {object} manifest - the source manifest whose `files` field selects.
 */
function copyPackageFiles(from, to, manifest) {
  for (const path of shippedPaths(from, manifest)) {
    const source = join(from, path)
    if (!existsSync(source)) throw new Error(`${manifest.name}: files entry "${path}" does not exist`)
    const destination = join(to, path)
    mkdirSync(dirname(destination), { recursive: true })
    cpSync(source, destination, { recursive: true, filter: file => !NEVER_COPY.has(basename(file)) && !basename(file).endsWith('.pyc') })
  }
  writeFileSync(join(to, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
}

function stageFiles(target, stagingDir) {
  const copied = []
  for (const [index, entry] of (target.manifest.files ?? []).entries()) {
    if (entry === 'package.json') continue
    for (const path of expandFilesEntry(target.dir, entry)) {
      const source = join(target.dir, path)
      if (!existsSync(source)) {
        throw new Error(`${target.manifest.name}: files[${index}] "${entry}" does not exist (${path})`)
      }
      const destination = join(stagingDir, path)
      mkdirSync(dirname(destination), { recursive: true })
      cpSync(source, destination, {
        recursive: true,
        filter: from => {
          const name = basename(from)
          if (NEVER_COPY.has(name)) return false
          if (name.endsWith('.pyc')) return false
          return true
        },
      })
      copied.push(path)
    }
  }
  return copied
}

/** @param {string} tarball - Archive path. */
function sha256(tarball) {
  return createHash('sha256').update(readFileSync(tarball)).digest('hex')
}

/** @param {string} tarball - Archive path. */
function readPackedManifest(tarball) {
  const result = spawnSync('tar', ['-xOf', tarball, 'package/package.json'], { encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`cannot read package/package.json from ${tarball}: ${result.stderr.trim()}`)
  return JSON.parse(result.stdout)
}

/**
 * Verify a packed tarball: the manifest is the rewritten one, every declared
 * file is present, and no dependency edge could be exotic for a consumer.
 *
 * @param {string} tarball - Archive path.
 * @param {object} published - Manifest the tarball must carry.
 * @param {{name: string, version: string, required?: string[]}} target - Package being packed.
 */
function verifyTarball(tarball, published, target) {
  const manifest = readPackedManifest(tarball)
  if (manifest.name !== published.name || manifest.version !== published.version) {
    throw new Error(`${target.name}: tarball manifest is ${manifest.name}@${manifest.version}, expected ${published.name}@${published.version}`)
  }
  for (const [name, spec] of Object.entries(manifest.dependencies ?? {})) {
    if (EXOTIC_SPEC.test(spec) || spec.includes('&path:')) throw new Error(`${target.name}: tarball still depends on ${name}@${spec}`)
  }
  const patch = manifest.dsh?.bundle?.patch
  if (typeof patch !== 'string') throw new Error(`${target.name}: tarball has no dsh.bundle.patch`)
  const listed = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
  if (listed.status !== 0) throw new Error(`${target.name}: cannot list ${tarball}`)
  const entries = new Set(listed.stdout.split('\n').map(line => line.replace(/^package\//u, '').replace(/\/$/u, '')).filter(Boolean))
  for (const required of ['package.json', 'lib/index.js', 'README.md', 'LICENSE', patch.replace(/^\.\//u, ''), ...(target.required ?? [])]) {
    if (!entries.has(required)) throw new Error(`${target.name}: tarball is missing ${required}`)
  }
}

/**
 * The top-level paths a tarball carries, for the run summary.
 * @param {string} tarball - absolute path to a `.tgz`.
 * @returns {string[]} sorted `package/`-relative entries.
 */
function listTarball(tarball) {
  const listed = spawnSync('tar', ['-tzf', tarball], { encoding: 'utf8' })
  if (listed.status !== 0) throw new Error(`cannot list ${tarball}`)
  return listed.stdout.split('\n')
    .map(line => line.replace(/^package\//u, '').replace(/\/$/u, ''))
    .filter(Boolean)
    .sort()
}

/**
 * Copy the unpublished workspace dependencies into the package and declare
 * them bundled.
 *
 * pnpm does not fetch a workspace-only package from any registry, so the copy
 * happens here and the exact shipped version is pinned in the manifest. The
 * payload comes from the local workspace and must already be built.
 * @param {object} published - Manifest already rewritten for publishing.
 * @param {string} stagingDir - Directory the package is assembled in.
 * @param {string[]} files - Staged file list to extend.
 * @returns {{manifest: object}} the manifest to write into the staging directory.
 */
function inlineWorkspacePackages(published, stagingDir, files, workspace = readWorkspace()) {
  const specs = Object.entries(published.dependencies ?? {})
    .filter(([name, spec]) => EXOTIC_SPEC.test(spec) || INLINE_WORKSPACE.has(name))
  if (specs.length === 0) return { manifest: published }
  const dependencies = { ...published.dependencies }
  const bundled = [...(published.bundledDependencies ?? [])]
  for (const [name, spec] of specs) {
    const local = workspace.get(name)
    if (local !== undefined && INLINE_WORKSPACE.has(name)) {
      // Ship what the package's own `main` points at. A TypeScript package must
      // be built first; a plain-source package (its `main` already lives under
      // `src/`) needs nothing. Shipping an unbuilt TS tree would install a
      // package whose entry point does not exist.
      const entry = local.manifest.main
      if (entry !== undefined && !existsSync(join(local.dir, entry))) {
        throw new Error(`${name}: ${entry} is missing; run pnpm build before packing the npm artifact`)
      }
      const dest = join(stagingDir, 'node_modules', ...name.split('/'))
      copyPackageFiles(local.dir, dest, local.manifest)
      files.push(...shippedPaths(local.dir, local.manifest).map(path => join('node_modules', name, path)))
      dependencies[name] = local.manifest.version
      if (!bundled.includes(name)) bundled.push(name)
      continue
    }
    throw new Error(`${published.name}: dependency ${name}@${spec} is not a published workspace package and cannot be inlined`)
  }
  return { manifest: { ...published, dependencies, bundledDependencies: bundled } }
}

/**
 * Stage one package and (unless dry-run) pack it.
 *
 * @param {{dir: string, dropDependencies?: string[]}} target - Package to pack.
 * @param {Map<string, {dir: string, manifest: object}>} workspace - Workspace manifests.
 * @param {{outDir: string, dryRun: boolean, head: string}} options - Run options.
 * @returns {object} Pack summary recorded in `manifest.json`.
 */
export function packPackage(target, workspace, { outDir, dryRun, head }) {
  const manifest = workspace.get(JSON.parse(readFileSync(join(repoRoot, target.dir, 'package.json'), 'utf8')).name).manifest
  const published = publishManifest(manifest, { workspace, dropDependencies: target.dropDependencies })
  // The bundle's directory is the repository root, whose basename is empty; name
  // its staging directory after the package instead.
  const stagingName = target.dir === '.' ? 'bundle' : basename(target.dir)
  const stagingDir = join(STAGING_ROOT, stagingName, 'package')
  rmSync(stagingDir, { recursive: true, force: true })
  mkdirSync(stagingDir, { recursive: true })

  const files = stageFiles({ dir: join(repoRoot, target.dir), manifest }, stagingDir)
  // A third-party plugin that no registry serves travels inside the package, the
  // way `@dsh-ft/dsh-fft-paper-trading` carries its own kline: copy it under
  // `node_modules` and name it in `bundledDependencies`. `npm pack` then ships
  // the directory, and a consumer resolves the patch row against it.
  const inlined = inlineWorkspacePackages(published, stagingDir, files, workspace)
  writeFileSync(join(stagingDir, 'package.json'), `${JSON.stringify(inlined.manifest, null, 2)}\n`)
  files.push('package.json')
  Object.assign(published, inlined.manifest)

  const summary = {
    name: published.name,
    version: published.version,
    dir: target.dir,
    dependencies: published.dependencies ?? {},
    // A dry run reports the staged set, pruned files included, because nothing
    // is packed yet; a real run replaces it with the tarball's own listing.
    files: files.sort(),
    head,
  }
  if (dryRun) return summary

  mkdirSync(outDir, { recursive: true })
  const pack = spawnSync('npm', ['pack', '--pack-destination', outDir], { cwd: stagingDir, encoding: 'utf8' })
  if (pack.status !== 0) throw new Error(`npm pack failed for ${published.name}: ${pack.stderr.trim()}`)
  const tarball = join(outDir, pack.stdout.trim().split('\n').at(-1))
  verifyTarball(tarball, published, { name: published.name, version: published.version })
  return {
    ...summary,
    files: listTarball(tarball),
    tarball: relative(repoRoot, tarball),
    sha256: sha256(tarball),
    bytes: statSync(tarball).size,
  }
}

/**
 * Every lower bound promised to a published workspace package must already be
 * on the registry: the bundle's tarball installs its plugins from there, so a
 * bundle release must never point at a version nobody can fetch.
 *
 * Opt-in (PUBLISH_VERIFY_REGISTRY=1) because packing locally should stay
 * offline; the publish workflow turns it on.
 */
export function assertRegistryEdges(packed, { registry = 'https://registry.npmjs.org/', run = spawnSync } = {}) {
  const missing = []
  for (const entry of packed) {
    for (const [name, spec] of Object.entries(entry.dependencies ?? {})) {
      if (!PUBLISHED_WORKSPACE.has(name)) continue
      const match = /^>=(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u.exec(spec)
      if (match === null) throw new Error(`${name}@${spec} must be a >= lower bound`)
      const result = run('npm', ['view', `${name}@${match[1]}`, 'version', '--registry', registry], { encoding: 'utf8' })
      if (result.status !== 0) missing.push(`${name}@${match[1]}`)
    }
  }
  if (missing.length > 0) {
    throw new Error(`registry has no ${missing.join(', ')}; publish the plugin before the bundle`)
  }
}

/** @returns {string} Current commit. */
function headCommit() {
  const result = spawnSync(GIT, ['rev-parse', 'HEAD'], { cwd: repoRoot, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`git rev-parse HEAD failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

const HELP = `pack-npm — pack the standalone sub-packages as npm tarballs

USAGE
  node scripts/pack-npm.mjs [options]
  pnpm pack:npm [options]

OPTIONS
  --pkg <name>   Package to pack (repeatable; default: every publishable one)
  --out <dir>    Tarball directory (default: releases/npm)
  --dry-run      Stage and print the rewritten manifests, skip npm pack
  -h, --help     Print this help

WHAT IT DOES
  Copies each package's \`files\` into tmp/npm/<pkg>/package, resolves workspace
  edges and inlines unpublished workspace packages, runs npm pack into
  releases/npm/, verifies the tarball, and records versions, hashes and the
  commit in releases/npm/manifest.json. Repository manifests are untouched;
  publish with \`node scripts/upload.mjs --npm\`.`

const invokedDirectly = process.argv[1] !== undefined
  && import.meta.url === pathToFileURL(resolve(process.argv[1])).href

if (invokedDirectly) {
  const argv = process.argv.slice(2)
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log(HELP)
    process.exit(0)
  }
  const values = name => argv.flatMap((argument, index) => (argument === `--${name}` && argv[index + 1] !== undefined ? [argv[index + 1]] : []))
  const dryRun = argv.includes('--dry-run')
  const outDir = resolve(repoRoot, values('out').at(-1) ?? DEFAULT_OUT)
  const selected = values('pkg')
  const workspace = readWorkspace()
  const targets = PUBLISH_TARGETS.filter(target => {
    if (selected.length === 0) return true
    const name = workspace.get(JSON.parse(readFileSync(join(repoRoot, target.dir, 'package.json'), 'utf8')).name).manifest.name
    return selected.includes(name)
  })
  if (targets.length === 0) {
    console.error(`pack-npm: no publishable package matches ${selected.join(', ') || '(all)'}`)
    process.exit(1)
  }

  const head = headCommit()
  const packed = []
  for (const target of targets) {
    const result = packPackage(target, workspace, { outDir, dryRun, head })
    packed.push(result)
    const size = result.bytes === undefined ? '' : `, ${(result.bytes / 1024).toFixed(0)} KB`
    console.log(`[npm] ${result.name}@${result.version}${dryRun ? ' (dry-run)' : ` -> ${result.tarball}${size}`}`)
    console.log(`      dependencies: ${Object.entries(result.dependencies).map(([name, spec]) => `${name}@${spec}`).join(', ') || '(none)'}`)
    if (dryRun) console.log(`      files: ${result.files.join(', ')}`)
  }
  if (dryRun) {
    console.log('[npm] dry-run: staged manifests are under tmp/npm/, nothing was packed')
  } else {
    if (process.env.PUBLISH_VERIFY_REGISTRY === '1') assertRegistryEdges(packed)
    const manifestPath = join(outDir, 'manifest.json')
    writeFileSync(manifestPath, `${JSON.stringify({ head, generatedAt: new Date().toISOString(), packages: packed }, null, 2)}\n`)
    console.log(`[npm] wrote ${relative(repoRoot, manifestPath)} — publish with: node scripts/upload.mjs --npm`)
  }
}
