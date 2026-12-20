/**
 * The browser half is a static module the host's module scan loads by package
 * name: a wrong `id`, a missing `apply`, or a card registered on the wrong slot
 * is silently invisible at runtime (no error, no card). These assertions run the
 * built bundle against a minimal fake module loader and a fake renderer context,
 * so the wiring is checked without a DSH install.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

/** Hooks the card calls during the loading phase; effects stay inert. */
function fakeReact() {
  return {
    createElement: (type, props, ...children) => ({ type, props: props ?? {}, children }),
    useState: value => [typeof value === 'function' ? value() : value, () => {}],
    useEffect: () => {},
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useRef: () => ({ current: null }),
  }
}

/** Execute the browser bundle and return the captured module-loader spec. */
function loadClient(language = 'zh-CN') {
  let spec
  const fakeWindow = { __ModuleLoader__: { load: candidate => { spec = candidate } } }
  const require = id => {
    if (id === 'react') return fakeReact()
    throw new Error(`unexpected require: ${id}`)
  }
  // `navigator` is a parameter so the card's language decision is deterministic.
  new Function('window', 'require', 'navigator', source)(fakeWindow, require, { language })
  assert.ok(spec, 'module loader was not called')
  return spec
}

/** Collect every string in a rendered element tree. */
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(textOf)
  if (typeof node.type === 'function') return textOf(node.type(node.props ?? {}))
  return [].concat(textOf(node.children))
}

describe('browser half', () => {
  it('registers under the package name and declares the slots dependency', () => {
    const spec = loadClient()
    assert.equal(spec.id, manifest.name)
    const exportsObject = spec.factory(id => {
      if (id === 'react') return fakeReact()
      throw new Error(`unexpected require: ${id}`)
    })
    assert.equal(typeof exportsObject.apply, 'function')
    assert.ok(exportsObject.inject.includes('slots'))
  })

  it('contributes the runtime and workbench cards to the existing FT settings page', () => {
    const spec = loadClient()
    const exportsObject = spec.factory(id => {
      if (id === 'react') return fakeReact()
      throw new Error(`unexpected require: ${id}`)
    })
    const registrations = []
    const injections = []
    const ctx = {
      slots: {
        inject: (key, callback) => {
          injections.push(key)
          callback()
        },
        register: (options, component) => {
          registrations.push({ key: options.name, options, component })
        },
      },
      inject: (_deps, callback) => callback({
        slots: ctx.slots,
        uiWorkspace: { startSession() {} },
      }),
    }
    exportsObject.apply(ctx)
    assert.deepEqual(injections, ['ftshare.settings.card', 'ftshare.settings.card', 'settings.onboarding', 'ftshare.settings.key-ready'])
    const runtime = registrations.find(entry => entry.options.id === 'runtime')
    const workbench = registrations.find(entry => entry.options.id === 'workbench')
    const landing = registrations.find(entry => entry.key === 'settings.onboarding')
    assert.ok(runtime, 'runtime card was not registered')
    assert.equal(runtime.options.order, 0)
    assert.ok(workbench, 'workbench card was not registered')
    // Sits between the API Key card (10) and the request log card (20).
    assert.equal(workbench.options.order, 15)
    assert.ok(landing, 'landing step was not registered')
    assert.equal(landing.options.id, 'ft-landing')
    assert.equal(landing.options.order, 10)
    for (const registration of registrations) assert.equal(typeof registration.component, 'function')
  })

  it('renders its loading state without touching the network', () => {
    const spec = loadClient()
    const exportsObject = spec.factory(id => {
      if (id === 'react') return fakeReact()
      throw new Error(`unexpected require: ${id}`)
    })
    const registered = []
    exportsObject.apply({
      slots: {
        inject: (key, callback) => callback(),
        register: (options, component) => registered.push({ options, component }),
      },
      inject: (_deps, callback) => callback({
        slots: { inject: (key, fn) => fn(), register: () => {} },
        uiWorkspace: { startSession() {} },
      }),
    })
    const runtime = textOf(registered.find(entry => entry.options.id === 'runtime').component()).join(' ')
    assert.match(runtime, /运行环境/u)
    assert.match(runtime, /正在读取运行环境/u)
    const workbench = textOf(registered.find(entry => entry.options.id === 'workbench').component()).join(' ')
    assert.match(workbench, /金融工作台/u)
    assert.match(workbench, /正在读取/u)
    // The cards must never show what they have not read.
    assert.doesNotMatch(runtime, /运行环境已就绪/u)
    assert.doesNotMatch(workbench, /全部就绪/u)
  })

  it('reads the route constant the host half exports', async () => {
    const host = await import('../lib/index.js')
    assert.match(source, new RegExp(host.WORKBENCH_ROUTE.replaceAll('/', '\\/'), 'u'))
    assert.match(source, new RegExp(host.RUNTIME_ROUTE.replaceAll('/', '\\/'), 'u'))
  })
})

describe('agent guidance', () => {
  const paths = { packageRoot: '/pkg/dsh-kline', cacheDir: '/cache/dsh_kline', venv: '/cache/dsh_kline/venv' }
  const github = ['ftshare @ https://github.com/FTShare-Lab/sdk/archive/refs/tags/v1.0.7.tar.gz']

  function build(state) {
    const spec = loadClient()
    const exportsObject = spec.factory(id => {
      if (id === 'react') return fakeReact()
      throw new Error(`unexpected require: ${id}`)
    })
    return exportsObject.buildGuidance({ zh: true, ...paths, github, ...state })
  }

  it('starts from what the product is, not from our internal vocabulary', () => {
    const text = build({ phase: 'missing', code: '未记录', message: '' })
    assert.match(text, /【背景】/u)
    assert.match(text, /DSH/u)
    // The three paths are the only thing an agent cannot discover by itself.
    assert.match(text, /\/pkg\/dsh-kline\/scripts\/run-dsh-kline\.mjs/u)
    assert.match(text, /\/cache\/dsh_kline\/venv\/bin\/python/u)
  })

  it('describes the state it is actually in', () => {
    const missing = build({ phase: 'missing', code: '未记录', message: '' })
    const failed = build({ phase: 'failed', code: 'NET_TIMEOUT', message: '连接下载源超时' })
    const cancelled = build({ phase: 'cancelled', code: 'CANCELLED', message: '已取消准备' })
    assert.match(missing, /还没准备过/u)
    assert.doesNotMatch(missing, /失败/u)
    assert.match(failed, /NET_TIMEOUT/u)
    assert.match(cancelled, /取消/u)
  })

  it('states facts and suggestions, without prohibitions or environment lectures', () => {
    for (const text of [
      build({ phase: 'missing', code: '未记录', message: '' }),
      build({ phase: 'failed', code: 'CHECKSUM_MISMATCH', message: '校验失败' }),
    ]) {
      assert.doesNotMatch(text, /代理|proxy|sudo|不要/u)
      assert.match(text, /【我建议】/u)
      assert.match(text, /【算成功】/u)
      assert.match(text, /【完成后】/u)
    }
  })

  it('speaks English when the interface does', () => {
    const spec = loadClient('en-US')
    const exportsObject = spec.factory(id => {
      if (id === 'react') return fakeReact()
      throw new Error(`unexpected require: ${id}`)
    })
    const text = exportsObject.buildGuidance({ zh: false, phase: 'missing', code: 'x', message: '', ...paths, github })
    assert.match(text, /\[Background\]/u)
    assert.match(text, /\[What I suggest\]/u)
  })
})
