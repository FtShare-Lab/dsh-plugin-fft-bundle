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
    useRef: value => ({ current: value }),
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
  function boot() {
    const client = loadClient()
    const registrations = []
    const calls = []
    const slots = {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    }
    const uiWorkspace = { startSession: (...args) => calls.push(['startSession', ...args]) }
    client.apply({
      slots,
      inject: (deps, callback) => {
        assert.deepEqual(deps, ['slots', 'uiWorkspace'])
        callback({ slots, uiWorkspace })
      },
    })
    const guide = registrations.find(entry => entry.options.name === 'ftshare.settings.key-ready')
    return { client, guide, calls }
  }
  const actionClass = node => String(node?.props?.className ?? '')
  const isRow = node => actionClass(node).split(' ').includes('fts-q')
  const isAction = node => actionClass(node).includes('fts-q-action')

  it('offers four unique questions: free first, paid last', () => {
    const { client, guide } = boot()
    const tree = guide.component({ mode: 'ready', paidAvailable: false, close: () => {} })
    const text = textOf(tree).join(' ')
    assert.match(text, /配置 Key 后，可以直接这样问/u)
    const questions = client.KEY_READY_QUESTIONS
    assert.equal(questions.length, 4)
    assert.equal(new Set(questions.map(q => q.id)).size, questions.length)
    for (const question of questions) {
      assert.ok(question.title.trim().length > 0)
      assert.ok(question.prompt.trim().length > 0)
      assert.ok(text.includes(question.title))
      assert.ok(text.includes(question.prompt))
    }
    assert.deepEqual(questions.map(q => q.tier), ['free', 'free', 'paid', 'paid'])
    assert.equal(text.includes('试用'), false)
    assert.equal(text.includes('剩余'), false)
  })

  it('ready without paid access: free rows run, paid rows are real external links with lock plus small arrow', () => {
    const { client, guide } = boot()
    const tree = guide.component({ mode: 'ready', paidAvailable: false, close: () => {} })
    const rows = findAll(tree, isRow)
    assert.equal(rows.length, 4)
    assert.deepEqual(rows.map(row => row.type), ['button', 'button', 'a', 'a'])
    assert.ok(rows.slice(0, 2).every(row => typeof row.props.onClick === 'function' && row.props['aria-disabled'] === undefined && row.props.tabIndex !== -1))
    for (const link of rows.slice(2)) {
      assert.equal(link.props.href, 'https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh')
      assert.equal(link.props.target, '_blank')
      assert.equal(link.props.rel, 'noreferrer')
      assert.equal(link.props.className, 'fts-q is-locked')
      assert.equal(link.props.title, '需要付费接口 · 前往 FtShare 了解')
      assert.equal(link.props['aria-label'], `需要付费接口 · 前往 FtShare 了解：${client.KEY_READY_QUESTIONS.find(q => q.title === link.props['aria-label'].split('：')[1]).title}`)
      assert.ok(link.props['aria-label'].startsWith('需要付费接口 · 前往 FtShare 了解：'))
      assert.ok(link.props['aria-label'].endsWith(link.props.title === '需要付费接口 · 前往 FtShare 了解' ? link.props['aria-label'].split('：')[1] : ''))
      assert.equal(link.props.onClick, undefined)
      assert.equal(link.props['aria-disabled'], undefined)
      assert.equal(link.props.tabIndex, undefined)
    }
    const actions = findAll(tree, isAction)
    assert.deepEqual(actions.map(action => action.props.className), ['fts-q-action', 'fts-q-action', 'fts-q-action is-lock', 'fts-q-action is-lock'])
    for (const lock of actions.slice(2)) {
      assert.equal(lock.props['data-tip'], '需要付费接口 · 前往 FtShare 了解')
      assert.equal(lock.props['aria-hidden'], 'true')
      assert.equal(lock.props.role, undefined)
      const svgs = findAll(lock, node => node?.type === 'svg')
      assert.equal(svgs.length, 2, 'lock is kept and a second small external arrow is added')
      assert.match(String(svgs[1].props.className), /fts-q-ext/)
    }
  })

  it('paid capability confirmed: all four rows are buttons with plain arrows', () => {
    const { guide } = boot()
    const tree = guide.component({ mode: 'ready', paidAvailable: true, close: () => {} })
    const rows = findAll(tree, isRow)
    assert.equal(rows.length, 4)
    assert.ok(rows.every(row => row.type === 'button' && row.props.className === 'fts-q' && row.props['aria-disabled'] === undefined && row.props.tabIndex !== -1 && typeof row.props.onClick === 'function'))
    const actions = findAll(tree, isAction)
    assert.deepEqual(actions.map(action => action.props.className), ['fts-q-action', 'fts-q-action', 'fts-q-action', 'fts-q-action'])
    assert.ok(actions.every(action => action.props.role === undefined && action.props['data-tip'] === undefined && action.props['aria-hidden'] === 'true'))
    assert.ok(actions.every(action => findAll(action, node => node?.type === 'svg').length === 1))
  })

  it('preview keeps the same title; free rows are clickable and paid rows link to FtShare', () => {
    const { guide } = boot()
    const tree = guide.component({ mode: 'preview', paidAvailable: false, freeRunAvailable: true, close: () => { throw new Error('preview must not close settings') } })
    assert.equal(tree.props.className, 'fts-guide-dock is-preview')
    const text = textOf(tree).join(' ')
    assert.match(text, /配置 Key 后，可以直接这样问/u)
    assert.equal(text.includes('免费'), false)
    assert.equal(text.includes('付费'), false)
    const rows = findAll(tree, isRow)
    assert.deepEqual(rows.map(row => row.type), ['button', 'button', 'a', 'a'])
    assert.deepEqual(rows.map(row => row.props['data-tier']), ['free', 'free', 'paid', 'paid'])
    assert.ok(rows.slice(0, 2).every(row => typeof row.props.onClick === 'function' && row.props['aria-disabled'] === undefined && row.props.tabIndex !== -1))
    assert.ok(rows.slice(2).every(link => link.props.href === 'https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh' && link.props.target === '_blank'))
    assert.equal(findAll(tree, isAction).length, 4)
    assert.equal(findAll(tree, node => actionClass(node).includes('fts-q-ext')).length, 2)
  })

  it('a preview free click runs when the fresh host check allows it and closes settings', async () => {
    const { client, guide, calls } = boot()
    let checks = 0
    const tree = guide.component({
      mode: 'preview', paidAvailable: false, freeRunAvailable: true,
      canRunFree: async () => { checks += 1; return true },
      onKeyRequired: () => { throw new Error('must not ask for Key when allowed') },
      close: () => calls.push(['close']),
    })
    const buttons = findAll(tree, node => node?.type === 'button' && isRow(node))
    await buttons[0].props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(checks, 1)
    assert.deepEqual(calls, [
      ['startSession', undefined, { agentPreset: 'ft-finance', prompt: client.KEY_READY_QUESTIONS[0].prompt, clearPreviousDraft: false }],
      ['close'],
    ])
  })

  it('a free click after access ran out does not open a session; it asks the card to focus the Key field', async () => {
    const { client, guide, calls } = boot()
    let asked = 0
    const tree = guide.component({
      mode: 'preview', paidAvailable: false, freeRunAvailable: true,
      canRunFree: async () => false,
      onKeyRequired: () => { asked += 1 },
      close: () => calls.push(['close']),
    })
    const buttons = findAll(tree, node => node?.type === 'button' && isRow(node))
    await buttons[1].props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(asked, 1)
    assert.deepEqual(calls, [], 'no session, no close, no model turn')
    assert.equal(textOf(tree).join(' ').includes('请先配置 FtShare Key。'), false, 'the hint belongs to the Key card, not the inert question list')
  })

  it('paid-capable clicks still close settings and prefill a finance conversation without sending', async () => {
    const { client, guide, calls } = boot()
    let asked = 0
    const tree = guide.component({ mode: 'ready', paidAvailable: true, canRunFree: async () => true, onKeyRequired: () => { asked += 1 }, close: () => calls.push(['close']) })
    const buttons = findAll(tree, node => node?.type === 'button' && isRow(node))
    assert.equal(buttons.length, 4)
    for (const [index, button] of buttons.entries()) {
      calls.length = 0
      button.props.onClick()
      await new Promise(resolve => setImmediate(resolve))
      assert.deepEqual(calls, [
        ['startSession', undefined, { agentPreset: 'ft-finance', prompt: client.KEY_READY_QUESTIONS[index].prompt, clearPreviousDraft: false }],
        ['close'],
      ])
    }
    assert.equal(asked, 0)
  })

  it('ignores repeated clicks while the live access check is in flight', async () => {
    const { client, guide, calls } = boot()
    let checks = 0
    let release
    const pending = new Promise(resolve => { release = resolve })
    const tree = guide.component({ mode: 'preview', paidAvailable: false, freeRunAvailable: true, canRunFree: async () => { checks += 1; return pending }, close: () => calls.push(['close']) })
    const buttons = findAll(tree, node => node?.type === 'button' && isRow(node))
    buttons[0].props.onClick()
    buttons[0].props.onClick()
    buttons[1].props.onClick()
    assert.equal(checks, 1, 'only one live host check may be in flight')
    release(true)
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(calls.length, 2, 'exactly one conversation and one close')
    assert.equal(calls[0][0], 'startSession')
    assert.equal(calls[0][2].prompt, client.KEY_READY_QUESTIONS[0].prompt)
  })

  it('a transport failure is reported as a check problem, not as a missing Key', async () => {
    const { client, guide, calls } = boot()
    let checkFailures = 0
    const tree = guide.component({
      mode: 'preview', paidAvailable: false, freeRunAvailable: true,
      canRunFree: async () => { throw new Error('rpc unavailable') },
      onKeyRequired: () => { throw new Error('must not label transport failure as key required') },
      onCheckFailed: () => { checkFailures += 1 },
      close: () => calls.push(['close']),
    })
    const first = findAll(tree, node => node?.type === 'button' && isRow(node))[0]
    await first.props.onClick()
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(checkFailures, 1)
    assert.deepEqual(calls, [], 'no session and no close on an inconclusive check')
    assert.ok(client.KEY_READY_QUESTIONS.length === 4)
  })

  it('preview fails closed when a legacy host supplies no live access check', async () => {
    const { guide, calls } = boot()
    const tree = guide.component({ mode: 'preview', paidAvailable: false, close: () => calls.push(['close']) })
    const buttons = findAll(tree, node => node?.type === 'button' && isRow(node))
    assert.ok(buttons.every(button => button.props['aria-disabled'] === 'true' && button.props.tabIndex === -1 && button.props.onClick === undefined), 'legacy preview keeps disabled semantics')
    assert.deepEqual(calls, [], 'missing props must not launch a session')
  })

  it('free buttons keep their full prompt as the accessible name; paid links use the fixed short warning', () => {
    const { guide } = boot()
    const tree = guide.component({ mode: 'ready', paidAvailable: false, close: () => {} })
    for (const button of findAll(tree, node => node?.type === 'button' && isRow(node))) {
      assert.equal(button.props['aria-label'], undefined, 'content supplies title and prompt')
      assert.ok(textOf(button).join(' ').includes('？'))
    }
    for (const link of findAll(tree, node => node?.type === 'a' && isRow(node))) {
      assert.ok(link.props['aria-label'].startsWith('需要付费接口 · 前往 FtShare 了解：'))
      assert.ok(link.props['aria-label'].length > '需要付费接口 · 前往 FtShare 了解：'.length)
    }
  })

  it('the contribution stays dormant without uiWorkspace or the new base slot', () => {
    const client = loadClient()
    const registrations = []
    let injectedDeps
    client.apply({
      slots: { inject: (_key, callback) => callback(), register: (options, component) => registrations.push({ options, component }) },
      inject: (deps, callback) => { injectedDeps = deps; void callback },
    })
    assert.deepEqual(injectedDeps, ['slots', 'uiWorkspace'])
    assert.equal(registrations.some(entry => entry.options.name === 'ftshare.settings.key-ready'), false)
    const pending = []
    client.apply({ slots: { inject: (key, callback) => pending.push([key, callback]), register: (options, component) => registrations.push({ options, component }) }, inject: () => {} })
    for (const [, callback] of pending) callback()
    assert.equal(registrations.some(entry => entry.options.name === 'ftshare.settings.key-ready'), false)
  })
})
