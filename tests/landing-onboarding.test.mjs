/**
 * The first-run carousel is bundle-owned copy and state. These assertions pin
 * the upstream K-line slide, the persistence contract, and the environment
 * classification without needing a DOM.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')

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

function loadClient(language = 'zh-CN') {
  let spec
  const fakeWindow = { __ModuleLoader__: { load: candidate => { spec = candidate } } }
  new Function('window', 'require', 'navigator', source)(fakeWindow, id => {
    if (id === 'react') return fakeReact()
    throw new Error(`unexpected require: ${id}`)
  }, { language })
  assert.ok(spec, 'module loader was not called')
  return spec.factory(id => {
    if (id === 'react') return fakeReact()
    throw new Error(`unexpected require: ${id}`)
  })
}

describe('landing copy', () => {
  it('keeps the K-line welcome slide verbatim and adds three parallel slides', () => {
    const client = loadClient()
    assert.equal(client.LANDING_SLIDES.length, 4)
    assert.deepEqual(client.LANDING_SLIDES[0], {
      title: '看行情，也能直接画出来。',
      lead: '从一张 K 线开始，用自然语言分析走势、绘制图形，再继续选中、修改和撤销。',
      tags: ['多市场行情', '技术指标', '自然语言绘图'],
      visual: 'kline',
      caption: '绘图功能示意',
    })
    assert.equal(client.LANDING_SLIDES[1].title, '模拟盘里，大展身手。')
    assert.equal(client.LANDING_SLIDES[2].title, '聊天，就是研究。')
    assert.equal(client.LANDING_SLIDES[3].title, '看看大家怎么用数据。')
    for (const slide of client.LANDING_SLIDES) assert.equal(slide.tags.length, 3)
  })

  it('uses the English copy when the page language is not Chinese', () => {
    const client = loadClient('en-US')
    assert.equal(client.LANDING_SLIDES.length, 4)
    assert.equal(client.LANDING_SLIDES[0].title, 'See the market. Draw it directly.')
    assert.equal(client.LANDING_SLIDES[1].title, 'Take the paper account for a spin.')
  })
})

/** Collect every string in a rendered element tree. */
function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(textOf)
  return [].concat(textOf(node.children))
}

describe('landing composition', () => {
  it('renders the K-line slide with the fixed K-line actions', () => {
    const client = loadClient()
    const registrations = []
    client.apply({
      slots: {
        inject: (_key, callback) => callback(),
        register: (options, component) => registrations.push({ options, component }),
      },
    })
    const landing = registrations.find(entry => entry.options.id === 'ft-landing')
    assert.ok(landing, 'landing step was not registered')
    const text = textOf(landing.component({ complete: () => {}, openSection: () => {} })).join(' ')
    assert.match(text, /看行情，也能直接画出来/u)
    assert.match(text, /免费注册 \/ 登录/u)
    assert.match(text, /已有 Key，去配置/u)
    assert.match(text, /先使用基础行情/u)
    assert.match(text, /运行需要 Python 3\.11\+/u)
    assert.doesNotMatch(text, /开始使用/u)
  })
})

describe('landing persistence', () => {
  it('writes both the landing and free-key notice flags', () => {
    const client = loadClient()
    const values = new Map()
    const storage = {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => values.set(key, String(value)),
    }
    assert.equal(client.landingSeen(storage), false)
    client.markLandingSeen(storage)
    assert.equal(client.landingSeen(storage), true)
    assert.equal(values.get('dsh-fft.landing.v1'), '1')
    assert.equal(values.get('dsh-fft.free-key-notice.v1'), '1')
  })
})

describe('landing environment classification', () => {
  it('distinguishes ready, K-line limited, and unknown', () => {
    const client = loadClient()
    assert.equal(client.landingEnvironment({ ok: true }), 'ready')
    assert.equal(client.landingEnvironment({
      ok: false,
      runtime: { stage: 'blocked', failure_code: 'PYTHON_VERSION_TOO_OLD', python: { status: 'too_old', version: '3.9' } },
    }), 'limited')
    assert.equal(client.landingEnvironment({ ok: false, runtime: { stage: 'blocked', python: { status: 'missing' } } }), 'limited')
    assert.equal(client.landingEnvironment({ ok: false, runtime: { stage: 'blocked' } }), 'limited')
    assert.equal(client.landingEnvironment({ ok: false }), 'unknown')
    assert.equal(client.landingEnvironment(undefined), 'unknown')
  })

  it('does not claim a missing runtime when the health route is unauthorized or absent', () => {
    const client = loadClient()
    assert.equal(client.landingEnvironment({ ok: false, error: 'host_authentication_required' }), 'unknown')
    assert.equal(client.landingEnvironment({ ok: false, error: 'not_found' }), 'unknown')
  })
})
