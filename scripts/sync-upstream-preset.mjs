#!/usr/bin/env node
/**
 * Refresh the vendored copies of the host's official preset composition.
 *
 * `tests/preset-ft-finance.test.mjs` compares this bundle's finance preset
 * against the official `presets/standard.patch.yml`. That file ships in the
 * harness monorepo only — no npm package carries it — so a checkout used to be
 * the only source, and CI (which checks out just this repository) skipped the
 * guard entirely.
 *
 * This script vendors the two files the guard needs, straight from the public
 * harness repository, and records the git blob sha of each. The guard verifies
 * that sha on every run, so a hand-edited or truncated fixture fails loudly and
 * the comparison can never drift away from what upstream actually shipped.
 *
 * Usage:
 *   node scripts/sync-upstream-preset.mjs --tag dsh-v0.2.1-rc.2 --tag dsh-v0.3.0-rc.1
 *
 * `GITHUB_TOKEN` is optional; without it the anonymous rate limit applies.
 */
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const FIXTURE_DIR = resolve(root, 'tests/fixtures/upstream')
const REPO = 'deepseek-ai/deepseek-harness'
const FILES = {
  preset: 'packages/bundle/web-app/presets/standard.patch.yml',
  webAppPatch: 'packages/bundle/web-app/cordis.patch.yml',
}

/** FNV-free, standard git blob id: sha1("blob <bytes>\0" + content). */
function gitBlobSha(content) {
  const body = Buffer.from(content, 'utf8')
  return createHash('sha1').update(`blob ${body.length}\0`).update(body).digest('hex')
}

/**
 * Read one file at one tag through the GitHub contents API.
 * @param path - repository-relative path.
 * @param tag - tag name to read at.
 * @returns the decoded text and the blob sha upstream reports.
 */
async function readAtTag(path, tag) {
  const url = `https://api.github.com/repos/${REPO}/contents/${path}?ref=${encodeURIComponent(tag)}`
  const headers = { accept: 'application/vnd.github+json' }
  if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`GitHub API ${response.status} for ${path} @ ${tag}`)
  const payload = await response.json()
  if (payload.encoding !== 'base64') throw new Error(`${path} @ ${tag}: unexpected encoding ${payload.encoding}`)
  const text = Buffer.from(payload.content, 'base64').toString('utf8')
  const computed = gitBlobSha(text)
  if (computed !== payload.sha) {
    throw new Error(`${path} @ ${tag}: blob sha mismatch (api ${payload.sha}, computed ${computed})`)
  }
  return { text, sha: payload.sha }
}

/**
 * Write one fixture: a fixed five-line header, then the file byte for byte.
 * @param file - fixture path.
 * @param tag - tag the body was read at.
 * @param path - repository-relative path of the body.
 * @param body - the file's text.
 * @param sha - git blob sha of the body.
 */
async function writeFixture(file, tag, path, body, sha) {
  const header = [
    '# Vendored upstream fixture: do not edit by hand.',
    `# repo: ${REPO}`,
    `# tag: ${tag}`,
    `# path: ${path}`,
    `# blob-sha: ${sha}`,
    '# --- end of header ---',
  ].join('\n')
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${header}\n${body}`)
}

const tags = []
for (let index = 2; index < process.argv.length; index += 1) {
  if (process.argv[index] === '--tag') tags.push(process.argv[index + 1])
  index += 1
}
if (tags.length === 0) {
  console.error('usage: node scripts/sync-upstream-preset.mjs --tag <dsh-vX.Y.Z-rc.N> [--tag ...]')
  process.exit(2)
}

for (const tag of tags) {
  const preset = await readAtTag(FILES.preset, tag)
  await writeFixture(resolve(FIXTURE_DIR, `standard-${tag}.yml`), tag, FILES.preset, preset.text, preset.sha)
  const patch = await readAtTag(FILES.webAppPatch, tag)
  await writeFixture(resolve(FIXTURE_DIR, `web-app-patch-${tag}.yml`), tag, FILES.webAppPatch, patch.text, patch.sha)
  console.log(`${tag}: standard.patch.yml ${preset.sha} (${preset.text.length} bytes), cordis.patch.yml ${patch.sha}`)
}
