/**
 * Browser half of the FT watchlist.
 *
 * Two surfaces share one host document: the right-sidebar workbench (editing,
 * group management) and the bottom bar (entry plus a few quote slots). The
 * bottom bar claims shell.bottom with a lower priority than the shipped
 * Developer Tools inspector and releases the slot when disabled.
 */
window.__ModuleLoader__.load({
  id: '@dsh-ft/dsh-fft-watchlist',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const { useEffect, useMemo, useRef, useState } = React
    const h = React.createElement

    const TAB_ID = '@dsh-ft/dsh-fft-watchlist/tab'
    const KIND = 'ft-watchlist'
    const STATE_ROUTE = '/api/ft-watchlist/state'
    const PREFS_ROUTE = '/api/ft-watchlist/preferences'
    const QUOTES_ROUTE = '/api/ft-watchlist/quotes'
    const REFRESH_OPTIONS = [[0, '手动'], [60, '1 分钟'], [300, '5 分钟'], [900, '15 分钟'], [3600, '60 分钟']]
    const MAX_BAR_ITEMS = 12
    const DEFAULT_BAR_ITEMS = 3
    const SETTINGS_LABEL = '自选行情'

    const CSS = `
.ftw-tab { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 12px; box-sizing: border-box; color: var(--dsw-alias-label-primary, #1f2329); font-size: 12px; }
.ftw-toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08)); }
.ftw-title { font-size: 14px; font-weight: 600; margin-right: auto; }
.ftw-btn { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 6px; padding: 4px 8px; font: inherit; cursor: pointer; }
.ftw-btn:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04)); }
.ftw-btn:disabled { opacity: .45; cursor: default; }
.ftw-btn.is-active { border-color: var(--dsw-alias-brand-primary, #4f7cff); color: var(--dsw-alias-brand-primary, #4f7cff); }
.ftw-select { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 6px; padding: 3px 6px; font: inherit; max-width: 110px; }
.ftw-input { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 6px; padding: 4px 7px; font: inherit; min-width: 0; }
.ftw-addrow { display: flex; gap: 6px; padding: 8px 0; }
.ftw-addrow .ftw-input:first-child { flex: 1 1 90px; }
.ftw-addrow .ftw-input:nth-child(2) { flex: 1 1 90px; }
.ftw-groups { display: flex; gap: 6px; flex-wrap: wrap; padding: 8px 0 4px; }
.ftw-chip { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); border-radius: 999px; padding: 3px 9px; font: inherit; cursor: pointer; }
.ftw-chip.is-active { border-color: var(--dsw-alias-brand-primary, #4f7cff); color: var(--dsw-alias-brand-primary, #4f7cff); }
.ftw-list { flex: 1 1 auto; min-height: 0; overflow: auto; padding-top: 4px; }
.ftw-row { display: flex; align-items: center; gap: 6px; padding: 7px 4px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); }
.ftw-row-main { flex: 1 1 auto; min-width: 0; }
.ftw-name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ftw-code { color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; margin-top: 1px; }
.ftw-row-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.ftw-mini { border: 0; background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); cursor: pointer; padding: 2px 4px; border-radius: 4px; font: inherit; }
.ftw-mini:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); }
.ftw-mini.is-on { color: var(--dsw-alias-brand-primary, #4f7cff); }
.ftw-empty { padding: 20px 8px; text-align: center; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-error { color: var(--dsw-alias-state-error-primary, #e11d48); padding: 8px 0; }
.ftw-bar { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; overflow: hidden; border-top: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); font-size: 12px; cursor: pointer; white-space: nowrap; }
.ftw-bar:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.03)); }
.ftw-bar-label { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; flex: 0 0 auto; }
.ftw-bar-items { display: flex; align-items: center; gap: 10px; flex: 1 1 auto; min-width: 0; overflow-x: auto; }
.ftw-bar-item { display: inline-flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.ftw-sparkle { border: 0; background: transparent; color: var(--dsw-alias-brand-primary, #6b8cff); cursor: pointer; padding: 0 3px; font-size: 13px; line-height: 1; }
.ftw-sparkle:hover { color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-change { font-size: 11px; margin-left: 4px; white-space: nowrap; }
.ftw-change-up { color: var(--dsw-alias-state-error-primary, #e11d48); }
.ftw-change-down { color: var(--dsw-alias-state-success-primary, #16a34a); }
.ftw-change-flat { color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-bar-time { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
.ftw-settings { display: flex; flex-direction: column; gap: 12px; padding: 4px 0; color: var(--dsw-alias-label-primary, #1f2329); font-size: 13px; }
.ftw-settings-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.ftw-settings-row label { font-size: 13px; }
.ftw-settings-note { color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
`

    function ensureStyle() {
      if (typeof document === 'undefined' || document.head === null) return
      for (const existing of document.querySelectorAll('#ftw-style')) existing.remove()
      const style = document.createElement('style')
      style.id = 'ftw-style'
      style.textContent = CSS
      document.head.appendChild(style)
    }
    ensureStyle()

    // ----------------------------------------------------------------- state
    let watchlist = null
    let loadError = ''
    let prefs = { version: 1, bottomBar: { enabled: true, refreshSec: 300, groups: {} } }
    let prefsError = ''
    let quotes = {}
    let quotesFetchedAt = ''
    let quotesError = ''
    let quotesErrorDetail = ''
    let quoteInFlight = null
    let quoteTimer = null
    let quoteLastAt = 0
    let quoteLastKey = ''
    let quoteBackoffUntil = 0
    let quoteFailureCount = 0
    let quoteTabMounts = 0
    const listeners = new Set()
    let rightService
    let workspaceService
    let syncBottomBar = () => {}

    function notify() {
      for (const listener of [...listeners]) listener()
    }

    function useStore() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force(value => value + 1)
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }, [])
      return { watchlist, loadError, prefs, prefsError, quotes, quotesFetchedAt, quotesError, quotesErrorDetail }
    }

    async function readJson(url, init) {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', ...init })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error(`HTTP ${response.status}`)
      }
      if (!response.ok) throw new Error(body?.message ?? `HTTP ${response.status}`)
      return body
    }

    async function loadState() {
      try {
        const body = await readJson(STATE_ROUTE)
        if (!body.ok) {
          loadError = body.message ?? body.error ?? '自选读取失败'
          notify()
          return
        }
        watchlist = body.watchlist
        loadError = ''
        notify()
        syncQuotes()
      } catch (error) {
        loadError = error instanceof Error ? error.message : String(error)
        notify()
      }
    }

    async function loadPrefs() {
      try {
        const body = await readJson(PREFS_ROUTE)
        if (body.ok) {
          prefs = body.preferences
          prefsError = ''
        } else {
          prefsError = body.message ?? body.error ?? '自选设置读取失败'
        }
      } catch (error) {
        prefsError = error instanceof Error ? error.message : String(error)
      }
      notify()
      syncBottomBar()
      syncQuotes()
    }

    async function saveState(next) {
      try {
        const body = await readJson(STATE_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ watchlist: next, revision: next.revision }),
        })
        if (!body.ok) {
          loadError = body.message ?? body.error ?? '自选保存失败'
          if (body.watchlist !== undefined) watchlist = body.watchlist
        } else {
          watchlist = body.watchlist
          loadError = ''
        }
      } catch (error) {
        loadError = error instanceof Error ? error.message : String(error)
      }
      notify()
      syncQuotes()
    }

    async function savePrefs(next) {
      try {
        const body = await readJson(PREFS_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ preferences: next }),
        })
        if (!body.ok) {
          prefsError = body.message ?? body.error ?? '自选设置保存失败'
        } else {
          prefs = body.preferences
          prefsError = ''
        }
      } catch (error) {
        prefsError = error instanceof Error ? error.message : String(error)
      }
      notify()
      syncBottomBar()
      syncQuotes()
    }

    function visibleQuoteSymbols() {
      const state = watchlist
      if (state === null) return []
      const groupId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
      const items = groupItems(state, groupId)
      const symbols = new Set()
      if (prefs.bottomBar.enabled) {
        for (const symbol of barSelection(groupId, items)) symbols.add(symbol)
      }
      if (quoteTabMounts > 0) {
        for (const item of items) symbols.add(item.symbol)
      }
      return [...symbols].slice(0, 50)
    }

    function formatChange(changePct) {
      if (typeof changePct !== 'number' || !Number.isFinite(changePct)) return '—'
      return `${changePct > 0 ? '+' : ''}${changePct.toFixed(2)}%`
    }

    function changeTone(changePct) {
      if (typeof changePct !== 'number' || !Number.isFinite(changePct) || changePct === 0) return 'ftw-change-flat'
      return changePct > 0 ? 'ftw-change-up' : 'ftw-change-down'
    }

    function formatQuoteTime(value) {
      if (typeof value !== 'string' || value === '') return '—'
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    }

    async function refreshQuotes(force = false) {
      if (quoteInFlight !== null) return quoteInFlight
      const symbols = visibleQuoteSymbols()
      if (symbols.length === 0) return
      const key = symbols.slice().sort().join(',')
      const interval = prefs.bottomBar.refreshSec * 1000
      if (!force && key === quoteLastKey && quoteLastAt > 0 && (interval === 0 || Date.now() - quoteLastAt < interval)) return
      if (!force && Date.now() < quoteBackoffUntil) return
      quoteInFlight = (async () => {
        const retryAfterFailure = () => {
          quoteFailureCount += 1
          const base = Math.max(60_000, interval * 2)
          quoteBackoffUntil = Date.now() + Math.min(base * (2 ** Math.min(quoteFailureCount - 1, 5)), 30 * 60_000)
        }
        try {
          const body = await readJson(QUOTES_ROUTE, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ symbols, force }),
          })
          if (body.ok) {
            const next = { ...quotes }
            for (const quote of body.quotes ?? []) next[quote.symbol] = quote
            quotes = next
            quotesFetchedAt = body.fetchedAt ?? quotesFetchedAt
            quotesError = body.stale ? '行情更新失败，显示上次数据' : ''
            quotesErrorDetail = body.stale ? '显示上次数据' : ''
            quoteFailureCount = 0
            quoteBackoffUntil = 0
          } else {
            quotesError = '行情刷新失败'
            quotesErrorDetail = body.message ?? body.error ?? ''
            retryAfterFailure()
          }
        } catch (error) {
          quotesError = '行情刷新失败'
          quotesErrorDetail = error instanceof Error ? error.message : String(error)
          retryAfterFailure()
        } finally {
          quoteLastAt = Date.now()
          quoteLastKey = key
          quoteInFlight = null
          notify()
        }
      })()
      return quoteInFlight
    }

    function syncQuotes() {
      if (quoteTimer !== null) {
        clearInterval(quoteTimer)
        quoteTimer = null
      }
      if (visibleQuoteSymbols().length === 0) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const interval = prefs.bottomBar.refreshSec * 1000
      if (interval > 0) {
        quoteTimer = setInterval(() => {
          if (document.visibilityState !== 'hidden') void refreshQuotes()
        }, interval)
      }
      const key = visibleQuoteSymbols().slice().sort().join(',')
      const due = quoteLastAt === 0 || key !== quoteLastKey || (interval > 0 && Date.now() - quoteLastAt >= interval)
      if (due) void refreshQuotes()
    }

    function cloneState() {
      return watchlist === null ? null : JSON.parse(JSON.stringify(watchlist))
    }

    function groupItems(state, groupId) {
      return state.items.filter(item => item.groupId === groupId)
    }

    function barSelection(groupId, items) {
      const explicit = prefs.bottomBar.groups?.[groupId]
      if (Array.isArray(explicit)) return explicit.slice(0, MAX_BAR_ITEMS)
      return items.slice(0, DEFAULT_BAR_ITEMS).map(item => item.symbol)
    }

    function toggleBarSymbol(groupId, symbol) {
      const state = watchlist
      if (state === null) return
      const items = groupItems(state, groupId)
      const current = barSelection(groupId, items)
      const next = current.includes(symbol)
        ? current.filter(item => item !== symbol)
        : current.length < MAX_BAR_ITEMS ? [...current, symbol] : current
      const groups = { ...(prefs.bottomBar.groups ?? {}), [groupId]: next }
      void savePrefs({ ...prefs, bottomBar: { ...prefs.bottomBar, groups } })
    }

    function openWatchlistTab() {
      if (!rightService) return
      try {
        rightService.openTab(KIND)
      } catch {}
    }

    function openDraft(prompt) {
      if (!workspaceService) return
      try {
        workspaceService.startSession(undefined, { prompt, clearPreviousDraft: true })
      } catch {}
    }

    function symbolPrompt(item) {
      return `请分析自选中的 ${item.name}（${item.symbol}）。`
    }

    function changeClass() {
      return ''
    }

    // ---------------------------------------------------------------- UI
    function Sparkle({ item }) {
      return h('button', {
        type: 'button',
        className: 'ftw-sparkle',
        title: `AI 分析 ${item.name}`,
        'aria-label': `AI 分析 ${item.name}`,
        onClick: event => {
          event.stopPropagation()
          openDraft(symbolPrompt(item))
        },
      }, '✦')
    }

    function BarIcon({ active }) {
      return h('svg', { width: 14, height: 14, viewBox: '0 0 16 16', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: 1.3 },
        h('rect', { x: 2, y: 2.5, width: 12, height: 11, rx: 1.5 }),
        h('path', { d: 'M2 10.5h12', opacity: active ? 1 : 0.55 }),
        h('path', { d: 'M5 12.5h6', opacity: active ? 1 : 0.35, strokeWidth: 2 }))
    }

    function BottomBar() {
      const { watchlist: state, loadError: error, prefs: currentPrefs, quotes, quotesFetchedAt, quotesError, quotesErrorDetail } = useStore()
      if (state === null) {
        return h('div', {
          className: 'ftw-bar',
          role: 'button',
          tabIndex: 0,
          onClick: openWatchlistTab,
        },
          h('span', { className: 'ftw-bar-label' }, h('span', null, '★'), '自选'),
          h('span', { className: error === '' ? 'ftw-bar-time' : 'ftw-error' }, error === '' ? '加载中…' : error))
      }
      const groupId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
      const items = groupItems(state, groupId)
      const selected = barSelection(groupId, items)
        .map(symbol => items.find(item => item.symbol === symbol))
        .filter(Boolean)
      return h('div', {
        className: 'ftw-bar',
        role: 'button',
        tabIndex: 0,
        title: '打开自选',
        onClick: openWatchlistTab,
        onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') openWatchlistTab() },
      },
        h('span', { className: 'ftw-bar-label', title: '打开自选', 'aria-label': '打开自选' }, '★'),
        items.length === 0
          ? h('button', { type: 'button', className: 'ftw-btn', onClick: event => { event.stopPropagation(); openWatchlistTab() } }, '去添加')
          : h('span', { className: 'ftw-bar-items' }, selected.map(item => {
              const quote = quotes[item.symbol]
              return h('span', { key: item.symbol, className: 'ftw-bar-item' },
                h(Sparkle, { item }),
                h('span', null, item.name),
                h('span', { className: `ftw-change ${changeTone(quote?.changePct)}`, title: quote?.asOf ? `行情时间 ${formatQuoteTime(quote.asOf)}` : '' }, formatChange(quote?.changePct)))
            })),
        h('span', {
          className: `ftw-bar-time${quotesError === '' ? '' : ' ftw-error'}`,
          title: quotesErrorDetail || quotesError || `刷新：${currentPrefs.bottomBar.refreshSec === 0 ? '手动' : `${currentPrefs.bottomBar.refreshSec} 秒`}`,
        }, `${formatQuoteTime(quotesFetchedAt)}${quotesError === '' ? '' : ' !'}`))
    }

    function WatchlistTab() {
      const { watchlist: state, loadError: error, quotes, quotesError } = useStore()
      const [symbol, setSymbol] = useState('')
      const [name, setName] = useState('')
      const [groupInput, setGroupInput] = useState('')
      const [busy, setBusy] = useState(false)
      useEffect(() => {
        quoteTabMounts += 1
        syncQuotes()
        return () => {
          quoteTabMounts -= 1
          syncQuotes()
        }
      }, [])
      if (state === null) {
        return h('div', { className: 'ftw-tab' },
          h('div', { className: 'ftw-title' }, '自选'),
          h('div', { className: error === '' ? 'ftw-empty' : 'ftw-error' }, error === '' ? '正在读取…' : error))
      }
      const groupId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
      const items = groupItems(state, groupId)
      const add = async () => {
        const cleanSymbol = symbol.trim()
        if (cleanSymbol === '' || busy) return
        if (items.some(item => item.symbol.toUpperCase() === cleanSymbol.toUpperCase())) return
        const next = cloneState()
        if (next.items.length >= 200) { setBusy(false); return }
        next.items.push({
          symbol: cleanSymbol.toUpperCase(),
          name: name.trim() || cleanSymbol.toUpperCase(),
          groupId,
        })
        setBusy(true)
        await saveState(next)
        setSymbol(''); setName(''); setBusy(false)
      }
      const remove = async item => {
        const next = cloneState()
        next.items = next.items.filter(other => !(other.symbol === item.symbol && other.groupId === item.groupId))
        await saveState(next)
      }
      const addGroup = async () => {
        const clean = groupInput.trim()
        if (clean === '' || state.groups.length >= 12) return
        if (state.groups.some(group => group.name === clean)) return
        const next = cloneState()
        const id = `g-${Date.now().toString(36)}`
        next.groups.push({ id, name: clean })
        next.activeGroupId = id
        await saveState(next)
        setGroupInput('')
      }
      const selectGroup = async id => {
        if (id === groupId) return
        const next = cloneState()
        next.activeGroupId = id
        await saveState(next)
      }
      return h('div', { className: 'ftw-tab' },
        h('div', { className: 'ftw-toolbar' },
          h('span', { className: 'ftw-title' }, '自选'),
          h('button', { type: 'button', className: 'ftw-btn', onClick: () => { void loadState(); void refreshQuotes(true) } }, '刷新')),
        h('div', { className: 'ftw-groups' },
          state.groups.map(group => h('button', {
            key: group.id,
            type: 'button',
            className: `ftw-chip${group.id === groupId ? ' is-active' : ''}`,
            onClick: () => { void selectGroup(group.id) },
          }, group.name))),
        quotesError === '' ? null : h('div', { className: 'ftw-settings-note', title: quotesErrorDetail }, quotesError),
        h('div', { className: 'ftw-addrow' },
          h('input', { className: 'ftw-input', placeholder: '代码，如 600519.XSHG', value: symbol, onChange: event => setSymbol(event.target.value), onKeyDown: event => { if (event.key === 'Enter') void add() } }),
          h('input', { className: 'ftw-input', placeholder: '名称（可选）', value: name, onChange: event => setName(event.target.value), onKeyDown: event => { if (event.key === 'Enter') void add() } }),
          h('button', { type: 'button', className: 'ftw-btn', disabled: busy || symbol.trim() === '', onClick: () => { void add() } }, '添加')),
        h('div', { className: 'ftw-addrow' },
          h('input', { className: 'ftw-input', placeholder: '新分组', value: groupInput, onChange: event => setGroupInput(event.target.value), onKeyDown: event => { if (event.key === 'Enter') void addGroup() } }),
          h('button', { type: 'button', className: 'ftw-btn', onClick: () => { void addGroup() } }, '新建分组')),
        error === '' ? null : h('div', { className: 'ftw-error' }, error),
        h('div', { className: 'ftw-list' },
          items.length === 0
            ? h('div', { className: 'ftw-empty' }, '该分组还没有标的')
            : items.map(item => {
                const selected = barSelection(groupId, items).includes(item.symbol)
                return h('div', { key: `${item.groupId}:${item.symbol}`, className: 'ftw-row' },
                  h('div', { className: 'ftw-row-main' },
                    h('div', { className: 'ftw-name' }, item.name,
                      h('span', { className: `ftw-change ${changeTone(quotes[item.symbol]?.changePct)}` }, formatChange(quotes[item.symbol]?.changePct))),
                    h('div', { className: 'ftw-code' }, item.symbol)),
                  h('div', { className: 'ftw-row-actions' },
                    h('button', {
                      type: 'button',
                      className: `ftw-mini${selected ? ' is-on' : ''}`,
                      title: selected ? '从底栏隐藏' : '在底栏显示',
                      'aria-label': selected ? '从底栏隐藏' : '在底栏显示',
                      'aria-pressed': selected,
                      onClick: () => toggleBarSymbol(groupId, item.symbol),
                    }, h(BarIcon, { active: selected })),
                    h(Sparkle, { item }),
                    h('button', { type: 'button', className: 'ftw-mini', title: '移除', onClick: () => { void remove(item) } }, '×')))
              })))
    }

    function SettingsSection() {
      const { prefs: currentPrefs, prefsError: error } = useStore()
      const save = next => { void savePrefs(next) }
      const enabled = currentPrefs.bottomBar.enabled
      const refreshSec = currentPrefs.bottomBar.refreshSec
      return h('div', { className: 'ftw-settings' },
        h('div', { className: 'ftw-settings-row' },
          h('label', null, '在窗口底部显示自选条'),
          h('input', {
            type: 'checkbox',
            checked: enabled,
            onChange: event => save({ ...currentPrefs, bottomBar: { ...currentPrefs.bottomBar, enabled: event.target.checked } }),
          })),
        h('div', { className: 'ftw-settings-row' },
          h('label', null, '底栏行情刷新频率'),
          h('select', {
            className: 'ftw-select',
            value: String(refreshSec),
            onChange: event => save({ ...currentPrefs, bottomBar: { ...currentPrefs.bottomBar, refreshSec: Number(event.target.value) } }),
          }, REFRESH_OPTIONS.map(([value, label]) => h('option', { key: value, value: String(value) }, label)))),
        h('div', { className: 'ftw-settings-note' }, '每个标的的「在底栏显示」开关在右侧栏自选列表里。'),
        error === '' ? null : h('div', { className: 'ftw-error' }, error))
    }

    function StarGlyph({ size }) {
      const edge = Number(size) > 0 ? Number(size) : 16
      return h('svg', { width: edge, height: edge, viewBox: '0 0 16 16', 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2 },
        h('path', { d: 'M8 1.5 9.7 6.3 14.5 8 9.7 9.7 8 14.5 6.3 9.7 1.5 8 6.3 6.3Z' }))
    }

    function apply(ctx) {
      ensureStyle()
      ctx.inject(['sidebarRightTabs', 'sidebarRight'], scope => {
        const tabs = scope.get('sidebarRightTabs')
        const right = scope.get('sidebarRight')
        rightService = right
        if (tabs === undefined || typeof tabs.register !== 'function' || right === undefined) return
        scope.effect(() => tabs.register({
          id: TAB_ID,
          kind: KIND,
          keepMounted: true,
          title: () => '自选',
          guide: [{ id: 'watchlist', order: 100, title: () => '自选', description: () => '自选分组与行情' }],
        }), 'dsh-fft-watchlist: tab type')
        scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
          { name: 'sidebar.right.pane.tab', key: TAB_ID },
          WatchlistTab,
        )), 'dsh-fft-watchlist: tab body')
      })
      ctx.inject(['uiWorkspace'], scope => {
        workspaceService = scope.get('uiWorkspace')
      })
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'ft-watchlist',
        order: 140,
        label: SETTINGS_LABEL,
      }, SettingsSection))
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'ft-watchlist',
      }, StarGlyph))

      // Register the bar only while enabled; disabling releases shell.bottom so
      // the shipped inspector (if active) can render again.
      const slotCtx = ctx
      syncBottomBar = () => {
        if (!prefs.bottomBar.enabled) {
          if (slotCtx.__ftwDisposeBottom) {
            slotCtx.__ftwDisposeBottom()
            slotCtx.__ftwDisposeBottom = undefined
          }
          return
        }
        if (slotCtx.__ftwDisposeBottom) return
        slotCtx.__ftwDisposeBottom = slotCtx.slots.inject('shell.bottom', () => slotCtx.slots.register({
          name: 'shell.bottom',
          priority: -1,
        }, BottomBar))
      }
      ctx.effect(() => () => {
        slotCtx.__ftwDisposeBottom?.()
        slotCtx.__ftwDisposeBottom = undefined
      }, 'dsh-fft-watchlist: bottom bar')
      const onVisibility = () => { syncQuotes() }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      ctx.effect(() => () => {
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
        if (quoteTimer !== null) {
          clearInterval(quoteTimer)
          quoteTimer = null
        }
      }, 'dsh-fft-watchlist: quotes')
      void loadState()
      void loadPrefs()
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
