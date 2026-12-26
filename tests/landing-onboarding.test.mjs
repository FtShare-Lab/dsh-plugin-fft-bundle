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
      entry: '右侧栏「非凸 K 线助手」',
    })
    assert.equal(client.LANDING_SLIDES[1].title, '模拟盘里，大展身手。')
    assert.equal(client.LANDING_SLIDES[2].title, '聊天，就是研究。')
    assert.equal(client.LANDING_SLIDES[3].title, '常用看板，收进画廊。')
    for (const slide of client.LANDING_SLIDES) {
      assert.equal(slide.tags.length, 3)
      assert.match(slide.entry, /侧栏|对话/u)
    }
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

describe('landing primary CTA hover', () => {
  it('keeps the orange solid button at rest and only borrows the FT pill effect on hover', () => {
    assert.ok(source.includes("slogan: '有智能的金融数据'"), 'Chinese slogan is the FT pill copy')
    assert.ok(source.includes("slogan: 'Intelligent financial data'"), 'English slogan is present')
    assert.ok(source.includes('.ftl-btn.primary { border-color:var(--ftl-accent); background:var(--ftl-accent); color:#fff; }'), 'primary stays solid orange at rest')
    const before = source.slice(source.indexOf('.ftl-cta::before {'), source.indexOf('.ftl-cta:hover, .ftl-cta:focus-visible'))
    assert.ok(before.includes('opacity:0'))
    assert.ok(before.includes('background:linear-gradient(120deg,#3b6bff 0%,#6a5cff 50%,#9a5cff 100%)'), 'hover overlay is the blue-violet FT gradient')
    assert.ok(!source.includes('#ff8a3d'), 'old orange hover gradient is gone')
    assert.ok(source.includes('.ftl-cta:hover::before, .ftl-cta:focus-visible::before { opacity:1; }'))
    assert.ok(source.includes('.ftl-cta:hover, .ftl-cta:focus-visible { border-color:#4f6cff; background:#4f6cff; box-shadow:0 2px 16px -4px rgba(88,92,255,.6); }'), 'hover also replaces the orange border and underpaint so no orange ring leaks out')
    assert.ok(!source.includes('.ftl-cta:hover, .ftl-cta:focus-visible { border-color:transparent'), 'hover must not leave the orange underlay visible through a transparent border')
    assert.ok(source.includes('h(\'span\', { className: \'ftl-cta-idle\' }, LANDING.register)'))
    assert.ok(source.includes('h(\'span\', { className: \'ftl-cta-hover\' }, LANDING.slogan)'))
    assert.ok(source.includes('.ftl-cta-idle { transform:translateY(0); }'))
    assert.ok(source.includes('.ftl-cta-hover { transform:translateY(100%); }'))
    assert.ok(source.includes('.ftl-cta:hover .ftl-cta-idle, .ftl-cta:focus-visible .ftl-cta-idle { transform:translateY(-100%); opacity:0; }'))
    assert.ok(source.includes('.ftl-cta:hover .ftl-cta-hover, .ftl-cta:focus-visible .ftl-cta-hover { transform:translateY(0); }'))
    assert.ok(!source.includes('ftl-cta-label'), 'old static label is replaced by the flipping copy')
    assert.ok(source.includes('.ftl-cta:hover .ftl-cta-arrow, .ftl-cta:focus-visible .ftl-cta-arrow { transform:translate(1px,-1px); }'), 'arrow still nudges on hover')
  })
})

describe('landing composition', () => {
  it('renders the K-line slide with the fixed K-line actions', () => {
    const client = loadClient()
    const registrations = []
    client.apply({
      slots: {
        inject: (_key, callback) => callback(),
        register: (options, component) => registrations.push({ options, component }),
      },
      inject: (_deps, callback) => callback({
        slots: { inject: (_key, fn) => fn(), register: () => {} },
        uiWorkspace: { startSession() {} },
      }),
    })
    const landing = registrations.find(entry => entry.options.id === 'ft-landing')
    assert.ok(landing, 'landing step was not registered')
    const text = textOf(landing.component({ complete: () => {}, openSection: () => {} })).join(' ')
    assert.match(text, /看行情，也能直接画出来/u)
    assert.match(text, /入口位置/u)
    assert.match(text, /右侧栏「非凸 K 线助手」/u)
    assert.match(text, /K 线运行环境未配置/u)
    assert.match(text, /可以先使用 K 线之外的其他功能/u)
    assert.match(text, /去设置/u)
    assert.doesNotMatch(text, /准备完整体验/u)
    assert.doesNotMatch(text, /免费获取 Key/u)
    assert.doesNotMatch(text, /先使用基础功能/u)
    assert.doesNotMatch(text, /金融研究 · 模拟交易/u)
  })
})

describe('landing persistence', () => {
  it('writes the landing flag', () => {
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
    assert.equal(values.size, 1)
  })
})

describe('landing runtime classification', () => {
  it('maps the settings runtime phases to landing states', () => {
    const client = loadClient()
    assert.equal(client.landingRuntimePhase({ phase: 'ready' }), 'ready')
    assert.equal(client.landingRuntimePhase({ phase: 'missing' }), 'limited')
    assert.equal(client.landingRuntimePhase({ phase: 'failed' }), 'limited')
    assert.equal(client.landingRuntimePhase({ phase: 'cancelled' }), 'limited')
    assert.equal(client.landingRuntimePhase({ phase: 'installing' }), 'unknown')
    assert.equal(client.landingRuntimePhase(undefined), 'unknown')
  })
})


describe('landing call-to-action mapping', () => {
  it('offers the key link first, then settings, for both missing prerequisites', () => {
    const client = loadClient()
    const prompt = client.landingPrompt('limited', false)
    assert.equal(prompt.status, 'K 线运行环境未配置')
    assert.equal(prompt.detail, '在设置中配置 FtShare Key 和 K 线环境')
    assert.deepEqual(prompt.actions, ['official', 'settings'])
  })

  it('offers only settings when the runtime is not ready', () => {
    const client = loadClient()
    const prompt = client.landingPrompt('limited', true)
    assert.equal(prompt.detail, '可以先使用 K 线之外的其他功能')
    assert.deepEqual(prompt.actions, ['settings'])
  })

  it('offers only the key link when the runtime is ready and the key is missing', () => {
    const client = loadClient()
    const prompt = client.landingPrompt('ready', false)
    assert.equal(prompt.status, 'FtShare Key 未配置')
    assert.equal(prompt.detail, '配置 FtShare Key 后使用 170+ 数据接口与 K 线功能')
    assert.deepEqual(prompt.actions, ['official'])
  })

  it('hides the footer when both are ready', () => {
    const client = loadClient()
    assert.equal(client.landingPrompt('ready', true), undefined)
  })
})
