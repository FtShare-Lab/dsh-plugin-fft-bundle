/**
 * The runtime card's Agent paths open a fresh finance-mode conversation with a
 * prompt prefilled — never a clipboard copy, modal, toast or auto-send. These
 * tests render the built browser bundle against a tiny hooks runtime and the
 * real fetch route contract, so labels, state exclusivity and startSession
 * arguments are checked on what users actually receive.
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function h(type, props, ...children) {
  return { type, props: props ?? {}, children }
}

function sameDeps(left, right) {
  if (left === undefined || right === undefined) return false
  return left.length === right.length && left.every((value, index) => Object.is(value, right[index]))
}

function createHooks() {
  const hooks = []
  let cursor = 0
  let pendingEffects = []
  let dirty = false

  const React = {
    createElement: h,
    useState(initial) {
      const i = cursor++
      if (hooks[i] === undefined) hooks[i] = { value: typeof initial === 'function' ? initial() : initial }
      const holder = hooks[i]
      const setValue = next => {
        const value = typeof next === 'function' ? next(holder.value) : next
        if (Object.is(value, holder.value)) return
        holder.value = value
        dirty = true
      }
      return [holder.value, setValue]
    },
    useEffect(effect, deps) {
      const i = cursor++
      const previous = hooks[i]
      if (previous !== undefined && sameDeps(previous.deps, deps)) return
      hooks[i] = { deps, cleanup: previous?.cleanup }
      pendingEffects.push({ i, effect })
    },
    useCallback(fn, deps) {
      const i = cursor++
      const previous = hooks[i]
      if (previous !== undefined && sameDeps(previous.deps, deps)) return previous.fn
      hooks[i] = { fn, deps }
      return fn
    },
    useRef(initial) {
      const i = cursor++
      if (hooks[i] === undefined) hooks[i] = { current: initial }
      return hooks[i]
    },
  }

  async function render(Component, props) {
    let tree
    for (let round = 0; round < 30; round += 1) {
      cursor = 0
      pendingEffects = []
      dirty = false
      tree = Component(props)
      for (const { i, effect } of pendingEffects) {
        const slot = hooks[i]
        if (typeof slot.cleanup === 'function') slot.cleanup()
        slot.cleanup = effect() ?? undefined
      }
      await tick()
      await tick()
      if (!dirty) return tree
    }
    throw new Error('runtime card did not settle')
  }

  function unmount() {
    for (const slot of hooks) {
      if (typeof slot?.cleanup === 'function') slot.cleanup()
    }
  }

  return { React, render, unmount }
}

function allRawNodes(node, out = []) {
  if (Array.isArray(node)) {
    for (const child of node) allRawNodes(child, out)
    return out
  }
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (typeof node.type === 'string') out.push(node)
  for (const child of node.children ?? []) allRawNodes(child, out)
  return out
}

function rawText(node) {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(rawText).join('')
  if (node === null || node === undefined || typeof node !== 'object' || typeof node.type !== 'string') return ''
  return (node.children ?? []).map(rawText).join('')
}

function buttonText(button) {
  return rawText(button).trim()
}

function buttons(tree) {
  return allRawNodes(tree).filter(node => node.type === 'button'
    && String(node.props.className ?? '').split(' ').some(name => name === 'ftr-btn' || name === 'ftr-diagnose'))
}

function json(body) {
  return { ok: true, status: 200, json: async () => structuredClone(body) }
}

const PATHS = {
  cacheDir: '/cache/dsh_kline',
  venv: '/cache/dsh_kline/venv',
  packageRoot: '/pkg/superkline',
  hostPid: '4242',
  logsDir: '/cache/dsh_kline/logs',
  servicesDir: '/cache/dsh_kline/runtime/services',
  runtimeDir: '/cache/dsh_kline/runtime',
  backendStatusPath: '/cache/dsh_kline/logs/backend-4242.json',
  backendLogPath: '/cache/dsh_kline/logs/backend-4242.log',
  bootstrapLog: '/cache/dsh_kline/bootstrap.log',
}

const CONFIG = { pythonBaseUrl: 'https://example.test/pbs', timeoutMs: 600_000, source: 'default' }
const SOURCES = { default: 'https://example.test/pbs', official: 'https://example.test/official' }

function bodyFor(status) {
  return { ok: true, status, config: CONFIG, sources: SOURCES, paths: PATHS, requirements: { github: [] } }
}

const READY = {
  phase: 'ready', step: 3, totalSteps: 3, message: '运行环境已就绪。', updatedAt: '2026-12-24T00:00:00.000Z',
  python: { version: '3.12.14', path: PATHS.venv },
  venv: { path: PATHS.venv },
  deps: { count: 42, talib: '0.8.2' },
}

const MISSING = {
  phase: 'missing', step: 0, totalSteps: 3, message: 'Python 运行环境尚未配置。', updatedAt: '2026-12-24T00:00:00.000Z',
}

function boot(getStatus, workspaceCalls, workspace) {
  const harness = createHooks()
  const spec = (() => {
    let captured
    const fakeWindow = { __ModuleLoader__: { load: candidate => { captured = candidate } }, dispatchEvent() {} }
    new Function('window', 'require', 'navigator', source)(fakeWindow, id => {
      if (id === 'react') return harness.React
      throw new Error(`unexpected require: ${id}`)
    }, { language: 'zh-CN' })
    assert.ok(captured)
    return captured
  })()
  const client = spec.factory(id => {
    if (id === 'react') return harness.React
    throw new Error(`unexpected require: ${id}`)
  })
  const registrations = []
  const ctx = {
    slots: {
      inject: (_key, callback) => callback(),
      register: (options, component) => registrations.push({ options, component }),
    },
    inject: (_deps, callback) => callback({
      slots: ctx.slots,
      uiWorkspace: workspace === undefined ? { startSession: (...args) => workspaceCalls.push(['startSession', ...args]) } : workspace,
    }),
  }
  client.apply(ctx)
  const runtime = registrations.find(entry => entry.options.id === 'runtime')
  assert.ok(runtime)
  return { harness, runtime: runtime.component, client }
}

describe('runtime Agent actions', () => {
  it('ready shows only the new K-line diagnosis entry and opens chat with the debug prompt', async () => {
    const originalFetch = globalThis.fetch
    const calls = []
    const { harness, runtime } = boot(() => READY, calls)
    globalThis.fetch = async () => json(bodyFor(READY))
    try {
      const close = () => calls.push(['close'])
      const tree = await harness.render(runtime, { close })
      const actions = buttons(tree)
      assert.equal(actions.length, 1)
      assert.equal(buttonText(actions[0]), 'K 线不可用？点此让 Agent 排查')
      assert.equal(actions[0].props.className, 'ftr-diagnose')
      assert.equal(actions[0].children.filter(child => child?.type === 'svg').length, 2, 'the diagnosis action carries a question-mark icon and a trailing arrow')
      const row = allRawNodes(tree).find(node => node.props.className === 'ftr-ready-details')
      assert.ok(row, 'the ready details wrapper exists')
      assert.equal(row.children[0].props.className, 'ftr-ready-head')
      const headButtons = row.children[0].children.filter(child => child?.type === 'button')
      assert.deepEqual(headButtons.map(button => button.props.className), ['ftr-details-toggle', 'ftr-diagnose'])
      assert.equal(buttonText(headButtons[0]), '运行详情')
      assert.equal(headButtons[0].props['aria-expanded'], false)
      assert.equal(headButtons[0].props['aria-controls'], 'ftr-runtime-rows')
      assert.equal(row.children[1].props.id, 'ftr-runtime-rows')
      assert.equal(row.children[1].props.hidden, true, 'mounted-already-ready starts collapsed')
      assert.doesNotMatch(rawText(tree), /Python 环境已配置完成|自动配置|让 Agent 帮助配置/u)

      headButtons[0].props.onClick()
      await tick()
      const opened = await harness.render(runtime, { close })
      assert.equal(allRawNodes(opened).find(node => node.props.className === 'ftr-details-toggle').props['aria-expanded'], true)
      assert.equal(allRawNodes(opened).find(node => node.props.id === 'ftr-runtime-rows').props.hidden, false)
      allRawNodes(opened).find(node => node.props.className === 'ftr-details-toggle').props.onClick()
      await tick()
      const closed = await harness.render(runtime, { close })
      assert.equal(allRawNodes(closed).find(node => node.props.id === 'ftr-runtime-rows').props.hidden, true)

      actions[0].props.onClick()
      assert.equal(calls.length, 2)
      assert.deepEqual(calls[1], ['close'])
      const [method, workspaceId, options] = calls[0]
      assert.equal(method, 'startSession')
      assert.equal(workspaceId, undefined)
      assert.equal(options.agentPreset, 'ft-finance')
      assert.equal(options.clearPreviousDraft, false)
      assert.match(options.prompt, /【背景】/u)
      assert.match(options.prompt, /Python 3\.12\.14/u)
      assert.match(options.prompt, /42 个包（含 TA-Lib 0\.8\.2）/u)
      assert.match(options.prompt, /PID：4242/u)
      assert.match(options.prompt, /backend-4242\.json/u)
      assert.match(options.prompt, /只读检查/u)
    } finally {
      harness.unmount()
      globalThis.fetch = originalFetch
    }
  })

  it('not-ready keeps 自动配置 and Agent help side by side, and Agent help opens chat with install guidance', async () => {
    const originalFetch = globalThis.fetch
    const calls = []
    const { harness, runtime } = boot(() => MISSING, calls)
    globalThis.fetch = async () => json(bodyFor(MISSING))
    try {
      const close = () => calls.push(['close'])
      const tree = await harness.render(runtime, { close })
      const actions = buttons(tree)
      assert.deepEqual(actions.map(buttonText), ['自动配置', '让 Agent 帮助配置'])
      assert.equal(actions[0].props.className, 'ftr-btn ftr-primary')
      assert.equal(actions[1].props.className, 'ftr-btn')
      assert.equal(actions[1].children.filter(child => child?.type === 'svg').length, 1, 'the Agent install button carries a trailing right arrow')
      assert.doesNotMatch(rawText(tree), /K 线不可用？点此让 Agent 排查/u)

      actions[1].props.onClick()
      assert.equal(calls.length, 2)
      assert.deepEqual(calls[1], ['close'])
      const [method, workspaceId, options] = calls[0]
      assert.equal(method, 'startSession')
      assert.equal(workspaceId, undefined)
      assert.equal(options.agentPreset, 'ft-finance')
      assert.equal(options.clearPreviousDraft, false)
      assert.match(options.prompt, /【背景】/u)
      assert.match(options.prompt, /run-dsh-kline\.mjs/u)
      assert.match(options.prompt, /还没准备过/u)
    } finally {
      harness.unmount()
      globalThis.fetch = originalFetch
    }
  })

  it('installing shows only the existing cancel action', async () => {
    const originalFetch = globalThis.fetch
    const calls = []
    const installing = { phase: 'installing', step: 1, totalSteps: 3, message: '正在安装运行依赖。', updatedAt: '2026-12-24T00:00:00.000Z' }
    const { harness, runtime } = boot(() => installing, calls)
    globalThis.fetch = async () => json(bodyFor(installing))
    try {
      const tree = await harness.render(runtime, {})
      assert.deepEqual(buttons(tree).map(buttonText), ['取消'])
      assert.doesNotMatch(rawText(tree), /K 线排查|Agent 帮助配置/u)
    } finally {
      harness.unmount()
      globalThis.fetch = originalFetch
    }
  })

  it('shows the completion tip only after this mounted card finishes configuring', async () => {
    const originalFetch = globalThis.fetch
    const calls = []
    let finished = false
    const handlers = (url, init) => {
      if (init?.method === 'POST') {
        const payload = JSON.parse(String(init.body))
        assert.equal(payload.action, 'start')
        finished = true
        return json({ ok: true, status: { ...MISSING, phase: 'installing', step: 1, message: '正在安装运行依赖。' } })
      }
      assert.match(String(url), /\/api\/ft-runtime/u)
      return json(bodyFor(finished ? READY : MISSING))
    }
    const { harness, runtime } = boot(() => finished ? READY : MISSING, calls)
    globalThis.fetch = async (url, init) => handlers(url, init)
    try {
      const initial = await harness.render(runtime, {})
      assert.doesNotMatch(rawText(initial), /Python 环境已配置完成/u)

      // Start the card-owned automatic configuration; its POST flips the fake
      // host to ready, then the card's follow-up load observes the completion.
      buttons(initial).find(button => buttonText(button) === '自动配置').props.onClick()
      await tick()
      await tick()
      const completed = await harness.render(runtime, {})
      assert.match(rawText(completed), /Python 环境已配置完成。若 K 线不可用，请退出并重新打开 DSH/u)
      assert.deepEqual(buttons(completed).map(buttonText), ['K 线不可用？点此让 Agent 排查'])

      // The tip and the new action enter together; the action stays a normal-weight outlined control.
      assert.equal(buttons(completed)[0].props.className, 'ftr-diagnose is-entering')
      assert.ok(allRawNodes(completed).some(node => node.props.className === 'ftr-just-hint'), 'the completion tip is present')
      const toggle = allRawNodes(completed).find(node => node.props.className === 'ftr-details-toggle')
      assert.equal(toggle.props['aria-expanded'], true)
      const rows = allRawNodes(completed).find(node => node.props.id === 'ftr-runtime-rows')
      assert.equal(rows.props.hidden, false, 'details open with the completion state')
      assert.doesNotMatch(rawText(completed), /复制|已复制|指引已复制/u)
    } finally {
      harness.unmount()
      globalThis.fetch = originalFetch
    }
  })

  it('reports a conversation-open failure instead of closing or silently pretending success', async () => {
    const originalFetch = globalThis.fetch
    const originalWarn = console.warn
    console.warn = () => {}
    try {
      for (const workspace of [null, { startSession() { throw new Error('boom') } }]) {
        const calls = []
        const { harness, runtime } = boot(() => READY, calls, workspace)
        globalThis.fetch = async () => json(bodyFor(READY))
        try {
          const close = () => calls.push(['close'])
          const tree = await harness.render(runtime, { close })
          buttons(tree)[0].props.onClick()
          await tick()
          await tick()
          const failed = await harness.render(runtime, { close })
          assert.equal(calls.length, 0, 'neither open nor close is reported as success')
          assert.match(rawText(failed), /当前宿主无法打开新对话。/u)
        } finally {
          harness.unmount()
        }
      }
    } finally {
      console.warn = originalWarn
      globalThis.fetch = originalFetch
    }
  })

  it('still opens the conversation on an older settings shell without a close prop', async () => {
    const originalFetch = globalThis.fetch
    const calls = []
    const { harness, runtime } = boot(() => READY, calls)
    globalThis.fetch = async () => json(bodyFor(READY))
    try {
      const tree = await harness.render(runtime, {})
      buttons(tree)[0].props.onClick()
      assert.equal(calls.length, 1)
      assert.equal(calls[0][0], 'startSession')
      assert.equal(calls[0][2].agentPreset, 'ft-finance')
      await tick()
      const after = await harness.render(runtime, {})
      assert.doesNotMatch(rawText(after), /当前宿主无法打开新对话。/u)
    } finally {
      harness.unmount()
      globalThis.fetch = originalFetch
    }
  })
})

describe('runtime button typography', () => {
  it('keeps every secondary button on the same normal-weight 12px style as the existing buttons', () => {
    const rule = source.match(/\.ftr \.ftr-btn \{([^}]+)\}/u)?.[1] ?? ''
    assert.match(rule, /font-size:12px/u)
    assert.match(rule, /font-weight:400/u)
    assert.match(rule, /display:inline-flex/u)
    assert.match(rule, /align-items:center/u)
    assert.doesNotMatch(rule, /font-weight:(?:500|600|700)/u)

    const diagnose = source.match(/\.ftr \.ftr-diagnose \{([^}]+)\}/u)?.[1] ?? ''
    assert.match(diagnose, /font-size:12px/u)
    assert.match(diagnose, /font-weight:400/u)
    assert.match(diagnose, /flex:none/u)
    assert.match(diagnose, /margin-left:auto/u)
    assert.doesNotMatch(diagnose, /position:absolute/u)
    assert.match(diagnose, /height:28px/u)
    assert.match(diagnose, /padding:0 10px/u)
    assert.match(diagnose, /border:1px solid var\(--ftshare-control,#696c77\)/u)
    assert.match(diagnose, /border-radius:8px/u)
    assert.match(diagnose, /background:var\(--ftshare-panel,#292a30\)/u)
    assert.doesNotMatch(diagnose, /font-weight:(?:500|600|700)/u)
    assert.match(source, /\.ftr \.ftr-diagnose:hover \.ftr-diagnose-arrow[^{]*\{[^}]*transform:translateX\(2px\)/u)
    assert.match(source, /\.ftr \.ftr-just-hint \{[^}]*animation:ftr-fade-in \.15s ease-out both/u)
    assert.match(source, /\.ftr \.ftr-diagnose\.is-entering \{ animation:ftr-fade-in \.15s ease-out both; \}/u)
    assert.match(source, /@media\(prefers-reduced-motion:reduce\) \{ \.ftr \.ftr-spinner \{ animation:none; \} \.ftr \.ftr-just-hint,\.ftr \.ftr-diagnose\.is-entering \{ animation:none; \} \}/u)
  })
})
