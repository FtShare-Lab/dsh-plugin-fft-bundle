import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const source = name => readFile(join(root, 'src', name), 'utf8')
const target = name => join(root, 'lib', name)

await rm(join(root, 'lib'), { recursive: true, force: true })
await mkdir(join(root, 'lib'), { recursive: true })
await writeFile(target('index.js'), await source('index.js'))
await writeFile(target('store.js'), await source('store.js'))
await writeFile(target('partner.js'), await source('partner.js'))
await writeFile(target('quotes.js'), await source('quotes.js'))
await writeFile(target('sparklines.js'), await source('sparklines.js'))
await writeFile(target('search.js'), await source('search.js'))
await writeFile(target('client.js'), await source('client/index.js'))
await writeFile(target('tools.js'), await source('tools.js'))
await writeFile(target('mask.js'), await source('mask.js'))
