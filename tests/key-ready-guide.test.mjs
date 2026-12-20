/**
 * The API Key success view is shared chrome, but the finance questions and the
 * action that opens a conversation belong to this bundle. These assertions
 * pin the free/paid labels, the exact prefilled questions, and the single host
 * call that carries each question into a fresh finance-mode composer.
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

function loadClient() {
  let spec
  const fakeWindow = { __ModuleLoader__: { load: candidate => { spec = candidate } } }
  new Function('window', 'require', 'navigator', source)(fakeWindow, id => {
    if (id === 'react') return fakeReact()
    throw new Error(`unexpected require: ${id}`)
  }, { language: 'zh-CN' })
  assert.ok(spec)
  return spec.factory(id => {
    if (id === 'react') return fakeReact()
    throw new Error(`unexpected require: ${id}`)
  })
}

function textOf(node) {
  if (node === null || node === undefined || typeof node === 'boolean') return []
  if (typeof node === 'string' || typeof node === 'number') return [String(node)]
  if (Array.isArray(node)) return node.flatMap(textOf)
  return [].concat(textOf(node.children))
}

function findAll(node, predicate, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) { for (const child of node) findAll(child, predicate, out); return out }
  if (predicate(node)) out.push(node)
  for (const child of node.children ?? []) findAll(child, predicate, out)
  return out
}

describe('key-ready finance questions', () => {
  it('offers two free examples first and marks the two paid ones', () => {
    const client = loadClient()
    assert.equal(client.KEY_READY_SLOT, 'ftshare.settings.key-ready')
    assert.deepEqual(client.KEY_READY_QUESTIONS.map(q => [q.id, q.title, q.tier]), [
      ['lhb', '游资龙虎榜', 'free'],
      ['mood', '市场情绪', 'free'],
      ['limit-up', '涨停复盘归因', 'paid'],
      ['minute-flow', '板块分钟资金流', 'paid'],
    ])
    assert.equal(client.KEY_READY_QUESTIONS[0].prompt, '看最近一个交易日的龙虎榜：净买入最多的 3 只股票分别是谁在买？机构和游资有何共识？画出净买入前 10 的个股。')
    assert.equal(client.KEY_READY_QUESTIONS[1].prompt, '最近一个交易日市场情绪如何？用涨停、跌停、炸板家数和连板晋级率、破板率说明，画出连板梯队分布和晋级率图。')
    assert.equal(client.KEY_READY_QUESTIONS[2].prompt, '复盘最近一个交易日的涨停：用涨停简报和对外归因报告挑 3 只代表股讲清涨停原因，再按连板高度画一张梯队图。')
    assert.equal(client.KEY_READY_QUESTIONS[3].prompt, '最近一个交易日主力资金净流入最多的 5 个板块是哪些？画出它们当天的分钟资金流曲线，并标出资金流入最集中的时段。')
  })

  it('keeps one persistent dock: paid rows are locked only when the paid probe is not confirmed', () => {
    const client = loadClient()
    const registrations = []
    const slots = {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    }
    client.apply({
      slots,
      inject: (_deps, callback) => callback({ slots, uiWorkspace: { startSession() {} } }),
    })
    const guide = registrations.find(entry => entry.options.name === 'ftshare.settings.key-ready')
    assert.ok(guide, 'key-ready contribution was not registered')
    assert.equal(guide.options.id, 'finance-questions')
    const tree = guide.component({ mode: 'ready', paidAvailable: false, close: () => {} })
    assert.equal(tree.type, 'div')
    assert.equal(tree.props.className, 'fts-guide-dock is-ready')
    const text = textOf(tree).join(' ')
    assert.match(text, /配置 Key 后，可以直接这样问/u)
    for (const question of client.KEY_READY_QUESTIONS) {
      assert.ok(text.includes(question.title))
      assert.ok(text.includes(question.prompt))
    }
    assert.equal(text.includes('免费'), false, 'tier tags are gone')
    assert.equal(text.includes('付费档'), false, 'tier tags are gone')
    assert.equal(findAll(tree, node => String(node?.props?.className ?? '').includes('fts-q-badge')).length, 0)
    const rows = findAll(tree, node => String(node?.props?.className ?? '').split(' ').includes('fts-q'))
    assert.equal(rows.length, 4)
    assert.ok(rows.every(row => row.type === 'button' && row.props.type === 'button'))
    assert.deepEqual(rows.map(row => [row.props['data-tier'], row.props.className, row.props['aria-disabled'], row.props.tabIndex, typeof row.props.onClick]), [
      ['free', 'fts-q', undefined, 0, 'function'],
      ['free', 'fts-q', undefined, 0, 'function'],
      ['paid', 'fts-q is-locked', 'true', -1, 'undefined'],
      ['paid', 'fts-q is-locked', 'true', -1, 'undefined'],
    ])
    const actions = findAll(tree, node => String(node?.props?.className ?? '').includes('fts-q-action'))
    assert.equal(actions.length, 4)
    assert.deepEqual(actions.map(action => action.props.className), ['fts-q-action', 'fts-q-action', 'fts-q-action is-lock', 'fts-q-action is-lock'])
    assert.deepEqual(actions.slice(0, 2).map(action => action.props['aria-hidden']), ['true', 'true'])
    const locks = actions.slice(2)
    assert.equal(locks.length, 2)
    for (const lock of locks) {
      assert.equal(lock.props.role, 'img')
      assert.equal(lock.props['aria-label'], '需要付费接口')
      assert.equal(lock.props.title, '需要付费接口')
      assert.equal(lock.props['data-tip'], '需要付费接口')
      assert.equal(lock.props.onClick, undefined)
      assert.equal(findAll(lock, node => node?.type === 'svg').length, 1)
    }
  })

  it('paid capability confirmed: the same four rows are all enabled and show arrows', () => {
    const client = loadClient()
    const registrations = []
    const slots = {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    }
    client.apply({
      slots,
      inject: (_deps, callback) => callback({ slots, uiWorkspace: { startSession() {} } }),
    })
    const guide = registrations.find(entry => entry.options.name === 'ftshare.settings.key-ready')
    const tree = guide.component({ mode: 'ready', paidAvailable: true, close: () => {} })
    const rows = findAll(tree, node => String(node?.props?.className ?? '').split(' ').includes('fts-q'))
    assert.equal(rows.length, 4)
    assert.ok(rows.every(row => row.props.className === 'fts-q' && row.props['aria-disabled'] === undefined && row.props.tabIndex === 0 && typeof row.props.onClick === 'function'))
    const actions = findAll(tree, node => String(node?.props?.className ?? '').includes('fts-q-action'))
    assert.deepEqual(actions.map(action => action.props.className), ['fts-q-action', 'fts-q-action', 'fts-q-action', 'fts-q-action'])
    assert.ok(actions.every(action => action.props.role === undefined && action.props['data-tip'] === undefined && action.props['aria-hidden'] === 'true'))
  })

  it('previews the same rows before setup: buttons stay disabled, untabbable and visually identical', () => {
    const client = loadClient()
    const registrations = []
    const slots = {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    }
    client.apply({
      slots,
      inject: (_deps, callback) => callback({ slots, uiWorkspace: { startSession() {} } }),
    })
    const guide = registrations.find(entry => entry.options.name === 'ftshare.settings.key-ready')
    const tree = guide.component({ mode: 'preview', paidAvailable: false, close: () => { throw new Error('preview must not close settings') } })
    assert.equal(tree.type, 'div')
    assert.equal(tree.props.className, 'fts-guide-dock is-preview')
    const text = textOf(tree).join(' ')
    assert.match(text, /配置 Key 后，可以直接这样问/u)
    assert.equal(text.includes('免费'), false, 'preview has no free tag or subtitle')
    assert.equal(text.includes('付费'), false, 'preview has no paid tag or subtitle')
    for (const question of client.KEY_READY_QUESTIONS) {
      assert.ok(text.includes(question.title))
      assert.ok(text.includes(question.prompt))
    }
    const rows = findAll(tree, node => String(node?.props?.className ?? '').split(' ').includes('fts-q'))
    assert.equal(rows.length, 4)
    assert.deepEqual(rows.map(row => row.type), ['button', 'button', 'button', 'button'])
    assert.deepEqual(rows.map(row => row.props['data-tier']), ['free', 'free', 'paid', 'paid'])
    assert.ok(rows.every(row => row.props.onClick === undefined && row.props['aria-disabled'] === 'true' && row.props.tabIndex === -1))
    assert.deepEqual(new Set(rows.map(row => row.props.className)), new Set(['fts-q']))
    assert.equal(findAll(tree, node => String(node?.props?.className ?? '').includes('fts-q-badge')).length, 0)
    assert.equal(findAll(tree, node => String(node?.props?.className ?? '').includes('is-locked')).length, 0)
    const actions = findAll(tree, node => String(node?.props?.className ?? '').includes('fts-q-action'))
    assert.deepEqual(actions.map(action => action.props.className), ['fts-q-action', 'fts-q-action', 'fts-q-action', 'fts-q-action'])
    assert.ok(actions.every(action => action.props.role === undefined && action.props['data-tip'] === undefined && action.props['aria-hidden'] === 'true'))
  })

  it('clicking a question closes settings and prefills a finance conversation without sending', () => {
    const client = loadClient()
    const registrations = []
    const calls = []
    const slots = {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    }
    const uiWorkspace = {
      startSession: (...args) => calls.push(['startSession', ...args]),
    }
    client.apply({
      slots,
      inject: (deps, callback) => {
        assert.deepEqual(deps, ['slots', 'uiWorkspace'])
        callback({ slots, uiWorkspace })
      },
    })
    const guide = registrations.find(entry => entry.options.name === 'ftshare.settings.key-ready')
    const tree = guide.component({ mode: 'ready', paidAvailable: true, close: () => calls.push(['close']) })
    const buttons = findAll(tree, node => node?.props?.className === 'fts-q')
    assert.equal(buttons.length, 4)
    for (const [index, button] of buttons.entries()) {
      calls.length = 0
      button.props.onClick()
      assert.deepEqual(calls, [
        ['startSession', undefined, {
          agentPreset: 'ft-finance',
          prompt: client.KEY_READY_QUESTIONS[index].prompt,
          clearPreviousDraft: false,
        }],
        ['close'],
      ])
    }
  })

  it('the contribution stays dormant without uiWorkspace or the new base slot', () => {
    const client = loadClient()
    const registrations = []
    let injectedDeps
    client.apply({
      slots: {
        inject: (_key, callback) => callback(),
        register: (options, component) => registrations.push({ options, component }),
      },
      inject: (deps, callback) => {
        injectedDeps = deps
        void callback
      },
    })
    assert.deepEqual(injectedDeps, ['slots', 'uiWorkspace'])
    assert.equal(registrations.some(entry => entry.options.name === 'ftshare.settings.key-ready'), false)

    // A newer base declares the seat but an older host has no uiWorkspace: the
    // optional injection never runs, so nothing registers into the absent seat.
    const pending = []
    client.apply({
      slots: {
        inject: (key, callback) => pending.push([key, callback]),
        register: (options, component) => registrations.push({ options, component }),
      },
      inject: () => {},
    })
    for (const [, callback] of pending) callback()
    assert.equal(registrations.some(entry => entry.options.name === 'ftshare.settings.key-ready'), false)
  })
})
