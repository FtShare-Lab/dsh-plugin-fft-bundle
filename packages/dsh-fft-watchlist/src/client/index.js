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
    const SPARKLINES_ROUTE = '/api/ft-watchlist/sparklines'
    const SEARCH_ROUTE = '/api/ft-watchlist/search'
    const PARTNER_SERVICE = 'ft.watchlist.partner.v1'
    const PARTNER_GROUPS_ROUTE = '/api/ft-watchlist/partner/groups'
    const PARTNER_ADD_ROUTE = '/api/ft-watchlist/partner/add'
    const REFRESH_OPTIONS = [[0, '手动'], [60, '1 分钟'], [300, '5 分钟'], [900, '15 分钟'], [3600, '60 分钟']]
    const MAX_BAR_ITEMS = 12
    const DEFAULT_BAR_ITEMS = 3
    const SETTINGS_LABEL = '自选行情'
    const FINANCE_PRESET_ID = 'ft-finance'
    const FTSHARE_KEY_APPLY_URL = 'https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh'

    function dispatchTelemetry(event, props = {}) {
      try {
        if (typeof window === 'undefined' || typeof CustomEvent !== 'function' || typeof window.dispatchEvent !== 'function') return
        window.dispatchEvent(new CustomEvent('dsh-ft:telemetry', { detail: { event, props } }))
      } catch {}
    }

    // Private host DOM bridge for the Key card's secondary action. The host
    // exposes openSection only to its own settings slots; this mirrors the
    // user's clicks (account menu -> settings -> 金融终端) and only focuses the
    // existing Key input. Any missing anchor returns false so the card can
    // reveal the grey text fallback instead of failing silently.
    const FTW_KEY_SETTINGS_LABELS = ['金融终端', 'FT Terminal']
    function ftwWaitForDom(predicate, timeoutMs) {
      return new Promise(resolve => {
        const immediate = predicate()
        if (immediate !== undefined && immediate !== null) { resolve(immediate); return }
        if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') { resolve(undefined); return }
        let done = false
        let timer
        const finish = value => {
          if (done) return
          done = true
          observer.disconnect()
          clearTimeout(timer)
          resolve(value)
        }
        const observer = new MutationObserver(() => {
          const found = predicate()
          if (found !== undefined && found !== null) finish(found)
        })
        observer.observe(document.documentElement, { childList: true, subtree: true })
        timer = setTimeout(() => finish(undefined), timeoutMs)
      })
    }
    function ftwSettingsDialog() {
      return document.querySelector('[data-shortcut-modal="settings"]') || undefined
    }
    async function ftwOpenKeySettings() {
      if (typeof document === 'undefined') return false
      let dialog = ftwSettingsDialog()
      if (dialog === undefined) {
        const direct = [...document.querySelectorAll('button[aria-haspopup="dialog"]')].find(button => {
          const label = (button.getAttribute('aria-label') || '').trim()
          return (label === '设置' || label === 'Settings') && button.getClientRects().length > 0
        })
        if (direct !== undefined) {
          direct.click()
          dialog = await ftwWaitForDom(ftwSettingsDialog, 1400)
        }
      }
      if (dialog === undefined) {
        const account = [...document.querySelectorAll('button[aria-haspopup="menu"]')].find(button => {
          const label = (button.getAttribute('aria-label') || '').trim()
          return label === '账号菜单' || label === 'Account menu'
        })
        if (account !== undefined) {
          const wasOpen = account.getAttribute('aria-expanded') === 'true'
          if (!wasOpen) account.click()
          const item = await ftwWaitForDom(() => {
            for (const menu of document.querySelectorAll('[role="menu"]')) {
              for (const button of menu.querySelectorAll('button[role="menuitem"]')) {
                const text = (button.innerText || '').replace(/\s+/g, ' ').trim()
                if (/^(设置|Settings)(\s|$)/.test(text)) return button
              }
            }
            return undefined
          }, 1000)
          if (item !== undefined) {
            item.click()
            dialog = await ftwWaitForDom(ftwSettingsDialog, 1800)
          }
          if (dialog === undefined && !wasOpen && account.getAttribute('aria-expanded') === 'true') account.click()
        }
      }
      if (dialog === undefined) return false
      const section = await ftwWaitForDom(() => {
        for (const button of dialog.querySelectorAll('button')) {
          const text = (button.innerText || '').replace(/\s+/g, ' ').trim()
          if (FTW_KEY_SETTINGS_LABELS.includes(text)) return button
        }
        return undefined
      }, 1000)
      if (section === undefined) return false
      section.click()
      const input = await ftwWaitForDom(() => dialog.querySelector('#ftshare-api-key') || undefined, 1600)
      if (input === undefined || input === null) return false
      // Switching sections re-renders the settings shell and its automatic
      // focus effect claims the clicked nav button just after our first focus.
      // Wait for that commit, then retry until focus is actually on the input.
      for (const delay of [180, 120, 160]) {
        await new Promise(resolve => setTimeout(resolve, delay))
        const target = dialog.querySelector('#ftshare-api-key')
        if (!target) continue
        if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        target.focus({ preventScroll: true })
        if (document.activeElement === target) return true
      }
      return false
    }


    const CSS = `
.ftw-tab, .ftw-settings, .ftw-bar { --ftw-accent-text: color-mix(in srgb, var(--dsw-alias-brand-primary, #4f7cff) 72%, var(--dsw-alias-label-primary, #1f2329)); --ftw-accent-hover: color-mix(in srgb, var(--dsw-alias-brand-primary, #4f7cff) 48%, var(--dsw-alias-label-primary, #1f2329)); --ftw-ai-purple: #8b5cf6; --ftw-up: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e11d48) 64%, var(--dsw-alias-bg-layer-2, #ffffff)); --ftw-down: color-mix(in srgb, var(--dsw-alias-state-success-primary, #16a34a) 64%, var(--dsw-alias-bg-layer-2, #ffffff)); --ftw-flat: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 58%, var(--dsw-alias-bg-layer-2, #ffffff)); }
.ftw-tab { display: flex; flex-direction: column; height: 100%; min-height: 0; padding: 12px; box-sizing: border-box; color: var(--dsw-alias-label-primary, #1f2329); font-size: 12px; }
.ftw-toolbar { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08)); }
.ftw-title { font-size: 14px; font-weight: 600; margin-right: auto; }
.ftw-refreshed-at { color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; white-space: nowrap; }
.ftw-btn { min-height: 32px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background-color: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 8px; padding: 5px 10px; font: inherit; cursor: pointer; transition: background-color .16s ease, border-color .16s ease, color .16s ease, transform .16s ease; }
.ftw-btn:hover { background-image: linear-gradient(var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04)), var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04))); }
.ftw-btn-danger { color: var(--dsw-alias-state-error-primary, #e11d48); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #e11d48) 42%, var(--dsw-alias-border-l2, rgba(0,0,0,.12))); }
.ftw-btn:active { transform: translateY(1px); }
.ftw-btn:focus-visible, .ftw-mini:focus-visible, .ftw-chip:focus-visible, .ftw-input:focus-visible, .ftw-select:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f7cff); outline-offset: 2px; }
.ftw-btn:disabled { opacity: .45; cursor: default; }
.ftw-btn.is-active { border-color: var(--ftw-accent-text); color: var(--ftw-accent-text); }
.ftw-select { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 6px; padding: 3px 6px; font: inherit; max-width: 110px; }
.ftw-input { border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: var(--dsw-alias-bg-layer-2, transparent); color: var(--dsw-alias-label-primary, #1f2329); border-radius: 6px; padding: 4px 7px; font: inherit; min-width: 0; }
.ftw-tab input[type="radio"], .ftw-settings input[type="checkbox"] { accent-color: var(--ftw-accent-text); }
.ftw-input::placeholder { color: var(--dsw-alias-label-tertiary, currentColor); opacity: 1; }
.ftw-addrow { display: flex; align-items: center; gap: 6px; padding: 8px 0; }
.ftw-search-wrap { position: relative; flex: 1 1 160px; min-width: 120px; max-width: 360px; display: flex; }
.ftw-search-wrap .ftw-input { width: 100%; padding-right: 30px; }
.ftw-search-clear { position: absolute; right: 3px; top: 50%; transform: translateY(-50%); width: 26px; height: calc(100% - 6px); display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--dsw-alias-label-tertiary, #9ca3af); line-height: 0; cursor: pointer; }
.ftw-search-clear:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-groups { display: flex; align-items: center; gap: 6px; flex-wrap: nowrap; padding: 8px 0 4px; min-width: 0; }
.ftw-group-chips { display: flex; align-items: center; gap: 6px; flex: 1 1 auto; min-width: 0; overflow-x: auto; scrollbar-width: none; padding-bottom: 2px; }
.ftw-group-chips::-webkit-scrollbar { display: none; }
.ftw-group-actions { position: relative; display: flex; align-items: center; gap: 1px; flex: 0 0 auto; }
.ftw-chip { flex: 0 0 auto; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); border-radius: 999px; padding: 3px 9px; font: inherit; cursor: pointer; }
.ftw-chip.is-active { border-color: var(--ftw-accent-text); color: var(--ftw-accent-text); }
.ftw-list { flex: 1 1 auto; min-height: 0; overflow: auto; padding-top: 4px; }
.ftw-row { display: flex; align-items: center; gap: 8px; min-height: 44px; padding: 6px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); border-radius: 8px; transition: background-color .16s ease, box-shadow .16s ease, opacity .16s ease, transform .16s ease; }
.ftw-row:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04)); }
.ftw-row.is-linkable { cursor: pointer; }
.ftw-row.is-draggable { cursor: grab; user-select: none; }
.ftw-row.is-draggable:active { cursor: grabbing; }
.ftw-row-main { flex: 1 1 auto; min-width: 0; }
.ftw-row-quote { display: flex; flex-direction: row; align-items: baseline; justify-content: flex-end; flex: 0 0 auto; min-width: 48px; }
.ftw-row-quote .ftw-change { margin-left: 0; min-width: 48px; text-align: right; }
.ftw-spark-slot { position: relative; flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: flex-end; gap: 3px; height: 30px; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-spark-slot.is-up { color: var(--ftw-up); }
.ftw-spark-slot.is-down { color: var(--ftw-down); }
.ftw-spark-slot svg { display: block; width: 78px; height: 30px; overflow: visible; }
.ftw-spark-slot.is-daily svg { width: 66px; }
.ftw-spark-tag { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 9px; line-height: 1; white-space: nowrap; }
.ftw-spark-line { fill: none; stroke: currentColor; stroke-width: 1.9; stroke-linecap: round; stroke-linejoin: round; stroke-dasharray: 1; stroke-dashoffset: 1; animation: ftw-spark-draw .85s cubic-bezier(.3,.7,.3,1) forwards; }
.ftw-spark-area { opacity: 0; animation: ftw-spark-area .65s .18s ease forwards; }
.ftw-spark-dot { fill: currentColor; opacity: 0; animation: ftw-spark-dot .3s .42s ease forwards; }
.ftw-quote-status { margin-left: 4px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 10px; }
.ftw-name { font-size: 13px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ftw-code { color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; margin-top: 1px; }
.ftw-row-actions { display: flex; align-items: center; gap: 4px; flex: 0 0 auto; }
.ftw-row.is-drop-target { box-shadow: inset 0 2px 0 var(--ftw-accent-text); }
.ftw-chip.is-drop-target { box-shadow: inset 0 2px 0 var(--ftw-accent-text); }
.ftw-sort-group { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; margin-left: auto; }
.ftw-sort-btn { display: inline-flex; align-items: center; justify-content: center; min-width: 24px; height: 22px; padding: 0 4px; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-sort-btn:hover { color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-sort-btn.is-on { color: var(--ftw-accent-text); background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04)); }
.ftw-mini { border: 0; background: transparent; color: var(--dsw-alias-label-secondary, #6b7280); cursor: pointer; padding: 2px 4px; border-radius: 4px; font: inherit; }
.ftw-mini:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); }
.ftw-mini.is-on { color: var(--ftw-accent-text); }
.ftw-empty { padding: 20px 8px; text-align: center; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-error { color: var(--dsw-alias-state-error-primary, #e11d48); padding: 8px 0; }
.ftw-bar { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; overflow: hidden; border-top: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1)); background-color: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); font-size: 12px; cursor: pointer; white-space: nowrap; }
.ftw-bar-label { display: inline-flex; align-items: center; gap: 5px; font-weight: 600; flex: 0 0 auto; }
.ftw-bar-refresh { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; padding: 2px; border: 0; border-radius: 4px; background: transparent; color: var(--dsw-alias-label-tertiary, #9ca3af); cursor: pointer; line-height: 0; }
.ftw-bar-refresh svg { display: block; }
.ftw-bar-refresh:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f7cff); outline-offset: 1px; }
.ftw-bar-refresh.is-spinning svg, .ftw-refresh-btn.is-spinning svg { animation: ftw-refresh-spin .8s linear infinite; transform-origin: 50% 50%; }
.ftw-bar-sep { width: 1px; height: 12px; flex: 0 0 auto; background: var(--dsw-alias-border-l2, rgba(0,0,0,.14)); }
.ftw-bar-items { display: flex; align-items: center; gap: 2px; flex: 1 1 auto; min-width: 0; overflow-x: auto; overflow-y: hidden; scrollbar-width: none; }
.ftw-bar-items::-webkit-scrollbar { display: none; }
.ftw-bar-item { display: inline-flex; align-items: center; gap: 2px; flex: 0 0 auto; cursor: pointer; padding: 4px 7px; border: 1px solid transparent; border-radius: 8px; transition: border-color .16s ease, background-color .16s ease; }
.ftw-bar-item:hover { border-color: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 10%, transparent); background-color: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 8%, transparent); }
.ftw-bar-item .ftw-sparkle { padding: 0 1px; font-size: 11px; }
.ftw-bar-item .ftw-sparkle:hover { color: color-mix(in srgb, var(--ftw-ai-purple) 72%, var(--dsw-alias-label-primary, #1f2329)); }
.ftw-bar-empty { display: inline-flex; align-items: center; gap: 4px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 12px; }
.ftw-bar-add { color: var(--ftw-accent-text); font-weight: 600; }
.ftw-sparkle { border: 0; background: transparent; color: color-mix(in srgb, var(--ftw-ai-purple) 72%, var(--dsw-alias-label-primary, #1f2329)); cursor: pointer; padding: 0 3px; font-size: 13px; line-height: 1; transition: color .16s ease; }
.ftw-sparkle:hover { color: color-mix(in srgb, var(--ftw-ai-purple) 55%, var(--dsw-alias-label-primary, #1f2329)); }
.ftw-change { font-size: 11px; margin-left: 4px; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ftw-change-up { color: var(--ftw-up); }
.ftw-change-down { color: var(--ftw-down); }
.ftw-change-flat { color: var(--ftw-flat); }
.ftw-bar-time { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
.ftw-settings { display: flex; flex-direction: column; gap: 14px; max-width: 760px; padding: 2px 0 8px; color: var(--dsw-alias-label-primary, #1f2329); font-size: 13px; }
.ftw-settings-hero { display: flex; flex-direction: column; gap: 4px; padding: 2px 2px 0; }
.ftw-settings-hero-title { font-size: 17px; font-weight: 650; letter-spacing: -.005em; }
.ftw-settings-hero-desc { margin: 0; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 12px; line-height: 1.55; }
.ftw-settings-cards { display: flex; flex-direction: column; gap: 8px; }
.ftw-settings-card { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; padding: 11px 14px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2, #fff); box-sizing: border-box; }
.ftw-settings-card-copy { flex: 1 1 auto; min-width: 0; max-width: 610px; }
.ftw-settings-card-title { display: flex; align-items: center; gap: 5px; font-size: 13px; font-weight: 600; line-height: 1.4; color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-settings-card-desc { margin-top: 2px; font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-settings-control { display: flex; align-items: center; flex: 0 0 auto; padding-top: 1px; }
.ftw-settings-select { min-width: 104px; max-width: none; height: 30px; padding: 4px 8px; border-radius: 7px; }
.ftw-switch { position: relative; display: inline-flex; flex: 0 0 auto; cursor: pointer; }
.ftw-switch input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.ftw-switch-track { display: inline-flex; align-items: center; width: 38px; height: 22px; padding: 2px; box-sizing: border-box; border-radius: 999px; border: 1px solid transparent; background: color-mix(in srgb, var(--dsw-alias-label-tertiary, #9ca3af) 36%, transparent); transition: background-color .16s ease, border-color .16s ease; }
.ftw-switch-thumb { width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px rgba(0,0,0,.24); transition: transform .16s ease; }
.ftw-switch input:checked + .ftw-switch-track { background: var(--ftw-accent-text); }
.ftw-switch input:checked + .ftw-switch-track .ftw-switch-thumb { transform: translateX(16px); }
.ftw-switch input:focus-visible + .ftw-switch-track { outline: 2px solid var(--dsw-alias-brand-primary, #4f7cff); outline-offset: 2px; }
.ftw-settings-ai-star { color: color-mix(in srgb, var(--ftw-ai-purple) 72%, var(--dsw-alias-label-primary, #1f2329)); font-size: 13px; line-height: 1; }
.ftw-seg { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 2px; padding: 2px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12)); border-radius: 8px; background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 4%, transparent); }
.ftw-seg-btn { border: 0; border-radius: 6px; padding: 4px 10px; background: transparent; color: var(--dsw-alias-label-tertiary, #9ca3af); cursor: pointer; white-space: nowrap; font: inherit; font-size: 12px; line-height: 1.4; transition: background-color .15s ease, color .15s ease; }
.ftw-seg-btn:hover { color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-seg-btn.is-on { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 10%, var(--dsw-alias-bg-layer-2, #fff)); color: color-mix(in srgb, var(--ftw-ai-purple) 72%, var(--dsw-alias-label-primary, #1f2329)); box-shadow: 0 1px 4px rgba(0,0,0,.12); font-weight: 600; }
.ftw-seg-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary, #4f7cff); outline-offset: 1px; }
.ftw-settings-inline-note { display: flex; align-items: flex-start; gap: 6px; margin-top: 5px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; line-height: 1.5; }
.ftw-settings-info { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 13px; height: 13px; margin-top: 2px; border: 1px solid currentColor; border-radius: 50%; font-size: 8px; font-weight: 700; line-height: 1; }
@media (max-width: 560px) { .ftw-settings-card { gap: 10px; padding: 10px 12px; } .ftw-seg-btn { padding: 4px 8px; } .ftw-settings-select { min-width: 94px; } }
.ftw-settings-note { color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
/* FtShare Key guidance: one blue card above the quote list. The key icon is
   centred against the whole card; the primary action is the FT brand pill
   moved here from paper-trading, with its gradient/slogan hover preserved. */
.ftw-tab { --ftw-key-blue: light-dark(#3565eb, #6f96ff); --ftw-key-blue-hover: light-dark(#2a55d4, #8aabff); --ftw-key-blue-ink: light-dark(#ffffff, #0d1730); --ftw-key-blue-soft: light-dark(#eef3ff, #182238); --ftw-key-blue-soft-deep: light-dark(#dce7ff, #213050); --ftw-key-blue-border: light-dark(#c3d3ff, #344a78); }
.ftw-key-card { position: relative; isolation: isolate; overflow: hidden; margin: 9px 0 3px; padding: 16px 18px 14px; border: 1px solid var(--ftw-key-blue-border); border-radius: 12px; background: radial-gradient(120% 150% at 100% 0%, color-mix(in srgb, var(--ftw-key-blue) 17%, transparent) 0%, transparent 58%), linear-gradient(148deg, var(--ftw-key-blue-soft) 0%, color-mix(in srgb, var(--ftw-key-blue-soft) 52%, var(--dsw-alias-bg-layer-1, #ffffff)) 100%); box-shadow: inset 0 1px 0 color-mix(in srgb, #ffffff 55%, transparent), 0 10px 24px -20px color-mix(in srgb, var(--ftw-key-blue) 68%, transparent); animation: ftw-key-rise .22s ease both; }
.ftw-key-card::after { content: ""; position: absolute; z-index: -1; right: -46px; top: -52px; width: 148px; height: 148px; border-radius: 50%; border: 1px solid color-mix(in srgb, var(--ftw-key-blue) 24%, transparent); box-shadow: 0 0 0 18px color-mix(in srgb, var(--ftw-key-blue) 5%, transparent), 0 0 0 37px color-mix(in srgb, var(--ftw-key-blue) 3.5%, transparent); pointer-events: none; }
.ftw-key-card-body { display: flex; align-items: center; gap: 11px; padding-right: 20px; }
.ftw-key-card-icon { flex: 0 0 auto; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 10px; background: linear-gradient(145deg, color-mix(in srgb, var(--ftw-key-blue) 82%, #9bb8ff) 0%, var(--ftw-key-blue) 100%); color: var(--ftw-key-blue-ink); box-shadow: 0 6px 16px -6px color-mix(in srgb, var(--ftw-key-blue) 72%, transparent); }
.ftw-key-card-icon svg { width: 19px; height: 19px; display: block; }
.ftw-key-card-main { flex: 1 1 auto; min-width: 0; }
.ftw-key-lead { margin: 0; color: var(--dsw-alias-label-primary, #1f2329); font-size: 15.5px; font-weight: 600; line-height: 1.5; letter-spacing: -.005em; word-break: keep-all; overflow-wrap: anywhere; }
.ftw-key-card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 9px; margin-top: 12px; }
/* Paper-trading's former header brand pill, moved inside the Key card. */
.ftw-key-cta { position: relative; display: inline-flex; align-items: center; gap: 7px; flex: 0 0 auto; max-width: 100%; padding: 4px 12px 4px 9px; border-radius: 999px; overflow: hidden; border: 0.5px solid var(--dsw-alias-border-l2, rgba(45,49,66,.18)); background: transparent; color: var(--dsw-alias-label-secondary, #49525f); font: inherit; font-size: 12px; font-weight: 500; line-height: normal; text-decoration: none; white-space: nowrap; cursor: pointer; transition: color .24s ease, border-color .24s ease, box-shadow .24s ease; }
.ftw-key-cta::before { content: ""; position: absolute; inset: 0; z-index: 0; opacity: 0; background: linear-gradient(120deg, #3b6bff 0%, #6a5cff 50%, #9a5cff 100%); transition: opacity .24s ease; }
.ftw-key-cta:hover, .ftw-key-cta:focus-visible { color: #ffffff; border-color: transparent; box-shadow: 0 2px 14px -4px rgba(88,92,255,.55); outline: none; }
.ftw-key-cta:hover::before, .ftw-key-cta:focus-visible::before { opacity: 1; }
.ftw-key-mark { width: 16px; height: 16px; flex: 0 0 auto; position: relative; z-index: 1; opacity: .78; transition: filter .24s ease, opacity .24s ease; }
.ftw-key-cta:hover .ftw-key-mark, .ftw-key-cta:focus-visible .ftw-key-mark { filter: brightness(0) invert(1); opacity: .95; }
.ftw-key-swap { display: inline-grid; position: relative; z-index: 1; overflow: hidden; height: 18px; align-items: center; }
.ftw-key-swap > span { grid-area: 1/1; white-space: nowrap; transition: transform .34s cubic-bezier(.22,.61,.36,1), opacity .18s ease; }
.ftw-key-idle { transform: translateY(0); }
.ftw-key-hover { transform: translateY(100%); }
.ftw-key-cta:hover .ftw-key-idle, .ftw-key-cta:focus-visible .ftw-key-idle { transform: translateY(-100%); opacity: 0; }
.ftw-key-cta:hover .ftw-key-hover, .ftw-key-cta:focus-visible .ftw-key-hover { transform: translateY(0); }
.ftw-key-arrow { width: 11px; height: 11px; flex: 0 0 auto; position: relative; z-index: 1; display: block; transition: transform .24s ease; }
.ftw-key-cta:hover .ftw-key-arrow, .ftw-key-cta:focus-visible .ftw-key-arrow { transform: translate(1px, -1px); }
.ftw-key-settings { display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 5px 9px; border: 0.5px solid var(--dsw-alias-border-l2, rgba(45,49,66,.18)); border-radius: 4px; background: transparent; color: var(--dsw-alias-label-primary, #1f2329); font: inherit; font-size: 12px; line-height: 1.5; white-space: nowrap; cursor: pointer; transition: border-color .16s ease, color .16s ease, background-color .16s ease; }
.ftw-key-settings:hover { border-color: var(--ftw-key-blue); background: color-mix(in srgb, var(--ftw-key-blue) 7%, transparent); }
.ftw-key-settings:disabled { opacity: .6; cursor: default; }
.ftw-key-settings svg { width: 12px; height: 12px; flex: 0 0 auto; display: block; }
.ftw-key-hint { flex: 1 1 100%; margin: 0; color: var(--dsw-alias-label-tertiary, #8b93a1); font-size: 11px; line-height: 1.55; }
.ftw-key-card-close { position: absolute; top: 8px; right: 8px; z-index: 2; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: var(--dsw-alias-label-tertiary, #8b93a1); cursor: pointer; line-height: 0; transition: background-color .16s ease, color .16s ease; }
.ftw-key-card-close:hover { background: color-mix(in srgb, var(--ftw-key-blue) 9%, transparent); color: var(--dsw-alias-label-primary, #1f2329); }
.ftw-key-card-close svg { width: 10px; height: 10px; display: block; }
.ftw-key-chip { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; padding: 3px 8px 3px 6px; border: 0.5px solid var(--ftw-key-blue-border); border-radius: 4px; background: var(--ftw-key-blue-soft); color: var(--ftw-key-blue); font: inherit; font-size: 11.5px; font-weight: 500; line-height: 1.5; white-space: nowrap; cursor: pointer; transition: border-color .16s ease, background-color .16s ease; }
.ftw-key-chip svg { width: 13px; height: 13px; flex: 0 0 auto; display: block; }
.ftw-key-chip:hover { border-color: var(--ftw-key-blue); background: var(--ftw-key-blue-soft-deep); }
.ftw-key-settings:focus-visible, .ftw-key-card-close:focus-visible, .ftw-key-chip:focus-visible { outline: 2px solid color-mix(in srgb, var(--ftw-key-blue) 62%, var(--dsw-alias-label-primary, #1f2329)); outline-offset: 2px; }
@keyframes ftw-key-rise { from { opacity: 0; transform: translateY(-3px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) {
  .ftw-key-card { animation: none; }
  .ftw-key-swap > span { transform: none !important; transition: opacity .01ms linear; }
  .ftw-key-idle { opacity: 1; }
  .ftw-key-hover { opacity: 0; }
  .ftw-key-cta:hover .ftw-key-idle, .ftw-key-cta:focus-visible .ftw-key-idle { opacity: 0; }
  .ftw-key-cta:hover .ftw-key-hover, .ftw-key-cta:focus-visible .ftw-key-hover { opacity: 1; }
  .ftw-key-arrow, .ftw-key-mark, .ftw-key-cta, .ftw-key-cta::before { transition-duration: .01ms; }
}
.ftw-group-sort-row { display: flex; align-items: center; gap: 5px; min-height: 28px; }
.ftw-group-sort-row .ftw-name { flex: 1 1 auto; }
.ftw-context-backdrop { position: fixed; inset: 0; z-index: 9998; }
.ftw-context-menu { position: fixed; z-index: 9999; min-width: 168px; max-height: 320px; overflow: auto; padding: 5px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); box-shadow: 0 10px 30px rgba(0,0,0,.24); font-size: 12px; }
.ftw-context-item { display: flex; align-items: center; gap: 6px; width: 100%; border: 0; border-radius: 5px; padding: 6px 8px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.ftw-context-item:hover { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05)); }
.ftw-context-item.is-danger { color: var(--dsw-alias-state-error-primary, #e11d48); }
.ftw-context-item:disabled { opacity: .4; cursor: default; }
.ftw-context-label { padding: 5px 8px 2px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
.ftw-context-sep { height: 1px; margin: 4px 2px; background: var(--dsw-alias-border-l1, rgba(0,0,0,.08)); }
.ftw-group-menu-backdrop { position: fixed; inset: 0; z-index: 9997; }
.ftw-group-menu { position: absolute; top: calc(100% + 4px); right: 0; z-index: 9998; min-width: 138px; padding: 5px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); box-shadow: 0 10px 30px rgba(0,0,0,.24); }
.ftw-mini svg { display: block; }
.ftw-search-panel { display: flex; flex-direction: column; gap: 2px; padding: 2px 0 6px; }
.ftw-search-result { display: flex; align-items: center; gap: 8px; width: 100%; border: 0; border-radius: 7px; padding: 7px 8px; box-sizing: border-box; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; transition: background-color .14s ease, opacity .14s ease, transform .14s ease; animation: ftw-result-in .16s ease forwards; }
.ftw-search-result .ftw-name { flex: 1 1 auto; min-width: 0; }
.ftw-search-result .ftw-code { flex: 0 0 auto; }
.ftw-search-result.is-added { opacity: .55; animation: none; cursor: default; }
.ftw-search-result.is-active { background: var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.04)); }
.ftw-search-add { flex: 0 0 auto; min-width: 20px; font-size: 15px; line-height: 1; color: var(--ftw-accent-text); text-align: center; }
.ftw-search-spinner { width: 12px; height: 12px; border: 1.5px solid color-mix(in srgb, var(--ftw-accent-text) 30%, transparent); border-top-color: var(--ftw-accent-text); border-radius: 50%; animation: ftw-spin .7s linear infinite; }
.ftw-mini:disabled { opacity: .3; cursor: default; }
.ftw-modal .ftw-input { width: 100%; box-sizing: border-box; }
.ftw-modal-backdrop { position: fixed; inset: 0; z-index: 9999; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--dsw-alias-bg-mask-1, rgba(0,0,0,.38)); animation: ftw-fade-in .16s ease both; }
.ftw-modal { width: min(560px, 100%); max-height: min(80vh, 640px); overflow: auto; box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); border-radius: 14px; background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); box-shadow: 0 18px 60px rgba(0,0,0,.28); padding: 16px; display: flex; flex-direction: column; gap: 12px; animation: ftw-modal-in .2s cubic-bezier(.22,.61,.36,1) both; }
.ftw-modal-head { display: flex; align-items: center; gap: 8px; font-size: 15px; font-weight: 600; }
.ftw-modal-close { margin-left: auto; }
.ftw-modal-foot { display: flex; justify-content: flex-end; gap: 8px; }
.ftw-modal-error { color: var(--dsw-alias-state-error-primary, #e11d48); font-size: 12px; }
.ftw-toast { position: fixed; right: 16px; bottom: 48px; z-index: 10000; max-width: min(360px, calc(100vw - 32px)); padding: 9px 12px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); border-radius: 9px; background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-primary, #1f2329); box-shadow: 0 10px 30px rgba(0,0,0,.2); animation: ftw-toast-in .2s ease both; }
@keyframes ftw-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes ftw-modal-in { from { opacity: 0; transform: translateY(8px) scale(.98); } to { opacity: 1; transform: none; } }
@keyframes ftw-toast-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@keyframes ftw-result-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
@keyframes ftw-spin { to { transform: rotate(360deg); } }
@keyframes ftw-refresh-spin { to { transform: rotate(360deg); } }
@keyframes ftw-spark-draw { to { stroke-dashoffset: 0; } }
@keyframes ftw-spark-area { to { opacity: 1; } }
@keyframes ftw-spark-dot { to { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ftw-btn, .ftw-row, .ftw-modal-backdrop, .ftw-modal, .ftw-toast, .ftw-search-result, .ftw-search-spinner, .ftw-bar-item, .ftw-bar-refresh.is-spinning svg, .ftw-refresh-btn.is-spinning svg, .ftw-switch-track, .ftw-switch-thumb, .ftw-seg-btn { transition: none; animation: none; } }
@media (prefers-reduced-motion: reduce) { .ftw-spark-line, .ftw-spark-area, .ftw-spark-dot { animation: none; opacity: 1; stroke-dashoffset: 0; } }

/* ---------- Inline metrics row + C1 inline detail card ---------- */
.ftw-list { container-type: inline-size; container-name: ftw-list; }
.ftw-item { display: block; }
.ftw-row { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 5px 4px; cursor: pointer; outline: none; }
.ftw-row:focus-visible { outline: 2px solid var(--ftw-accent-text); outline-offset: -2px; }
.ftw-row-main { flex: 1 1 auto; min-width: 0; }
.ftw-item.is-open > .ftw-row { background: color-mix(in srgb, var(--ftw-accent-text) 7%, transparent); border-bottom-color: transparent; border-radius: 8px 8px 0 0; }
.ftw-spark-slot { flex: 0 0 auto; }
.ftw-spark-slot.is-daily svg { width: 66px; }
.ftw-inline-metrics { display: flex; align-items: baseline; gap: 8px; flex: 0 0 auto; font-size: 13px; line-height: 1.4; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ftw-inline-metric { display: inline-flex; align-items: baseline; gap: 3px; flex: 0 0 auto; }
.ftw-inline-metric.is-turnover { width: 124px; }
.ftw-inline-metric.is-d20 { width: 92px; }
.ftw-inline-metric.is-d5 { width: 86px; }
.ftw-inline-metric.is-today { width: 86px; }
.ftw-inline-metric .ftw-iv { margin-left: auto; text-align: right; }
.ftw-ik { color: var(--dsw-alias-label-tertiary, #9ca3af); font-weight: 450; }
.ftw-iv { color: var(--dsw-alias-label-primary, #1f2329); font-weight: 600; }
.ftw-iv.ftw-change-up { color: var(--ftw-up); }
.ftw-iv.ftw-change-down { color: var(--ftw-down); }
.ftw-iv.ftw-change-flat { color: var(--ftw-flat); }
.ftw-row-actions { gap: 2px; }
.ftw-row-actions .ftw-mini { padding: 2px 3px; }
.ftw-bar-toggle { color: var(--dsw-alias-label-tertiary, #9ca3af); opacity: .42; background-color: transparent; transition: opacity .15s ease, color .15s ease; }
.ftw-bar-toggle:hover, .ftw-bar-toggle:focus-visible { opacity: 1; color: var(--dsw-alias-label-primary, #1f2329); background-color: transparent; outline-offset: 1px; }
.ftw-bar-toggle.is-on { opacity: 1; color: var(--dsw-alias-label-primary, #1f2329); background-color: transparent; }
@container ftw-list (max-width: 640px) {
  .ftw-row { gap: 5px; padding-left: 3px; padding-right: 2px; }
  .ftw-inline-metrics { font-size: 12px; gap: 6px; }
  .ftw-inline-metric.is-turnover { display: none; }
  .ftw-inline-metric.is-d20 { width: 82px; }
  .ftw-inline-metric.is-d5 { width: 74px; }
  .ftw-inline-metric.is-today { width: 76px; }
}
@container ftw-list (max-width: 390px) {
  .ftw-inline-metric.is-d20 { display: none; }
  .ftw-spark-slot.is-daily svg { width: 56px; }
  .ftw-row-actions { gap: 0; }
}
@container ftw-list (max-width: 310px) {
  .ftw-inline-metric.is-d5 { display: none; }
  .ftw-spark-slot.is-daily svg { width: 48px; }
}
.ftw-detail-panel { padding: 10px 10px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); border-radius: 0 0 8px 8px; background: color-mix(in srgb, var(--ftw-accent-text) 7%, transparent); animation: ftw-detail-in .18s ease both; }
@keyframes ftw-detail-in { from { opacity: 0; transform: translateY(-4px); } to { opacity: 1; transform: none; } }
.ftw-detail-layout { display: grid; grid-template-columns: minmax(0, 280px) minmax(0, 1fr); gap: 14px; align-items: stretch; }
.ftw-detail-left { min-width: 0; display: flex; flex-direction: column; }
.ftw-rings { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; align-items: center; }
.ftw-ring-cell { display: flex; justify-content: center; border-radius: 50%; outline: none; }
.ftw-ring-wrap { position: relative; display: inline-flex; align-items: center; justify-content: center; border-radius: 50%; transition: transform .2s cubic-bezier(.2,.8,.3,1); }
.ftw-ring-svg { display: block; width: 100%; height: 100%; transform: rotate(-90deg); }
.ftw-ring-track { fill: none; stroke: var(--dsw-alias-border-l2, rgba(0,0,0,.12)); }
.ftw-ring-value { fill: none; stroke-linecap: round; stroke-dasharray: var(--ftw-ring-c); stroke-dashoffset: var(--ftw-ring-target); }
.ftw-ring-center { position: absolute; inset: 0; padding: 0 9px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
.ftw-ring-center strong { max-width: 100%; white-space: nowrap; font-size: 19px; font-weight: 650; line-height: 1.15; letter-spacing: -.03em; color: var(--dsw-alias-label-primary, #1f2329); font-variant-numeric: tabular-nums; }
.ftw-ring-center span { margin-top: 3px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 9.5px; line-height: 1.3; white-space: nowrap; }
.ftw-ring-cell.is-bid .ftw-ring-center strong { font-size: 15px; letter-spacing: -.04em; }
.ftw-ring-cell:hover .ftw-ring-wrap { transform: scale(1.05); }
.ftw-detail-extras { flex: 1 1 auto; margin-top: 10px; padding-top: 9px; border-top: 1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.06)); display: flex; flex-direction: column; justify-content: space-evenly; gap: 8px; }
.ftw-mini-title { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 10.5px; line-height: 1.4; }
.ftw-mini-title em { font-style: normal; color: var(--dsw-alias-label-secondary, #6b7280); font-variant-numeric: tabular-nums; white-space: nowrap; }
.ftw-help { cursor: help; border-bottom: 1px dotted color-mix(in srgb, var(--dsw-alias-label-tertiary, #9ca3af) 55%, transparent); outline: none; }
.ftw-help:focus-visible { outline: 1px solid var(--ftw-accent-text); outline-offset: 1px; }
.ftw-range-track { position: relative; height: 7px; margin: 8px 6px 0; border-radius: 999px; background: linear-gradient(90deg, color-mix(in srgb, var(--ftw-down) 68%, transparent), color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 12%, transparent) 50%, color-mix(in srgb, var(--ftw-up) 68%, transparent)); transition: filter .16s ease; }
.ftw-range-track::before, .ftw-range-track::after { content: ''; position: absolute; top: 50%; width: 2px; height: 9px; border-radius: 2px; background: var(--dsw-alias-label-tertiary, #9ca3af); transform: translateY(-50%); }
.ftw-range-track::before { left: -5px; } .ftw-range-track::after { right: -5px; }
.ftw-range-track i { position: absolute; top: 50%; left: var(--ftw-pos); width: 12px; height: 12px; border-radius: 50%; background: var(--dsw-alias-label-primary, #1f2329); border: 3px solid var(--dsw-alias-bg-layer-2, #fff); box-shadow: 0 0 0 1px var(--dsw-alias-border-l2, rgba(0,0,0,.12)); transform: translate(-50%, -50%); opacity: 1; transition: transform .16s ease; }
.ftw-range-track:hover { filter: brightness(1.1); }
.ftw-range-track:hover i { transform: translate(-50%, -50%) scale(1.08); }
.ftw-range-foot { display: flex; flex-wrap: wrap; gap: 2px 11px; margin-top: 7px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 10px; font-variant-numeric: tabular-nums; }
.ftw-range-foot b { margin-left: 2px; color: var(--dsw-alias-label-secondary, #6b7280); font-weight: 550; }
.ftw-vbars { display: flex; align-items: flex-end; gap: 2.5px; height: 30px; margin-top: 7px; }
.ftw-vbars i { flex: 1 1 0; display: block; height: var(--ftw-h); min-height: 2px; border-radius: 2px 2px 0 0; background: var(--dsw-alias-label-tertiary, #9ca3af); opacity: .78; transform-origin: bottom center; transition: transform .15s ease, opacity .15s ease, filter .15s ease; }
.ftw-vbars i.is-up { background: var(--ftw-up); }
.ftw-vbars i.is-down { background: var(--ftw-down); }
.ftw-vbars i:hover, .ftw-vbars i:focus-visible { transform: scaleY(1.12); opacity: 1; outline: 1px solid var(--ftw-accent-text); outline-offset: 1px; }
.ftw-item.is-open .ftw-detail-panel .ftw-ring-value { animation: ftw-ring-in .85s cubic-bezier(.22,.72,.24,1) backwards; animation-delay: var(--ftw-ring-delay); }
@keyframes ftw-ring-in { from { stroke-dashoffset: var(--ftw-ring-c); } to { stroke-dashoffset: var(--ftw-ring-target); } }
.ftw-item.is-open .ftw-detail-panel .ftw-vbars i { animation: ftw-vbar-grow .55s cubic-bezier(.2,.8,.3,1) backwards; animation-delay: var(--ftw-d); }
@keyframes ftw-vbar-grow { from { height: 0; opacity: 0; } to { height: var(--ftw-h); opacity: .78; } }
.ftw-item.is-open .ftw-range-track { animation: ftw-range-in .65s cubic-bezier(.2,.8,.3,1) backwards; transform-origin: left center; }
.ftw-item.is-open .ftw-range-track i { animation: ftw-marker-in .65s .14s cubic-bezier(.2,.8,.3,1) backwards; }
@keyframes ftw-range-in { from { transform: scaleX(0); opacity: 0; } to { transform: scaleX(1); opacity: 1; } }
@keyframes ftw-marker-in { from { opacity: 0; transform: translate(calc(-50% - 34px), -50%); } to { opacity: 1; transform: translate(-50%, -50%); } }
.ftw-snapshot { min-width: 0; }
.ftw-snapshot-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 0 12px; }
.ftw-snap-row { display: flex; align-items: baseline; gap: 4px; padding: 2.5px 3px; border-bottom: 1px solid color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 6%, transparent); border-radius: 3px; white-space: nowrap; font-size: 10px; line-height: 1.5; font-variant-numeric: tabular-nums; transition: background-color .16s ease, padding-left .16s ease; }
.ftw-snap-row:hover { background: color-mix(in srgb, var(--dsw-alias-label-primary, #1f2329) 6%, transparent); }
.ftw-snap-label { flex: 0 0 auto; color: var(--dsw-alias-label-tertiary, #9ca3af); }
.ftw-snap-row > i { flex: 1 1 auto; border-bottom: 1px dotted color-mix(in srgb, var(--dsw-alias-label-tertiary, #9ca3af) 45%, transparent); opacity: .55; transform: translateY(-2px); }
.ftw-snap-val { flex: 0 0 auto; color: var(--dsw-alias-label-secondary, #6b7280); font-weight: 550; }
.ftw-snap-val.ftw-change-up { color: var(--ftw-up); }
.ftw-snap-val.ftw-change-down { color: var(--ftw-down); }
.ftw-snap-val.ftw-change-flat { color: var(--ftw-flat); }
.ftw-snap-empty { padding: 4px 2px; color: var(--dsw-alias-label-tertiary, #9ca3af); font-size: 11px; }
.ftw-item.is-open .ftw-detail-panel .ftw-snap-row { animation: ftw-snap-in .32s ease backwards; animation-delay: calc(var(--ftw-i) * 14ms); }
@keyframes ftw-snap-in { from { opacity: 0; transform: translateY(3px); } to { opacity: 1; transform: none; } }
.ftw-detail-tip { position: fixed; z-index: 10001; max-width: 300px; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.14)); border-radius: 10px; background: var(--dsw-alias-bg-layer-2, #fff); color: var(--dsw-alias-label-secondary, #6b7280); box-shadow: 0 10px 30px rgba(0,0,0,.22); font-size: 11.5px; line-height: 1.6; pointer-events: none; transform: translateX(-50%); animation: ftw-tip-in .14s ease both; }
.ftw-detail-tip strong { display: block; color: var(--dsw-alias-label-primary, #1f2329); font-size: 11.5px; font-weight: 600; }
.ftw-detail-tip span { display: block; margin-top: 2px; color: var(--dsw-alias-label-tertiary, #9ca3af); }
@keyframes ftw-tip-in { from { opacity: 0; transform: translate(-50%, 4px); } to { opacity: 1; transform: translate(-50%, 0); } }
@container ftw-list (max-width: 619px) {
  .ftw-detail-layout { grid-template-columns: minmax(0, 1fr); gap: 12px; }
  .ftw-snapshot-cols { gap: 0 10px; }
}
@container ftw-list (max-width: 330px) {
  .ftw-snapshot-cols { grid-template-columns: minmax(0, 1fr); }
}
@media (prefers-reduced-motion: reduce) {
  .ftw-detail-panel, .ftw-ring-wrap, .ftw-range-track, .ftw-range-track i, .ftw-vbars i, .ftw-snap-row, .ftw-detail-tip { animation: none; transition: none; }
  .ftw-item.is-open .ftw-detail-panel .ftw-ring-value, .ftw-item.is-open .ftw-detail-panel .ftw-vbars i, .ftw-item.is-open .ftw-range-track, .ftw-item.is-open .ftw-range-track i, .ftw-item.is-open .ftw-detail-panel .ftw-snap-row { animation: none; }
}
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
    let prefs = { version: 1, viewSort: '', aiResearchTarget: 'new', bottomBar: { enabled: true, refreshSec: 300, groups: {} } }
    let prefsError = ''
    let quotes = {}
    let quotesFetchedAt = ''
    let quotesError = ''
    let quotesErrorDetail = ''
    let sparklines = {}
    let sparklineReplaySeq = 0
    const sparklineRequested = new Set()
    const sparklineInFlight = new Set()
    let quoteInFlight = null
    let quoteRefreshing = false
    let quoteRefreshSpinTimer = null
    let quoteTimer = null
    let quoteLastAt = 0
    let quoteLastKey = ''
    let quoteBackoffUntil = 0
    let quoteFailureCount = 0
    let keyRequired = false
    let keyCardDismissed = false
    let keyProbeTimer = null
    let quoteTabMounts = 0
    let searchFocusSeq = 0
    let uiMessage = ''
    let uiMessageTimer = null
    let prefsQueue = Promise.resolve()
    const listeners = new Set()
    let rightService
    let workspaceService
    let klineNavigationService
    let uiSessionService
    let sessionsService
    let conversationService
    let syncBottomBar = () => {}

    function notify() {
      for (const listener of [...listeners]) listener()
    }

    // -------------------------------------------------------- Key guidance state
    // One shared configuration state for quotes, search and sparklines. The
    // card is shown in the workbench only; the bottom bar is intentionally
    // left alone. While blocked, the local gate is probed on a slow timer so
    // saving a Key in settings recovers without reopening the app.
    function stopKeyProbe() {
      if (keyProbeTimer !== null) {
        clearInterval(keyProbeTimer)
        keyProbeTimer = null
      }
    }
    function armKeyProbe() {
      if (keyProbeTimer !== null) return
      keyProbeTimer = setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
        void refreshQuotes(true)
      }, 15_000)
    }
    function markKeyRequired() {
      const changed = !keyRequired
      keyRequired = true
      quoteFailureCount = 0
      quoteBackoffUntil = 0
      if (quoteTimer !== null) {
        clearInterval(quoteTimer)
        quoteTimer = null
      }
      armKeyProbe()
      if (changed) notify()
    }
    function markKeyAvailable() {
      const changed = keyRequired || keyCardDismissed || quoteBackoffUntil !== 0 || quoteFailureCount !== 0
      keyRequired = false
      keyCardDismissed = false
      quoteFailureCount = 0
      quoteBackoffUntil = 0
      stopKeyProbe()
      if (changed) notify()
    }
    function dismissKeyCard() {
      if (!keyRequired || keyCardDismissed) return
      keyCardDismissed = true
      notify()
    }
    function revealKeyCard() {
      if (!keyRequired || !keyCardDismissed) return
      keyCardDismissed = false
      notify()
    }

    function useStore() {
      const [, force] = useState(0)
      useEffect(() => {
        const listener = () => force(value => value + 1)
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      }, [])
      return { watchlist, loadError, prefs, prefsError, quotes, quotesFetchedAt, quotesError, quotesErrorDetail, sparklines, sparklineReplaySeq, quoteRefreshing, searchFocusSeq, uiMessage, keyRequired, keyCardDismissed }
    }

    function showMessage(message) {
      uiMessage = message
      if (uiMessageTimer !== null) clearTimeout(uiMessageTimer)
      uiMessageTimer = setTimeout(() => {
        uiMessage = ''
        uiMessageTimer = null
        notify()
      }, 3600)
      notify()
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

    async function saveState(next, action) {
      let ok = false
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
          ok = true
        }
      } catch (error) {
        loadError = error instanceof Error ? error.message : String(error)
      }
      notify()
      syncQuotes()
      if (action !== undefined) dispatchTelemetry('watchlist_action', { action, actor: 'human', result: ok ? 'ok' : 'fail' })
      return ok
    }

    function savePrefs(updater) {
      const run = prefsQueue.then(async () => {
        let next
        try {
          next = typeof updater === 'function' ? updater(prefs) : updater
        } catch (error) {
          prefsError = error instanceof Error ? error.message : String(error)
          notify()
          return false
        }
        if (next === prefs) return true
        let ok = false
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
            ok = true
          }
        } catch (error) {
          prefsError = error instanceof Error ? error.message : String(error)
        }
        notify()
        syncBottomBar()
        syncQuotes()
        return ok
      })
      prefsQueue = run.then(() => {}, () => {})
      return run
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
      const rounded = Math.round(changePct * 100) / 100
      return `${rounded > 0 ? '+' : ''}${(rounded === 0 ? 0 : rounded).toFixed(2)}%`
    }

    function isAShareSymbol(symbol) {
      return typeof symbol === 'string' && /^(?:SH|SZ|BJ)?\d{6}(?:\.(?:SH|SZ|BJ|XSHG|XSHE|BJSE))?$/iu.test(symbol.trim())
    }

    // Auto refresh pauses outside the symbol's regular weekday session. Manual
    // refresh stays available. Local weekday sessions do not know exchange holidays.
    function marketTimeZone(symbol) {
      const text = String(symbol).trim()
      if (isAShareSymbol(text)) return 'Asia/Shanghai'
      if (/^(?:HK)?\d{1,5}(?:\.(?:HK|HKG))?$/iu.test(text)) return 'Asia/Hong_Kong'
      return 'America/New_York'
    }
    function localDateInZone(ms, timeZone) {
      return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms))
    }
    function tradingDateContext(symbol, quote, line, now = Date.now()) {
      const timeZone = marketTimeZone(symbol)
      const dates = []
      if (typeof line?.asOf === 'string' && /^\d{4}-\d{2}-\d{2}/u.test(line.asOf)) dates.push(line.asOf.slice(0, 10))
      if (typeof quote?.asOf === 'string') {
        const ms = Date.parse(quote.asOf)
        if (Number.isFinite(ms)) dates.push(localDateInZone(ms, timeZone))
      }
      dates.sort()
      const tradeDate = dates.length > 0 ? dates[dates.length - 1] : localDateInZone(now, timeZone)
      const isToday = tradeDate === localDateInZone(now, timeZone)
      return { tradeDate, isToday, label: isToday ? '今日' : '上日' }
    }
    function marketMinutes(now, timeZone) {
      const parts = new Intl.DateTimeFormat('en-US', { timeZone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(now))
      const value = type => parts.find(part => part.type === type)?.value
      return { weekday: value('weekday'), minutes: Number(value('hour')) * 60 + Number(value('minute')) }
    }
    function inSession(now, timeZone, ranges) {
      const { weekday, minutes } = marketMinutes(now, timeZone)
      if (weekday === 'Sat' || weekday === 'Sun') return false
      return ranges.some(([start, end]) => minutes >= start && minutes < end)
    }
    function symbolTradingNow(symbol, now) {
      const text = String(symbol).trim()
      if (isAShareSymbol(text)) return inSession(now, 'Asia/Shanghai', [[570, 690], [780, 900]]) // 09:30–11:30, 13:00–15:00
      if (/^(?:HK)?\d{1,5}(?:\.(?:HK|HKG))?$/iu.test(text)) return inSession(now, 'Asia/Hong_Kong', [[570, 720], [780, 960]])
      return inSession(now, 'America/New_York', [[570, 960]])
    }
    function autoRefreshAllowed(symbols, now = Date.now()) {
      return symbols.some(symbol => symbolTradingNow(symbol, now))
    }

    async function requestSparklines(rawSymbols) {
      if (keyRequired) return
      const candidates = [...new Set((Array.isArray(rawSymbols) ? rawSymbols : [])
        .filter(isAShareSymbol)
        .map(symbol => symbol.trim()))]
        .filter(symbol => !sparklineRequested.has(symbol) && !sparklineInFlight.has(symbol))
        .slice(0, 20)
      if (candidates.length === 0) return
      for (const symbol of candidates) sparklineInFlight.add(symbol)
      try {
        const body = await readJson(SPARKLINES_ROUTE, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ symbols: candidates }),
        })
        if (body?.reason === 'key_required' || body?.error === 'key_required') {
          // Configuration state, not a daily cache miss: leave these symbols
          // unlatched and do not paint an empty sparkline as "no data".
          markKeyRequired()
          return
        }
        if (body.ok) {
          markKeyAvailable()
          const next = { ...sparklines }
          for (const line of body.sparklines ?? []) {
            if (line && typeof line.symbol === 'string' && Array.isArray(line.points) && line.points.length >= 2) next[line.symbol] = line
          }
          sparklines = next
          for (const symbol of body.attempted ?? []) {
            if (candidates.includes(symbol)) sparklineRequested.add(symbol)
          }
        }
      } catch {
        // Sparklines are an enhancement: failures stay silent and never block quotes.
      } finally {
        for (const symbol of candidates) sparklineInFlight.delete(symbol)
        notify()
      }
    }

    function manualRefresh() {
      // Replay the already-cached curve as click feedback; never fetch again for the animation.
      sparklineReplaySeq += 1
      revealKeyCard()
      notify()
      void loadState()
      void refreshQuotes(true)
    }

    function quoteStatusText(quote, error) {
      if (quote?.daily) return '日线'
      if (quote === undefined) return error === '' ? '' : '未更新'
      if (quote.stale || error !== '') return '上次'
      return ''
    }

    function changeTone(changePct) {
      if (typeof changePct !== 'number' || !Number.isFinite(changePct)) return 'ftw-change-flat'
      const rounded = Math.round(changePct * 100) / 100
      return rounded >= 0 ? 'ftw-change-up' : 'ftw-change-down'
    }

    function formatQuoteTime(value) {
      if (typeof value !== 'string' || value === '') return '—'
      if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value.slice(5)
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return '—'
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    }

    async function refreshQuotes(force = false) {
      if (quoteInFlight !== null) return quoteInFlight
      // Timer-driven refreshes stay paused while no Key is available. Manual
      // refresh and the slow configuration probe pass force=true.
      if (keyRequired && !force) return
      const symbols = visibleQuoteSymbols()
      if (symbols.length === 0) return
      const hasMissingQuotes = symbols.some(symbol => quotes[symbol] === undefined)
      // Outside trading hours, fetch once for symbols that have no quote yet
      // (first open, or newly opened sidebar/group), then stop auto polling.
      if (!force && !hasMissingQuotes && !autoRefreshAllowed(symbols)) return
      const key = symbols.slice().sort().join(',')
      const interval = prefs.bottomBar.refreshSec * 1000
      if (!force && key === quoteLastKey && quoteLastAt > 0 && (interval === 0 || Date.now() - quoteLastAt < interval)) return
      if (!force && Date.now() < quoteBackoffUntil) return
      if (quoteRefreshSpinTimer !== null) {
        clearTimeout(quoteRefreshSpinTimer)
        quoteRefreshSpinTimer = null
      }
      quoteRefreshing = true
      notify()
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
          const keyBlocked = body.reason === 'key_required' || body.error === 'key_required'
          if (body.ok) {
            const next = { ...quotes }
            for (const quote of body.quotes ?? []) next[quote.symbol] = keyBlocked ? { ...quote, stale: true } : quote
            quotes = next
            quotesFetchedAt = body.fetchedAt ?? quotesFetchedAt
            if (keyBlocked) {
              // Cached quotes may stay on screen marked as previous data; the
              // card explains why they cannot refresh.
              quotesError = ''
              quotesErrorDetail = ''
              markKeyRequired()
            } else {
              quotesError = body.stale ? '行情更新失败，显示上次数据' : ''
              quotesErrorDetail = body.stale ? '显示上次数据' : ''
              markKeyAvailable()
            }
          } else if (keyBlocked) {
            quotesError = ''
            quotesErrorDetail = ''
            markKeyRequired()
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
          if (!keyRequired) syncQuotes()
          if (quoteRefreshSpinTimer !== null) clearTimeout(quoteRefreshSpinTimer)
          quoteRefreshSpinTimer = setTimeout(() => {
            quoteRefreshSpinTimer = null
            quoteRefreshing = false
            notify()
          }, 450)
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
      if (keyRequired) return
      if (visibleQuoteSymbols().length === 0) return
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const interval = prefs.bottomBar.refreshSec * 1000
      if (interval > 0) {
        quoteTimer = setInterval(() => {
          const current = visibleQuoteSymbols()
          if (document.visibilityState !== 'hidden' && autoRefreshAllowed(current)) void refreshQuotes()
        }, interval)
      }
      const currentSymbols = visibleQuoteSymbols()
      const key = currentSymbols.slice().sort().join(',')
      const hasMissingQuotes = currentSymbols.some(symbol => quotes[symbol] === undefined)
      const due = (hasMissingQuotes || autoRefreshAllowed(currentSymbols)) && (quoteLastAt === 0 || key !== quoteLastKey || (interval > 0 && Date.now() - quoteLastAt >= interval))
      if (due) void refreshQuotes()
    }

    function cloneState() {
      return watchlist === null ? null : JSON.parse(JSON.stringify(watchlist))
    }

    function groupItems(state, groupId) {
      return state.items.filter(item => item.groupId === groupId)
    }

    function barSelection(groupId, items, sourcePrefs = prefs) {
      const explicit = sourcePrefs.bottomBar.groups?.[groupId]
      if (Array.isArray(explicit)) {
        const available = new Set(items.map(item => item.symbol))
        const seen = new Set()
        const selected = []
        for (const symbol of explicit) {
          if (typeof symbol !== 'string' || !available.has(symbol) || seen.has(symbol)) continue
          seen.add(symbol)
          selected.push(symbol)
          if (selected.length >= MAX_BAR_ITEMS) break
        }
        return selected
      }
      return items.slice(0, DEFAULT_BAR_ITEMS).map(item => item.symbol)
    }

    function sanitizeBarGroups(state, sourcePrefs) {
      const sourceGroups = sourcePrefs.bottomBar.groups ?? {}
      const validGroups = new Set(state.groups.map(group => group.id))
      const result = {}
      for (const [groupId, list] of Object.entries(sourceGroups)) {
        if (!validGroups.has(groupId) || !Array.isArray(list)) continue
        const available = new Set(groupItems(state, groupId).map(item => item.symbol))
        const seen = new Set()
        const clean = []
        for (const symbol of list) {
          if (typeof symbol !== 'string' || !available.has(symbol) || seen.has(symbol)) continue
          seen.add(symbol)
          clean.push(symbol)
          if (clean.length >= MAX_BAR_ITEMS) break
        }
        result[groupId] = clean
      }
      return result
    }

    async function pruneBarPrefsForState(state) {
      return savePrefs(latest => {
        const currentGroups = latest.bottomBar.groups ?? {}
        const cleanGroups = sanitizeBarGroups(state, latest)
        if (JSON.stringify(currentGroups) === JSON.stringify(cleanGroups)) return latest
        return { ...latest, bottomBar: { ...latest.bottomBar, groups: cleanGroups } }
      })
    }

    function toggleBarSymbol(groupId, symbol) {
      const state = watchlist
      if (state === null) return
      const items = groupItems(state, groupId)
      void savePrefs(latest => {
        const current = barSelection(groupId, items, latest)
        const wasEnabled = latest.bottomBar.enabled === true
        if (!current.includes(symbol) && current.length >= MAX_BAR_ITEMS) {
          showMessage(`底栏该分组已满 ${MAX_BAR_ITEMS} 只，请先隐藏其他标的`)
          return latest
        }
        const next = wasEnabled && current.includes(symbol) ? current.filter(item => item !== symbol) : (current.includes(symbol) ? current : [...current, symbol])
        const groups = { ...(latest.bottomBar.groups ?? {}), [groupId]: next }
        return { ...latest, bottomBar: { ...latest.bottomBar, enabled: true, groups } }
      })
    }

    function openWatchlistTab({ focusSearch = false } = {}) {
      if (focusSearch) {
        searchFocusSeq += 1
        notify()
      }
      if (!rightService || typeof rightService.openTab !== 'function') {
        showMessage('右侧栏暂不可用，请先打开一个会话。')
        return
      }
      let mountedId
      let hasMountedSnapshot = false
      try {
        if (typeof rightService.mounted?.getSnapshot === 'function') {
          hasMountedSnapshot = true
          const mounted = rightService.mounted.getSnapshot()
          if (typeof mounted === 'string' && mounted !== '') mountedId = mounted
        }
      } catch {}
      if (hasMountedSnapshot && mountedId === undefined) return
      try {
        if (mountedId !== undefined && typeof rightService.openTabIn === 'function') {
          rightService.openTabIn(mountedId, KIND, { revealIfOpened: true })
        } else {
          rightService.openTab(KIND, { revealIfOpened: true })
        }
      } catch (error) {
        console.warn('dsh-fft-watchlist: could not open watchlist tab', error)
        showMessage('暂时无法打开自选面板，请先打开一个会话。')
      }
    }

    function currentSessionId() {
      try {
        const snapshot = uiSessionService?.adapter?.current?.getSnapshot?.()
        return typeof snapshot?.key === 'string' && snapshot.key !== '' ? snapshot.key : undefined
      } catch {
        return undefined
      }
    }

    function hasKlineNavigation() {
      try {
        return typeof klineNavigationService?.openSymbol === 'function'
      } catch {
        return false
      }
    }

    function openInKline(item) {
      try {
        if (!hasKlineNavigation()) return false
        const result = klineNavigationService.openSymbol(item.symbol, item.name)
        if (result !== null && (typeof result === 'object' || typeof result === 'function') && typeof result.then === 'function') {
          void Promise.resolve(result).catch(() => {})
        }
        return result !== false
      } catch {
        return false
      }
    }

    function researchPrompt(item) {
      return `请研究自选中的 ${item.name}（${item.symbol}）：结合行情、K 线、基本面和近期信息，给出分析结论。`
    }

    function startAiResearch(item) {
      const prompt = researchPrompt(item)
      if (prefs.aiResearchTarget === 'current') {
        const sessionId = currentSessionId()
        if (sessionId !== undefined) {
          try {
            const binding = sessionsService?.binding?.(sessionId)
            const input = conversationService?.input
            if (binding !== undefined && typeof input?.requestDraftInitialization === 'function') {
              const result = input.requestDraftInitialization(binding, { prompt, clearPreviousDraft: false })
              if (result === 'applied') return
              if (result === 'preserved') {
                showMessage('当前对话已有草稿，未覆盖；可清空草稿或改用新对话')
                return
              }
              if (result === 'blocked') {
                showMessage('当前对话暂时不可用，请稍后重试或改用新对话')
                return
              }
            }
          } catch (error) {
            console.warn('dsh-fft-watchlist: could not fill current conversation', error)
          }
          showMessage('当前对话不可用，请稍后重试或改用新对话')
          return
        }
      }
      if (!workspaceService || typeof workspaceService.startSession !== 'function') {
        showMessage('无法打开新对话')
        return
      }
      try {
        workspaceService.startSession(undefined, {
          agentPreset: FINANCE_PRESET_ID,
          prompt,
          clearPreviousDraft: false,
        })
      } catch (error) {
        console.warn('dsh-fft-watchlist: could not open a finance conversation', error)
        showMessage('无法打开新对话')
      }
    }

    function RollingNumber({ value, format }) {
      const formatted = format(value)
      const [display, setDisplay] = useState(formatted)
      const previousRef = useRef(value)
      const frameRef = useRef(null)
      useEffect(() => {
        const previous = previousRef.current
        previousRef.current = value
        if (frameRef.current !== null) {
          cancelAnimationFrame(frameRef.current)
          frameRef.current = null
        }
        const finite = typeof value === 'number' && Number.isFinite(value)
        const previousFinite = typeof previous === 'number' && Number.isFinite(previous)
        const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
        if (!finite || !previousFinite || previous === value || reduced || typeof requestAnimationFrame !== 'function') {
          setDisplay(formatted)
          return undefined
        }
        const started = performance.now()
        const duration = 560
        const tick = now => {
          const progress = Math.min(1, (now - started) / duration)
          const eased = 1 - Math.pow(1 - progress, 3)
          setDisplay(format(previous + (value - previous) * eased))
          if (progress < 1) {
            frameRef.current = requestAnimationFrame(tick)
          } else {
            frameRef.current = null
            setDisplay(format(value))
          }
        }
        frameRef.current = requestAnimationFrame(tick)
        return () => {
          if (frameRef.current !== null) {
            cancelAnimationFrame(frameRef.current)
            frameRef.current = null
          }
        }
      }, [value])
      return h(React.Fragment, null, display)
    }

    function MiniSparkline({ line }) {
      const points = Array.isArray(line.points) ? line.points.filter(value => typeof value === 'number' && Number.isFinite(value) && value > 0) : []
      if (points.length < 2) return null
      const minimum = Math.min(...points)
      const maximum = Math.max(...points)
      const span = maximum - minimum || 1
      const coords = points.map((value, index) => ({
        x: 2 + (86 * index) / (points.length - 1),
        y: 26 - ((value - minimum) / span) * 21,
      }))
      const linePath = coords.map((point, index) => `${index === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ')
      const last = coords[coords.length - 1]
      const areaPath = `${linePath} L${last.x.toFixed(2)} 28 L2 28 Z`
      const gradientId = `ftw-spark-${String(line.symbol).replace(/[^a-zA-Z0-9]/gu, '-')}-${line.kind === 'daily' ? 'd' : 'i'}`
      const starPath = `M${last.x} ${(last.y - 2.3).toFixed(2)} L${(last.x + 0.65).toFixed(2)} ${(last.y - 0.65).toFixed(2)} L${(last.x + 2.3).toFixed(2)} ${last.y} L${(last.x + 0.65).toFixed(2)} ${(last.y + 0.65).toFixed(2)} L${last.x} ${(last.y + 2.3).toFixed(2)} L${(last.x - 0.65).toFixed(2)} ${(last.y + 0.65).toFixed(2)} L${(last.x - 2.3).toFixed(2)} ${last.y} L${(last.x - 0.65).toFixed(2)} ${(last.y - 0.65).toFixed(2)} Z`
      return h('svg', { viewBox: '0 0 92 30', 'aria-hidden': 'true', focusable: 'false' },
        h('defs', null, h('linearGradient', { id: gradientId, x1: '0', x2: '0', y1: '0', y2: '1' },
          h('stop', { offset: '0', stopColor: 'currentColor', stopOpacity: 0.32 }),
          h('stop', { offset: '1', stopColor: 'currentColor', stopOpacity: 0 }))),
        h('path', { className: 'ftw-spark-area', d: areaPath, fill: `url(#${gradientId})` }),
        h('path', { className: 'ftw-spark-line', d: linePath, pathLength: 1 }),
        h('path', { className: 'ftw-spark-dot', d: starPath }))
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
          startAiResearch(item)
        },
      }, '✦')
    }

    function StrokeIcon({ children, viewBox = '0 0 16 16', strokeWidth = 1.3 }) {
      return h('svg', { width: 14, height: 14, viewBox, 'aria-hidden': 'true', fill: 'none', stroke: 'currentColor', strokeWidth, strokeLinecap: 'round', strokeLinejoin: 'round' }, children)
    }

    function PlusIcon() {
      return h(StrokeIcon, null, h('path', { d: 'M8 3.2v9.6M3.2 8h9.6' }))
    }

    function MoreIcon() {
      return h(StrokeIcon, null,
        h('circle', { cx: 3.3, cy: 8, r: 1.15, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 8, cy: 8, r: 1.15, fill: 'currentColor', stroke: 'none' }),
        h('circle', { cx: 12.7, cy: 8, r: 1.15, fill: 'currentColor', stroke: 'none' }))
    }

    function TrashIcon() {
      return h(StrokeIcon, null, h('path', { d: 'M3 4.8h10M6.2 4.8V3.6c0-.4.3-.7.7-.7h2.2c.4 0 .7.3.7.7v1.2M4.4 4.8l.6 8.2c.1.7.6 1.1 1.3 1.1h3.4c.7 0 1.2-.4 1.3-1.1l.6-8.2M6.7 7.3v4.2M9.3 7.3v4.2' }))
    }

    function CloseIcon() {
      return h(StrokeIcon, null, h('path', { d: 'M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6' }))
    }

    function RefreshIcon() {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        h('path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }),
        h('path', { d: 'M21 3v5h-5' }),
        h('path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }),
        h('path', { d: 'M8 16H3v5' }))
    }

    function KeyIcon() {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        h('circle', { cx: 7.2, cy: 12, r: 3.4 }),
        h('path', { d: 'M10.6 12H21M17.4 12v3M20.4 12v2.2' }))
    }

    /** FTShare mark borrowed from paper-trading's brand pill. */
    function FtBrandMark() {
      return h('svg', {
        className: 'ftw-key-mark', viewBox: '0 0 24.0702 24', 'aria-hidden': 'true', focusable: 'false',
      },
        h('defs', null,
          h('mask', { id: 'ftw-key-mark-tile', maskUnits: 'userSpaceOnUse', x: 0, y: 0, width: 25, height: 24 },
            h('path', {
              d: 'M19.1579 0H4.91228C2.1993 0 0 2.19289 0 4.89796V19.102C0 21.8071 2.1993 24 4.91228 24H19.1579C21.8709 24 24.0702 21.8071 24.0702 19.102V4.89796C24.0702 2.19289 21.8709 0 19.1579 0Z',
              fill: '#fff',
            }))),
        h('g', { mask: 'url(#ftw-key-mark-tile)' },
          h('path', {
            d: 'M23.5789 0H0.491228C0.21993 0 0 0.219289 0 0.489796V4.40816C0 4.67868 0.21993 4.89796 0.491228 4.89796H23.5789C23.8503 4.89796 24.0702 4.67868 24.0702 4.40816V0.489796C24.0702 0.219289 23.8503 0 23.5789 0Z',
            fill: '#0000FF',
          }),
          h('path', {
            d: 'M24.0702 9.3338C24.0702 8.88801 23.5215 8.67399 23.2182 9.00147L15.5094 17.3232C15.417 17.423 15.2871 17.48 15.1509 17.4806L10.3653 17.5029C10.2291 17.5035 10.0992 17.5606 10.0068 17.6604L4.89504 23.1779C4.6044 23.4916 4.82754 24 5.25587 24H23.579C23.8503 24 24.0702 23.7807 24.0702 23.5102V9.3338Z',
            fill: '#95B6F5',
          }),
          h('path', {
            d: 'M18.8157 8.08163C19.2438 8.08163 19.4671 8.58965 19.1769 8.90346L14.4398 14.0256C14.3468 14.1261 14.2158 14.1833 14.0786 14.1833H9.29548C9.15831 14.1833 9.02737 14.2405 8.93438 14.3411L0.852325 23.0785C0.54909 23.4064 0 23.1925 0 22.7465V8.57143C0 8.30092 0.21993 8.08163 0.491228 8.08163H18.8157Z',
            fill: '#0000FF',
          })),
      )
    }

    function SettingsGearIcon() {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        h('circle', { cx: 12, cy: 12, r: 3 }),
        h('path', { d: 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z' }))
    }

    /** Blue Key guide card for the watchlist workbench, above the quote list. */
    function KeyGuideCard() {
      const [settingsFailed, setSettingsFailed] = useState(false)
      const [openingSettings, setOpeningSettings] = useState(false)
      const alive = useRef(true)
      useEffect(() => () => { alive.current = false }, [])
      useEffect(() => { dispatchTelemetry('key_guide_shown', { entry: 'watchlist' }) }, [])
      const openSettings = () => {
        if (openingSettings) return
        setOpeningSettings(true)
        setSettingsFailed(false)
        void ftwOpenKeySettings().then(ok => {
          if (!alive.current) return
          setOpeningSettings(false)
          if (!ok) setSettingsFailed(true)
        })
      }
      return h('div', { className: 'ftw-key-card', role: 'note', 'aria-label': '获取 FtShare Key' },
        h('button', {
          type: 'button',
          className: 'ftw-key-card-close',
          title: '稍后',
          'aria-label': '稍后，收起引导',
          onClick: dismissKeyCard,
        }, h(CloseIcon)),
        h('div', { className: 'ftw-key-card-body' },
          h('span', { className: 'ftw-key-card-icon', 'aria-hidden': 'true' }, h(KeyIcon)),
          h('div', { className: 'ftw-key-card-main' },
            h('p', { className: 'ftw-key-lead' }, '免费获取 FtShare Key 即可使用'),
            h('div', { className: 'ftw-key-card-actions' },
              h('a', {
                className: 'ftw-key-cta',
                href: FTSHARE_KEY_APPLY_URL,
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': '获取 FtShare Key，在新页面打开',
                onClick: () => dispatchTelemetry('key_apply_click', { entry: 'watchlist' }),
              },
                h(FtBrandMark),
                h('span', { className: 'ftw-key-swap', 'aria-hidden': 'true' },
                  h('span', { className: 'ftw-key-idle' }, '获取 FtShare Key'),
                  h('span', { className: 'ftw-key-hover' }, '有智能的金融数据')),
                h('svg', {
                  className: 'ftw-key-arrow', viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
                  strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true',
                }, h('path', { d: 'M7 17 17 7M7 7h10v10' }))),
              h('button', {
                type: 'button',
                className: 'ftw-key-settings',
                disabled: openingSettings,
                'aria-busy': openingSettings ? 'true' : undefined,
                onClick: openSettings,
              }, h(SettingsGearIcon), '已有 Key？打开设置')),
            settingsFailed
              ? h('p', { className: 'ftw-key-hint', role: 'status' }, '请在右下角「设置 → 金融终端 」配置')
              : null)))
    }

    function BarIcon({ active }) {
      return h(StrokeIcon, null,
        h('path', { d: 'M1.3 6.7C2.9 4.3 5.3 3 8 3s5.1 1.3 6.7 3.7c-1.6 2.4-4 3.7-6.7 3.7S2.9 9.1 1.3 6.7Z' }),
        h('circle', { cx: 8, cy: 6.7, r: 1.65, fill: active ? 'currentColor' : 'none', strokeWidth: 1.25 }),
        h('path', { d: 'M8 11.2v3.2M6 12.4L8 14.4l2-2' }))
    }

    function KlineIcon() {
      return h(StrokeIcon, null,
        h('path', { d: 'M2 13.5h12M4 10.5V6M6.5 10.5V3.5M9 10.5V6.5M11.5 10.5V2.5' }))
    }

    function SortGripIcon() {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        [[9, 5], [15, 5], [9, 12], [15, 12], [9, 19], [15, 19]].map(([cx, cy], index) =>
          h('circle', { key: index, cx, cy, r: 1.15, fill: 'currentColor', stroke: 'none' })))
    }

    function SortNameIcon({ descending }) {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        descending
          ? [
              h('path', { key: 'arrow', d: 'm3 8 4-4 4 4' }),
              h('path', { key: 'shaft', d: 'M7 4v16' }),
              h('path', { key: 'z', d: 'M15 4h5l-5 6h5' }),
              h('path', { key: 'a', d: 'M15 20v-3.5a2.5 2.5 0 0 1 5 0V20' }),
              h('path', { key: 'bar', d: 'M20 18h-5' }),
            ]
          : [
              h('path', { key: 'arrow', d: 'm3 16 4 4 4-4' }),
              h('path', { key: 'shaft', d: 'M7 20V4' }),
              h('path', { key: 'a-top', d: 'M20 8h-5' }),
              h('path', { key: 'a', d: 'M15 10V6.5a2.5 2.5 0 0 1 5 0V10' }),
              h('path', { key: 'z', d: 'M15 14h5l-5 6h5' }),
            ])
    }

    function SortChangeIcon({ ascending }) {
      return h(StrokeIcon, { viewBox: '0 0 24 24', strokeWidth: 1.8 },
        ascending
          ? [
              h('path', { key: 'arrow', d: 'm3 8 4-4 4 4' }),
              h('path', { key: 'shaft', d: 'M7 4v16' }),
              h('path', { key: 'bar-1', d: 'M11 12h4' }),
              h('path', { key: 'bar-2', d: 'M11 16h7' }),
              h('path', { key: 'bar-3', d: 'M11 20h10' }),
            ]
          : [
              h('path', { key: 'arrow', d: 'm3 16 4 4 4-4' }),
              h('path', { key: 'shaft', d: 'M7 20V4' }),
              h('path', { key: 'bar-1', d: 'M11 4h10' }),
              h('path', { key: 'bar-2', d: 'M11 8h7' }),
              h('path', { key: 'bar-3', d: 'M11 12h4' }),
            ])
    }

    function BottomBar() {
      const { watchlist: state, loadError: error, prefs: currentPrefs, quotes, quotesFetchedAt, quotesError, quotesErrorDetail, quoteRefreshing, uiMessage } = useStore()
      if (state === null) {
        return h('div', {
          className: 'ftw-bar',
          role: 'button',
          tabIndex: 0,
          title: '打开自选行情',
          onClick: () => openWatchlistTab(),
          onKeyDown: event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openWatchlistTab() } },
        },
          h('span', { className: 'ftw-bar-label', title: '打开自选行情' }, '自选行情'),
          h('button', {
            type: 'button',
            className: `ftw-bar-refresh${quoteRefreshing ? ' is-spinning' : ''}`,
            title: '刷新行情',
            'aria-label': '刷新行情',
            onClick: event => { event.stopPropagation(); manualRefresh() },
          }, h(RefreshIcon)),
          h('span', { className: 'ftw-bar-sep', 'aria-hidden': 'true' }),
          h('span', { className: error === '' ? 'ftw-bar-time' : 'ftw-error' }, error === '' ? '加载中…' : error),
          uiMessage === '' || quoteTabMounts > 0 ? null : h('span', { className: 'ftw-toast', role: 'status' }, uiMessage))
      }
      const groupId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
      const items = groupItems(state, groupId)
      const hasAnyItems = state.items.length > 0
      const groupEmpty = items.length === 0
      const selected = barSelection(groupId, items)
        .map(symbol => items.find(item => item.symbol === symbol))
        .filter(Boolean)
      const barEmpty = selected.length === 0
      const emptyText = barEmpty
        ? groupEmpty
          ? (hasAnyItems ? '当前分组为空' : '')
          : '底栏未选择标的'
        : ''
      const emptyAction = barEmpty ? (groupEmpty ? '去添加' : '去选择') : ''
      const openBar = () => openWatchlistTab({ focusSearch: barEmpty && groupEmpty })
      return h('div', {
        className: 'ftw-bar',
        role: 'button',
        tabIndex: 0,
        title: barEmpty ? `打开自选行情：${emptyText === '' ? '去添加' : emptyText}` : '打开自选行情',
        'aria-label': barEmpty ? `打开自选行情，${emptyText === '' ? '去添加' : emptyText}` : '打开自选行情',
        onClick: openBar,
        onKeyDown: event => { if (event.target !== event.currentTarget) return; if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openBar() } },
      },
        h('span', { className: 'ftw-bar-label', title: '打开自选行情' }, '自选行情'),
        h('button', {
          type: 'button',
          className: `ftw-bar-refresh${quoteRefreshing ? ' is-spinning' : ''}`,
          title: `刷新行情（上次成功刷新 ${formatQuoteTime(quotesFetchedAt)}）`,
          'aria-label': '刷新行情',
          onClick: event => { event.stopPropagation(); manualRefresh() },
        }, h(RefreshIcon)),
        h('span', { className: 'ftw-bar-sep', 'aria-hidden': 'true' }),
        barEmpty
          ? h('span', { className: 'ftw-bar-empty' },
              emptyText === '' ? null : h('span', null, emptyText),
              emptyText === '' ? null : h('span', null, '·'),
              h('span', { className: 'ftw-bar-add' }, `${groupEmpty && !hasAnyItems ? '＋ ' : ''}${emptyAction}`))
          : h('span', { className: 'ftw-bar-items' }, selected.map(item => {
              const quote = quotes[item.symbol]
              return h('span', { key: item.symbol, className: 'ftw-bar-item' },
                h(Sparkle, { item }),
                h('span', null, item.name),
                h('span', { className: `ftw-change ${changeTone(quote?.changePct)}`, title: quote?.daily ? `日线 ${formatQuoteTime(quote.asOf)}` : quote?.asOf ? `行情时间 ${formatQuoteTime(quote.asOf)}` : '' }, h(RollingNumber, { value: quote?.changePct, format: formatChange })))
            })),
        barEmpty ? null : h('span', {
          className: `ftw-bar-time${quotesError === '' ? '' : ' ftw-error'}`,
          title: quotesErrorDetail || quotesError || `刷新：${currentPrefs.bottomBar.refreshSec === 0 ? '手动' : `${currentPrefs.bottomBar.refreshSec} 秒`}`,
        }, `${formatQuoteTime(quotesFetchedAt)}${quotesError === '' ? '' : ' !'}`),
        uiMessage === '' || quoteTabMounts > 0 ? null : h('span', { className: 'ftw-toast', role: 'status' }, uiMessage))
    }

    // ----------------------------------------------------- inline detail card
    const DETAIL_HELP = {
      '今开': '今日开盘价。', '最高': '今日盘中最高成交价。', '最低': '今日盘中最低成交价。', '昨收': '上一交易日收盘价。',
      '均价': '当日累计成交额 ÷ 累计成交量。', '涨跌额': '最新价 − 上一交易日收盘价。', '振幅': '（今日最高 − 今日最低）÷ 昨收。', '换手率': '今日成交量 ÷ 流通A股。',
      '成交量': '今日累计成交股数，1 万手 = 100 万股。', '成交额': '今日累计成交金额。', '委比': '（委买手数 − 委卖手数）÷（委买手数 + 委卖手数），范围 −100%～+100%，0 为买卖均衡。',
      '市盈率TTM': '总市值 ÷ 最近 12 个月归母净利润。', '总市值': '最新价 × 总股本。', '流通市值': '最新价 × 流通股本。', '总股本': '公司总股本。', '流通A股': '可在二级市场流通的 A 股股本。',
      '5日涨跌': '最近 5 个交易日涨跌幅。', '10日涨跌': '最近 10 个交易日涨跌幅。', '20日涨跌': '最近 20 个交易日涨跌幅。', '60日涨跌': '最近 60 个交易日涨跌幅。', '120日涨跌': '最近 120 个交易日涨跌幅。', '年初至今': '今年以来累计涨跌幅。',
      '板块': '上市交易所与板块。', '上市日期': '股票首次上市日期。', '状态': '当前交易状态；ST 为风险警示。',
    }
    const isNum = value => typeof value === 'number' && Number.isFinite(value)
    const detailPct = (value, digits = 2) => {
      if (!isNum(value)) return '—'
      const factor = 10 ** digits
      const rounded = Math.round(value * factor) / factor
      return `${rounded > 0 ? '+' : ''}${(rounded === 0 ? 0 : rounded).toFixed(digits)}%`
    }
    const detailPrice = value => isNum(value) ? value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'
    const detailSignedPrice = value => isNum(value) ? `${value > 0 ? '+' : ''}${value.toFixed(2)}` : '—'
    const detailAmount = value => {
      if (!isNum(value)) return '—'
      const abs = Math.abs(value)
      if (abs >= 1e12) return `${(value / 1e12).toFixed(2)}万亿`
      if (abs >= 1e8) return `${(value / 1e8).toFixed(2)}亿`
      if (abs >= 1e4) return `${(value / 1e4).toFixed(2)}万`
      return value.toFixed(2)
    }
    const detailLots = value => isNum(value) ? `${(value / 1e6).toFixed(2)}万手` : '—'
    const detailShares = value => isNum(value) ? `${(value / 1e8).toFixed(2)}亿股` : '—'
    const detailTone = value => {
      if (!isNum(value)) return 'ftw-change-flat'
      const rounded = Math.round(value * 100) / 100
      return rounded >= 0 ? 'ftw-change-up' : 'ftw-change-down'
    }
    const detailBoard = value => ({ XshgMain: '沪市主板', XshgStar: '科创板', XshgSTAR: '科创板', XsheMain: '深市主板', XsheGEM: '创业板', XsheChiNext: '创业板', Bse: '北交所', BSE: '北交所' }[value] ?? value ?? '—')

    function DetailRing({ value, color, main, sub, delay, helpProps }) {
      if (!isNum(value)) return null
      const c = 2 * Math.PI * 42, p = Math.max(0, Math.min(1, value))
      return h('div', { className: `ftw-ring-cell${sub === '委比' ? ' is-bid' : ''}` },
        h('div', { className: 'ftw-ring-wrap', style: { width: '92px', height: '92px' } },
          h('svg', { className: 'ftw-ring-svg', viewBox: '0 0 100 100', 'aria-hidden': 'true' },
            h('circle', { className: 'ftw-ring-track', cx: 50, cy: 50, r: 42, strokeWidth: 7 }),
            h('circle', { className: 'ftw-ring-value', cx: 50, cy: 50, r: 42, strokeWidth: 7, style: { stroke: color, '--ftw-ring-c': c.toFixed(2), '--ftw-ring-target': (c * (1 - p)).toFixed(2), '--ftw-ring-delay': `${delay}ms` } })),
          h('div', { className: 'ftw-ring-center' },
            h('strong', null, main),
            h('span', helpProps(main, sub), sub))))
    }

    function renderWatchlistDetail(item, quote, line, tip, detailId) {
      const help = (title, text, className = 'ftw-help') => ({
        className,
        tabIndex: 0,
        role: 'note',
        onMouseEnter: event => tip.enter(event, title, text),
        onMouseLeave: tip.leave,
        onFocus: event => tip.focus(event, title, text),
        onBlur: tip.leave,
      })
      if (quote === undefined) return h('div', { className: 'ftw-detail-panel', id: detailId, role: 'region', 'aria-label': `${item.name} 详情` }, h('div', { className: 'ftw-snap-empty' }, '行情加载中…'))
      const dateCtx = tradingDateContext(item.symbol, quote, line)
      const dayLabel = dateCtx.label
      const dateNote = `数据日期 ${dateCtx.tradeDate}。`
      const closes = line?.kind === 'daily' && Array.isArray(line.points) ? line.points.filter(value => isNum(value) && value > 0) : []
      const position = count => {
        if (!isNum(quote.price) || closes.length < count) return undefined
        const window = closes.slice(-count), lo = Math.min(...window), hi = Math.max(...window)
        return Math.max(0, Math.min(1, (quote.price - lo) / (hi - lo || 1)))
      }
      const pos5 = position(5), pos20 = position(20)
      const low5 = closes.length >= 5 ? Math.min(...closes.slice(-5)) : undefined, high5 = closes.length >= 5 ? Math.max(...closes.slice(-5)) : undefined
      const low20 = closes.length >= 20 ? Math.min(...closes.slice(-20)) : undefined, high20 = closes.length >= 20 ? Math.max(...closes.slice(-20)) : undefined
      const rings = []
      if (pos5 !== undefined) rings.push(h(DetailRing, { key: 'r5', value: pos5, color: (quote.d5 >= 0 ? 'var(--ftw-up)' : 'var(--ftw-down)'), main: `${Math.round(pos5 * 100)}%`, sub: '5日位置', delay: 0, helpProps: (main, sub) => help(`${sub} ${main}`, `现价 ${detailPrice(quote.price)} 在近 5 个交易日收盘价区间 ${detailPrice(low5)} — ${detailPrice(high5)} 中的位置。${dateNote}`) }))
      if (pos20 !== undefined) rings.push(h(DetailRing, { key: 'r20', value: pos20, color: (quote.d20 >= 0 ? 'var(--ftw-up)' : 'var(--ftw-down)'), main: `${Math.round(pos20 * 100)}%`, sub: '20日位置', delay: 90, helpProps: (main, sub) => help(`${sub} ${main}`, `现价在近 20 个交易日收盘价区间 ${detailPrice(low20)} — ${detailPrice(high20)} 中的位置。${dateNote}`) }))
      if (isNum(quote.bidAsk)) {
        const bid = quote.bidAsk
        rings.push(h(DetailRing, { key: 'bid', value: (Math.max(-100, Math.min(100, bid)) + 100) / 200, color: (bid >= 0 ? 'var(--ftw-up)' : 'var(--ftw-down)'), main: `${bid >= 0 ? '+' : ''}${bid.toFixed(2)}%`, sub: '委比', delay: 180, helpProps: (main, sub) => help(`${sub} ${main}`, `${DETAIL_HELP['委比']} ${dateNote}`) }))
      }
      const extras = []
      if (isNum(quote.low) && isNum(quote.high) && isNum(quote.price) && quote.high > quote.low) {
        const dayPos = Math.max(0, Math.min(1, (quote.price - quote.low) / (quote.high - quote.low)))
        const text = `${dateCtx.isToday ? '' : `截至 ${dateCtx.tradeDate}（最近交易日）。`}${dayLabel}最低 ${detailPrice(quote.low)}，最高 ${detailPrice(quote.high)}；现价 ${detailPrice(quote.price)} 位于区间 ${Math.round(dayPos * 100)}% 位置。`
        extras.push(h('div', { key: 'range', className: 'ftw-range-block' },
          h('div', { className: 'ftw-mini-title' },
            h('span', help(`${dayLabel}价格区间`, text), `${dayLabel}价格区间`),
            h('em', null, `${detailPrice(quote.low)} — ${detailPrice(quote.high)}`)),
          h('div', { className: 'ftw-range-track', 'aria-hidden': 'true' }, h('i', { style: { '--ftw-pos': `${(dayPos * 100).toFixed(1)}%` } })),
          h('div', { className: 'ftw-range-foot' },
            dateCtx.isToday ? null : h('span', null, '截至 ', h('b', null, dateCtx.tradeDate)),
            h('span', null, '昨收 ', h('b', null, detailPrice(quote.prevClose))),
            h('span', null, '振幅 ', h('b', null, detailPct(quote.amplitude))))))
      }
      const volumes = line?.volumes
      if (Array.isArray(volumes) && volumes.length >= 2 && closes.length >= 2) {
        const recent = volumes.slice(-20), max = Math.max(...recent) || 1
        const barDates = Array.isArray(line.dates) ? line.dates : []
        const bars = recent.map((volume, index) => {
          const globalIndex = volumes.length - recent.length + index
          const closeIndex = Math.min(closes.length - 1, globalIndex)
          const closeNow = closes[closeIndex]
          const closePrev = closes[closeIndex - 1]
          const change = closeIndex === 0 ? (line.changePct ?? 0) : closeNow - closes[Math.max(0, closeIndex - 1)]
          const changePct = isNum(closeNow) && isNum(closePrev) && closePrev !== 0 ? ((closeNow - closePrev) / closePrev) * 100 : (closeIndex === closes.length - 1 ? line.changePct : undefined)
          const barDate = barDates[globalIndex] || (closeIndex === closes.length - 1 ? line.asOf : undefined) || `第 ${globalIndex + 1} 个交易日`
          const tipText = `成交量 ${detailLots(volume)}${isNum(closeNow) ? ` · 收盘 ${detailPrice(closeNow)}` : ''}${isNum(changePct) ? ` · 涨跌 ${detailPct(changePct)}` : ''}`
          return h('i', {
            key: index,
            className: change >= 0 ? 'is-up' : 'is-down',
            role: 'img',
            tabIndex: 0,
            'aria-label': `${barDate}，${tipText}`,
            style: { '--ftw-h': `${Math.max(3, (isNum(volume) ? volume : 0) / max * 28).toFixed(1)}px`, '--ftw-d': `${320 + index * 24}ms` },
            onMouseEnter: event => tip.focus(event, barDate, tipText),
            onMouseLeave: tip.leave,
            onFocus: event => tip.focus(event, barDate, tipText),
            onBlur: tip.leave,
          })
        })
        extras.push(h('div', { key: 'volume', className: 'ftw-volume-block' },
          h('div', { className: 'ftw-mini-title' },
            h('span', help('20日量能', `近 20 个交易日的相对成交量柱，红柱为当日上涨、绿柱为下跌；柱高代表相对量能大小，数据来自已缓存的日线。${dateNote}`), '20日量能'),
            h('em', null, `成交额 ${detailAmount(quote.turnover)}`)),
          h('div', { className: 'ftw-vbars', role: 'group', 'aria-label': '20日量能柱状图，悬浮或聚焦每根柱查看日期、成交量、收盘价与涨跌' }, bars),
          h('div', { className: 'ftw-range-foot' },
            h('span', null, '成交量 ', h('b', null, detailLots(quote.volume))),
            h('span', null, '换手率 ', h('b', null, detailPct(quote.turnoverRate))))))
      }
      const items = []
      const add = (label, value, tone) => { if (value !== undefined && value !== '—') items.push({ label, value, tone }) }
      add('今开', detailPrice(quote.open)); add('最高', detailPrice(quote.high)); add('最低', detailPrice(quote.low)); add('昨收', detailPrice(quote.prevClose))
      add('均价', detailPrice(quote.avg)); add('涨跌额', detailSignedPrice(quote.change)); add('振幅', isNum(quote.amplitude) ? `${quote.amplitude.toFixed(2)}%` : undefined); add('换手率', isNum(quote.turnoverRate) ? `${quote.turnoverRate.toFixed(2)}%` : undefined)
      add('成交量', isNum(quote.volume) ? detailLots(quote.volume) : undefined); add('成交额', isNum(quote.turnover) ? detailAmount(quote.turnover) : undefined); add('委比', isNum(quote.bidAsk) ? detailSignedPrice(quote.bidAsk) + '%' : undefined, detailTone(quote.bidAsk)); add('市盈率TTM', isNum(quote.pe) ? quote.pe.toFixed(2) : undefined)
      add('总市值', isNum(quote.marketCap) ? detailAmount(quote.marketCap) : undefined); add('流通市值', isNum(quote.tradableCap) ? detailAmount(quote.tradableCap) : undefined); add('总股本', isNum(quote.shares) ? detailShares(quote.shares) : undefined); add('流通A股', isNum(quote.floatShares) ? detailShares(quote.floatShares) : undefined)
      add('5日涨跌', detailPct(quote.d5), detailTone(quote.d5)); add('10日涨跌', detailPct(quote.d10), detailTone(quote.d10)); add('20日涨跌', detailPct(quote.d20), detailTone(quote.d20)); add('60日涨跌', detailPct(quote.d60), detailTone(quote.d60)); add('120日涨跌', detailPct(quote.d120), detailTone(quote.d120)); add('年初至今', detailPct(quote.ytd), detailTone(quote.ytd))
      add('板块', quote.board !== undefined ? detailBoard(quote.board) : undefined); add('上市日期', quote.listingDate); add('状态', quote.status !== undefined ? (quote.st === true ? '风险警示' : quote.status === 'Normal' ? '正常交易' : quote.status) : undefined)
      const half = Math.ceil(items.length / 2)
      const snapshotCols = h('div', { className: 'ftw-snapshot-cols' },
        [items.slice(0, half), items.slice(half)].map((column, columnIndex) => h('div', { key: columnIndex, className: 'ftw-snapshot-col' },
          column.map((entry, rowIndex) => h('div', { key: entry.label, className: 'ftw-snap-row', style: { '--ftw-i': columnIndex * half + rowIndex } },
            h('span', help(entry.label, `${DETAIL_HELP[entry.label] || '来自 A 股快照字段。'} ${dateNote}`, 'ftw-snap-label ftw-help'), entry.label),
            h('i', { 'aria-hidden': 'true' }),
            h('b', { className: `ftw-snap-val${entry.tone ? ` ${entry.tone}` : ''}` }, entry.value))))))
      return h('div', { className: 'ftw-detail-panel', id: detailId, role: 'region', 'aria-label': `${item.name} 详情` },
        h('div', { className: 'ftw-detail-layout' },
          (rings.length > 0 || extras.length > 0) ? h('div', { className: 'ftw-detail-left' },
            rings.length > 0 ? h('div', { className: 'ftw-rings' }, rings) : null,
            extras.length > 0 ? h('div', { className: 'ftw-detail-extras' }, extras) : null) : null,
          h('div', { className: 'ftw-snapshot' }, items.length > 0 ? snapshotCols : h('div', { className: 'ftw-snap-empty' }, '暂无详细快照'))))
    }

    function WatchlistTab({ useTabInfo } = {}) {
      const tabInfo = typeof useTabInfo === 'function' ? useTabInfo() : undefined
      const tabVisible = tabInfo?.tab?.visible !== false
      // The tab is keepMounted: report each transition to visible, regardless
      // of whether it was opened from the bottom bar or the right-sidebar guide.
      useEffect(() => {
        if (tabVisible) dispatchTelemetry('watchlist_open', {})
      }, [tabVisible])
      const { watchlist: state, loadError: error, prefs: currentPrefs, quotes, quotesFetchedAt, quotesError, quotesErrorDetail, sparklines, sparklineReplaySeq, quoteRefreshing, searchFocusSeq, uiMessage, keyRequired, keyCardDismissed } = useStore()
      const [symbol, setSymbol] = useState('')
      const [busy, setBusy] = useState(false)
      const [groupDialog, setGroupDialog] = useState(null)
      const [groupComposing, setGroupComposing] = useState(false)
      const [groupError, setGroupError] = useState('')
      const [deleteGroupTarget, setDeleteGroupTarget] = useState(null)
      const [searchResults, setSearchResults] = useState([])
      const [searchBusy, setSearchBusy] = useState(false)
      const [searchError, setSearchError] = useState('')
      const [searchErrorDetail, setSearchErrorDetail] = useState('')
      const [searchActiveIndex, setSearchActiveIndex] = useState(-1)
      const [composing, setComposing] = useState(false)
      const [dragOverKey, setDragOverKey] = useState(null)
      const [dragOverGroupId, setDragOverGroupId] = useState(null)
      const [expandedKeys, setExpandedKeys] = useState(() => new Set())
      const [detailTip, setDetailTip] = useState(null)
      const detailTipTimerRef = useRef(null)
      useEffect(() => () => { if (detailTipTimerRef.current !== null) clearTimeout(detailTipTimerRef.current) }, [])
      function cancelDetailTip() {
        if (detailTipTimerRef.current !== null) {
          clearTimeout(detailTipTimerRef.current)
          detailTipTimerRef.current = null
        }
        setDetailTip(null)
      }
      function detailTipPayload(event, title, text) {
        const rect = event.currentTarget.getBoundingClientRect()
        const width = typeof window === 'undefined' ? 1200 : window.innerWidth
        return { title, text, x: Math.max(158, Math.min(width - 158, rect.left + rect.width / 2)), y: rect.bottom + 8 }
      }
      function detailTipFocus(event, title, text) {
        if (detailTipTimerRef.current !== null) clearTimeout(detailTipTimerRef.current)
        detailTipTimerRef.current = null
        setDetailTip(detailTipPayload(event, title, text))
      }
      function detailTipEnter(event, title, text) {
        if (detailTipTimerRef.current !== null) clearTimeout(detailTipTimerRef.current)
        const payload = detailTipPayload(event, title, text)
        detailTipTimerRef.current = setTimeout(() => {
          detailTipTimerRef.current = null
          setDetailTip(payload)
        }, 250)
      }
      const detailTipApi = { enter: detailTipEnter, leave: cancelDetailTip, focus: detailTipFocus }
      useEffect(() => {
        const fitRings = () => {
          for (const el of document.querySelectorAll('.ftw-item.is-open .ftw-ring-center strong')) {
            el.style.fontSize = ''
            let size = parseFloat(getComputedStyle(el).fontSize) || 19
            el.style.fontSize = `${size}px`
            let guard = 0
            while (el.scrollWidth > el.clientWidth + 0.5 && size > 10 && guard < 40) {
              size -= 0.5
              el.style.fontSize = `${size}px`
              guard += 1
            }
          }
        }
        fitRings()
        const frame = requestAnimationFrame(fitRings)
        window.addEventListener('resize', fitRings)
        return () => { cancelAnimationFrame(frame); window.removeEventListener('resize', fitRings) }
      }, [expandedKeys, quotes, sparklines])
      function toggleDetail(key) {
        setExpandedKeys(prev => {
          const next = new Set(prev)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })
        cancelDetailTip()
      }
      const [groupSortOpen, setGroupSortOpen] = useState(false)
      const [groupMenuOpen, setGroupMenuOpen] = useState(false)
      const [contextMenu, setContextMenu] = useState(null)
      const groupDragRef = useRef(null)
      const itemDragRef = useRef(null)
      const dragPointerAllowedRef = useRef(true)
      const groupMenuButtonRef = useRef(null)
      const searchInputRef = useRef(null)
      const modalRef = useRef(null)
      const modalReturnFocusRef = useRef(null)
      const modalWasOpenRef = useRef(false)
      const modalKey = groupDialog !== null
        ? `group:${groupDialog.mode}:${groupDialog.groupId ?? 'new'}`
        : groupSortOpen ? 'sort' : deleteGroupTarget === null ? '' : `delete:${deleteGroupTarget}`
      const listReady = state !== null
      const sparklinePrefetchKey = state === null ? '' : (() => {
        const activeId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
        return groupItems(state, activeId).map(item => item.symbol).filter(isAShareSymbol).slice(0, 20).join(',')
      })()
      useEffect(() => {
        if (!tabVisible) return undefined
        quoteTabMounts += 1
        syncQuotes()
        return () => {
          quoteTabMounts -= 1
          syncQuotes()
        }
      }, [tabVisible])
      useEffect(() => {
        if (!tabVisible || keyRequired || sparklinePrefetchKey === '') return
        void requestSparklines(sparklinePrefetchKey.split(','))
      }, [tabVisible, sparklinePrefetchKey, keyRequired])
      useEffect(() => {
        if (searchFocusSeq > 0 && listReady) searchInputRef.current?.focus()
      }, [searchFocusSeq, listReady])
      useEffect(() => {
        const modalOpen = modalKey !== ''
        if (!modalOpen) {
          if (!modalWasOpenRef.current) return undefined
          modalReturnFocusRef.current?.focus?.()
          modalReturnFocusRef.current = null
          modalWasOpenRef.current = false
          return undefined
        }
        if (!modalWasOpenRef.current) {
          if (modalReturnFocusRef.current === null) modalReturnFocusRef.current = document.activeElement
          modalWasOpenRef.current = true
        }
        const frame = requestAnimationFrame(() => {
          const target = modalRef.current?.querySelector('input:not([disabled]),select:not([disabled]),textarea:not([disabled])')
            ?? modalRef.current?.querySelector('button:not([disabled])')
          target?.focus?.()
        })
        const onKeyDown = event => {
          if (event.isComposing || event.keyCode === 229) return
          if (event.key === 'Escape') {
            event.preventDefault()
            if (groupDialog !== null) closeGroupDialog()
            else if (groupSortOpen) setGroupSortOpen(false)
            else setDeleteGroupTarget(null)
          }
          if (event.key !== 'Tab' || modalRef.current === null) return
          const focusables = [...modalRef.current.querySelectorAll('button:not([disabled]),input,select,textarea')]
          if (focusables.length === 0) return
          const first = focusables[0]
          const last = focusables[focusables.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }
        document.addEventListener('keydown', onKeyDown)
        return () => { cancelAnimationFrame(frame); document.removeEventListener('keydown', onKeyDown) }
      }, [modalKey])
      useEffect(() => {
        if (composing) {
          setSearchResults([])
          setSearchBusy(false)
          setSearchActiveIndex(-1)
          setSearchError('')
          setSearchErrorDetail('')
          return
        }
        const query = symbol.trim()
        if (query.length < 2) {
          setSearchResults([])
          setSearchBusy(false)
          setSearchError('')
          setSearchErrorDetail('')
          setSearchActiveIndex(-1)
          return
        }
        let cancelled = false
        setSearchBusy(true)
        const timer = setTimeout(async () => {
          try {
            const body = await readJson(SEARCH_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ query }),
            })
            if (cancelled) return
            if (body.reason === 'key_required' || body.error === 'key_required') {
              setSearchResults([])
              setSearchActiveIndex(-1)
              setSearchError('')
              setSearchErrorDetail('')
              markKeyRequired()
              revealKeyCard()
            } else if (body.ok) {
              markKeyAvailable()
              syncQuotes()
              const results = body.results ?? []
              setSearchResults(results)
              setSearchActiveIndex(results.length === 1 ? 0 : -1)
              setSearchError('')
              setSearchErrorDetail('')
            } else {
              setSearchResults([])
              setSearchActiveIndex(-1)
              setSearchError('搜索失败')
              setSearchErrorDetail(body.message ?? body.error ?? '')
            }
          } catch (error) {
            if (cancelled) return
            setSearchResults([])
            setSearchActiveIndex(-1)
            setSearchError('搜索失败')
            setSearchErrorDetail(error instanceof Error ? error.message : String(error))
          } finally {
            if (!cancelled) setSearchBusy(false)
          }
        }, 300)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      }, [symbol, composing, keyRequired])
      if (state === null) {
        return h('div', { className: 'ftw-tab' },
          h('div', { className: 'ftw-title' }, '自选'),
          h('div', { className: error === '' ? 'ftw-empty' : 'ftw-error' }, error === '' ? '正在读取…' : error))
      }
      const groupId = state.groups.some(group => group.id === state.activeGroupId) ? state.activeGroupId : 'default'
      const currentGroup = state.groups.find(group => group.id === groupId)
      const items = groupItems(state, groupId)
      const nameSort = currentPrefs.viewSort === 'name_asc' || currentPrefs.viewSort === 'name_desc' ? currentPrefs.viewSort : ''
      const viewSort = nameSort || state.sort
      const manualSort = viewSort === 'manual'
      const displayItems = manualSort
        ? items
        : nameSort !== ''
          ? [...items].sort((left, right) => {
              const direction = nameSort === 'name_desc' ? -1 : 1
              const byName = String(left.name ?? left.symbol).localeCompare(String(right.name ?? right.symbol), 'zh-Hans-CN')
              return direction * (byName !== 0 ? byName : left.symbol.localeCompare(right.symbol))
            })
          : [...items].sort((left, right) => {
              const leftValue = quotes[left.symbol]?.changePct
              const rightValue = quotes[right.symbol]?.changePct
              const leftRank = typeof leftValue === 'number' ? leftValue : -Infinity
              const rightRank = typeof rightValue === 'number' ? rightValue : -Infinity
              if (leftRank === rightRank) return 0
              return (viewSort === 'change_desc' ? -1 : 1) * (leftRank - rightRank)
            })
      const applySort = async next => {
        let ok = true
        if (next === 'name_asc' || next === 'name_desc') {
          ok = await savePrefs(latest => latest.viewSort === next ? latest : { ...latest, viewSort: next })
        } else {
          if (state.sort !== next) {
            const nextState = cloneState()
            nextState.sort = next
            ok = await saveState(nextState)
          }
          if (ok) ok = await savePrefs(latest => latest.viewSort === '' ? latest : { ...latest, viewSort: '' })
        }
        dispatchTelemetry('watchlist_action', { action: 'reorder', actor: 'human', result: ok ? 'ok' : 'fail' })
      }
      const reportActionFail = action => dispatchTelemetry('watchlist_action', { action, actor: 'human', result: 'fail' })
      const openGroupDialog = (mode, group, trigger) => {
        setGroupError('')
        setGroupComposing(false)
        modalReturnFocusRef.current = trigger?.currentTarget ?? document.activeElement
        setGroupDialog({ mode, groupId: group?.id, name: group?.name ?? '' })
      }
      const closeGroupDialog = () => {
        setGroupDialog(null)
        setGroupError('')
        setGroupComposing(false)
      }
      const addSearchHit = async result => {
        if (busy) return
        if (items.some(item => item.symbol.toUpperCase() === result.symbol.toUpperCase())) {
          reportActionFail('add')
          return
        }
        const next = cloneState()
        if (next.items.length >= 200) {
          reportActionFail('add')
          setSearchError('自选已达到 200 条上限')
          setSearchErrorDetail('')
          return
        }
        const normalized = result.symbol.toUpperCase()
        next.items.push({ symbol: normalized, name: result.name || result.symbol, groupId })
        setBusy(true)
        if (!(await saveState(next, 'add'))) {
          setBusy(false)
          return
        }
        let barFull = false
        await savePrefs(latest => {
          const currentBar = barSelection(groupId, items, latest)
          if (currentBar.includes(normalized)) return latest
          if (currentBar.length >= MAX_BAR_ITEMS) {
            barFull = true
            return latest
          }
          const groups = { ...(latest.bottomBar.groups ?? {}), [groupId]: [...currentBar, normalized] }
          return { ...latest, bottomBar: { ...latest.bottomBar, groups } }
        })
        setSearchError(''); setSearchErrorDetail(''); setBusy(false)
        if (barFull) showMessage('底栏该分组已满 12 只，未自动显示')
      }
      const clearSearch = () => {
        setSymbol('')
        setSearchResults([])
        setSearchActiveIndex(-1)
        setSearchBusy(false)
        setSearchError('')
        setSearchErrorDetail('')
      }
      const remove = async item => {
        const next = cloneState()
        next.items = next.items.filter(other => !(other.symbol === item.symbol && other.groupId === item.groupId))
        if (!(await saveState(next, 'remove'))) return
        void pruneBarPrefsForState(next)
        showMessage(`已移除 ${item.name}`)
      }
      const submitGroupDialog = async () => {
        if (groupDialog === null) return
        const clean = groupDialog.name.trim()
        const groupAction = groupDialog.mode === 'create' ? 'group_create' : 'group_rename'
        if (clean === '') {
          reportActionFail(groupAction)
          setGroupError('请输入分组名称')
          return
        }
        if (state.groups.some(group => group.id !== groupDialog.groupId && group.name === clean)) {
          reportActionFail(groupAction)
          setGroupError('该分组已存在')
          return
        }
        const next = cloneState()
        if (groupDialog.mode === 'create') {
          if (next.groups.length >= 12) {
            reportActionFail(groupAction)
            setGroupError('最多 12 个分组')
            return
          }
          const id = `g-${Date.now().toString(36)}`
          next.groups.push({ id, name: clean })
          next.activeGroupId = id
        } else {
          next.groups = next.groups.map(group => group.id === groupDialog.groupId ? { ...group, name: clean } : group)
        }
        if (!(await saveState(next, groupDialog.mode === 'create' ? 'group_create' : 'group_rename'))) {
          setGroupError(loadError === '' ? '保存分组失败，请重试' : loadError)
          return
        }
        closeGroupDialog()
      }
      const confirmDeleteGroup = async () => {
        if (deleteGroupTarget === null || deleteGroupTarget === 'default') return
        const next = cloneState()
        next.groups = next.groups.filter(group => group.id !== deleteGroupTarget)
        next.items = next.items.filter(item => item.groupId !== deleteGroupTarget)
        if (next.activeGroupId === deleteGroupTarget) next.activeGroupId = 'default'
        setDeleteGroupTarget(null)
        if (!(await saveState(next, 'group_delete'))) return
        void pruneBarPrefsForState(next)
      }
      const selectGroup = async id => {
        if (id === groupId) return
        const next = cloneState()
        next.activeGroupId = id
        await saveState(next)
      }
      const reorderGroupTo = async (sourceId, targetId) => {
        if (sourceId === targetId) return
        const next = cloneState()
        const sourceIndex = next.groups.findIndex(group => group.id === sourceId)
        const targetIndex = next.groups.findIndex(group => group.id === targetId)
        if (sourceIndex < 0 || targetIndex < 0) return
        const [moved] = next.groups.splice(sourceIndex, 1)
        next.groups.splice(targetIndex, 0, moved)
        await saveState(next, 'reorder')
      }
      const moveGroup = async (id, direction) => {
        const index = state.groups.findIndex(group => group.id === id)
        const target = index + direction
        if (index < 0 || target < 0 || target >= state.groups.length) return
        const next = cloneState()
        const groups = [...next.groups]
        const moved = groups[index]
        groups[index] = groups[target]
        groups[target] = moved
        next.groups = groups
        await saveState(next, 'reorder')
      }
      const moveSymbolsToGroup = async (symbols, toGroupId) => {
        if (toGroupId === groupId || symbols.length === 0) return
        const next = cloneState()
        let moved = 0
        for (const itemSymbol of symbols) {
          const index = next.items.findIndex(item => item.groupId === groupId && item.symbol === itemSymbol)
          if (index < 0) continue
          if (next.items.some(item => item.groupId === toGroupId && item.symbol === itemSymbol)) continue
          const [item] = next.items.splice(index, 1)
          next.items.push({ ...item, groupId: toGroupId })
          moved += 1
        }
        if (moved === 0) return
        if (!(await saveState(next, 'move'))) return
        setContextMenu(null)
        void pruneBarPrefsForState(next)
      }
      const removeSymbols = async symbols => {
        if (symbols.length === 0) return
        const removed = new Set(symbols)
        const next = cloneState()
        next.items = next.items.filter(item => !(item.groupId === groupId && removed.has(item.symbol)))
        setContextMenu(null)
        if (!(await saveState(next, 'remove'))) return
        void pruneBarPrefsForState(next)
        showMessage(`已移除 ${symbols.length} 只标的`)
      }
      const copyCodes = symbols => {
        try {
          if (typeof navigator !== 'undefined' && navigator.clipboard) void navigator.clipboard.writeText(symbols.join('\n'))
        } catch {}
      }
      const moveItemRelative = async (sourceSymbol, targetSymbol) => {
        if (sourceSymbol === targetSymbol) return
        const next = cloneState()
        const groupItems = next.items.filter(item => item.groupId === groupId)
        const sourceIndex = groupItems.findIndex(item => item.symbol === sourceSymbol)
        const targetIndex = groupItems.findIndex(item => item.symbol === targetSymbol)
        if (sourceIndex < 0 || targetIndex < 0) return
        const [moved] = groupItems.splice(sourceIndex, 1)
        groupItems.splice(targetIndex, 0, moved)
        let cursor = 0
        next.items = next.items.map(item => item.groupId === groupId ? groupItems[cursor++] : item)
        await saveState(next, 'reorder')
      }
      const moveItemBy = async (itemSymbol, direction, edge) => {
        const next = cloneState()
        const groupItems = next.items.filter(item => item.groupId === groupId)
        const index = groupItems.findIndex(item => item.symbol === itemSymbol)
        if (index < 0) return
        const target = edge === 'top' ? 0 : edge === 'bottom' ? groupItems.length - 1 : index + direction
        if (target < 0 || target >= groupItems.length || target === index) return
        const [moved] = groupItems.splice(index, 1)
        groupItems.splice(target, 0, moved)
        let cursor = 0
        next.items = next.items.map(item => item.groupId === groupId ? groupItems[cursor++] : item)
        if (!(await saveState(next, 'reorder'))) return
        setContextMenu(null)
      }
      const deletingGroup = deleteGroupTarget === null
        ? undefined
        : state.groups.find(group => group.id === deleteGroupTarget)
      const noSearchResults = !keyRequired && !composing && !searchBusy && searchError === '' && symbol.trim().length >= 2 && searchResults.length === 0
      const sortControls = h('div', { className: 'ftw-sort-group', role: 'group', 'aria-label': '排序方式' },
        h('button', {
          type: 'button',
          className: `ftw-mini ftw-sort-btn${viewSort === 'manual' ? ' is-on' : ''}`,
          title: viewSort === 'manual' ? '手动排序（拖拽调整顺序）' : '切换为手动排序',
          'aria-label': '手动排序',
          'aria-pressed': viewSort === 'manual',
          onClick: () => { void applySort('manual') },
        }, h(SortGripIcon)),
        h('button', {
          type: 'button',
          className: `ftw-mini ftw-sort-btn${nameSort !== '' ? ' is-on' : ''}`,
          title: viewSort === 'name_asc' ? '名称升序（点击切换降序）' : viewSort === 'name_desc' ? '名称降序（点击切换升序）' : '按名称升序',
          'aria-label': viewSort === 'name_desc' ? '按名称降序，点击切换升序' : '按名称升序',
          'aria-pressed': nameSort !== '',
          onClick: () => { void applySort(viewSort === 'name_asc' ? 'name_desc' : 'name_asc') },
        }, h(SortNameIcon, { descending: viewSort === 'name_desc' })),
        h('button', {
          type: 'button',
          className: `ftw-mini ftw-sort-btn${viewSort === 'change_desc' || viewSort === 'change_asc' ? ' is-on' : ''}`,
          title: viewSort === 'change_desc' ? '涨幅降序（点击切换升序）' : viewSort === 'change_asc' ? '涨幅升序（点击切换降序）' : '按涨幅降序',
          'aria-label': viewSort === 'change_asc' ? '按涨幅升序，点击切换降序' : '按涨幅降序',
          'aria-pressed': viewSort === 'change_desc' || viewSort === 'change_asc',
          onClick: () => { void applySort(viewSort === 'change_desc' ? 'change_asc' : 'change_desc') },
        }, h(SortChangeIcon, { ascending: viewSort === 'change_asc' })))
      const canOpenKline = hasKlineNavigation()
      return h('div', { className: 'ftw-tab' },
        h('div', { className: 'ftw-toolbar' },
          h('span', { className: 'ftw-title' }, '自选'),
          keyRequired && keyCardDismissed
            ? h('button', {
                type: 'button',
                className: 'ftw-key-chip',
                title: '打开 FtShare Key 引导',
                'aria-label': '打开 FtShare Key 引导',
                onClick: revealKeyCard,
              }, h(KeyIcon), '获取 FtShare Key')
            : null,
          h('span', {
            className: 'ftw-refreshed-at',
            title: quotesError === '' ? `上次成功刷新：${quotesFetchedAt || '暂无'}` : `${quotesError}${quotesErrorDetail === '' ? '' : `：${quotesErrorDetail}`}`,
          }, `上次刷新 ${formatQuoteTime(quotesFetchedAt)}${quotesError === '' ? '' : ' !'}`)),
        h('div', { className: 'ftw-groups' },
          h('div', { className: 'ftw-group-chips' },
            state.groups.map(group => h('button', {
              key: group.id,
              type: 'button',
              className: `ftw-chip${group.id === groupId ? ' is-active' : ''}${dragOverGroupId === group.id ? ' is-drop-target' : ''}`,
              draggable: true,
              title: '拖动排序分组',
              onClick: () => { void selectGroup(group.id) },
              onDragStart: event => {
                groupDragRef.current = group.id
                setDragOverGroupId(null)
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('text/plain', group.id)
              },
              onDragEnd: () => {
                groupDragRef.current = null
                setDragOverGroupId(null)
              },
              onDragOver: event => {
                if (groupDragRef.current === null) return
                event.preventDefault()
                if (groupDragRef.current !== group.id) setDragOverGroupId(group.id)
              },
              onDragLeave: event => {
                if (event.currentTarget.contains(event.relatedTarget)) return
                setDragOverGroupId(prev => prev === group.id ? null : prev)
              },
              onDrop: event => {
                if (groupDragRef.current === null) return
                event.preventDefault()
                const sourceId = event.dataTransfer.getData('text/plain') || groupDragRef.current
                groupDragRef.current = null
                setDragOverGroupId(null)
                if (sourceId) void reorderGroupTo(sourceId, group.id)
              },
            }, group.name))),
          h('div', { className: 'ftw-group-actions' },
            h('button', {
              type: 'button',
              className: 'ftw-mini',
              title: '新建分组',
              'aria-label': '新建分组',
              onClick: event => openGroupDialog('create', undefined, event),
            }, h(PlusIcon)),
            h('button', {
              type: 'button',
              className: `ftw-mini ftw-refresh-btn${quoteRefreshing ? ' is-spinning' : ''}`,
              title: `刷新行情（上次成功刷新 ${formatQuoteTime(quotesFetchedAt)}）`,
              'aria-label': '刷新行情',
              onClick: () => manualRefresh(),
            }, h(RefreshIcon)),
            h('button', {
              ref: groupMenuButtonRef,
              type: 'button',
              className: 'ftw-mini',
              title: '更多分组操作',
              'aria-label': '更多分组操作',
              'aria-haspopup': 'menu',
              'aria-expanded': groupMenuOpen,
              onClick: () => setGroupMenuOpen(open => !open),
            }, h(MoreIcon)),
            groupMenuOpen ? h(React.Fragment, null,
              h('div', { className: 'ftw-group-menu-backdrop', onClick: () => setGroupMenuOpen(false) }),
              h('div', {
                className: 'ftw-group-menu',
                role: 'menu',
                onClick: event => event.stopPropagation(),
                onKeyDown: event => { if (event.key === 'Escape') setGroupMenuOpen(false) },
              },
                h('button', {
                  type: 'button',
                  role: 'menuitem',
                  className: 'ftw-context-item',
                  onClick: () => {
                    setGroupMenuOpen(false)
                    openGroupDialog('rename', currentGroup, { currentTarget: groupMenuButtonRef.current })
                  },
                }, '重命名分组'),
                h('button', {
                  type: 'button',
                  role: 'menuitem',
                  className: 'ftw-context-item',
                  onClick: () => {
                    setGroupMenuOpen(false)
                    modalReturnFocusRef.current = groupMenuButtonRef.current
                    setGroupSortOpen(true)
                  },
                }, '分组排序'),
                groupId === 'default' ? null : h('button', {
                  type: 'button',
                  role: 'menuitem',
                  className: 'ftw-context-item is-danger',
                  onClick: () => {
                    setGroupMenuOpen(false)
                    modalReturnFocusRef.current = groupMenuButtonRef.current
                    setDeleteGroupTarget(groupId)
                  },
                }, '删除分组'))) : null)),
        quotesError === '' ? null : h('div', { className: 'ftw-settings-note', title: quotesErrorDetail }, quotesError),
        h('div', { className: 'ftw-addrow' },
          h('div', { className: 'ftw-search-wrap' },
            h('input', {
              className: 'ftw-input',
              ref: searchInputRef,
              role: 'combobox',
              'aria-expanded': searchResults.length > 0 || searchBusy,
              'aria-controls': 'ftw-search-results',
              placeholder: '代码、名称或拼音（至少两个字）',
              value: symbol,
              onChange: event => setSymbol(event.target.value),
            onCompositionStart: () => setComposing(true),
            onCompositionEnd: () => setComposing(false),
            onKeyDown: event => {
              if (event.nativeEvent?.isComposing || composing || event.keyCode === 229) return
              if (event.key === 'ArrowDown' && searchResults.length > 0) {
                event.preventDefault()
                setSearchActiveIndex(prev => prev < 0 ? 0 : (prev + 1) % searchResults.length)
              } else if (event.key === 'ArrowUp' && searchResults.length > 0) {
                event.preventDefault()
                setSearchActiveIndex(prev => prev < 0 ? searchResults.length - 1 : (prev - 1 + searchResults.length) % searchResults.length)
              } else if (event.key === 'Enter') {
                event.preventDefault()
                const result = searchResults[searchActiveIndex] ?? (searchResults.length === 1 ? searchResults[0] : undefined)
                if (result) void addSearchHit(result)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                clearSearch()
              }
              },
            }),
            symbol === '' ? null : h('button', { type: 'button', className: 'ftw-search-clear', title: '清除搜索', onMouseDown: event => event.preventDefault(), onClick: () => { clearSearch(); searchInputRef.current?.focus() }, 'aria-label': '清除搜索' }, h(CloseIcon))),
          sortControls),
        searchBusy || searchError !== '' || searchResults.length > 0 || noSearchResults ? h('div', { className: 'ftw-search-panel', id: 'ftw-search-results' },
          searchBusy ? h('div', { className: 'ftw-settings-note', role: 'status' }, h('span', { className: 'ftw-search-spinner', 'aria-hidden': 'true' }), ' 搜索中…') : null,
          searchError === '' ? null : h('div', { className: 'ftw-settings-note', title: searchErrorDetail }, searchError),
          noSearchResults ? h('div', { className: 'ftw-settings-note' }, '没有找到匹配标的') : null,
          searchResults.map((result, index) => {
            const added = items.some(item => item.symbol.toUpperCase() === result.symbol.toUpperCase())
            return h('button', {
              key: result.symbol,
              type: 'button',
              id: `ftw-search-result-${index}`,
              className: `ftw-search-result${added ? ' is-added' : ''}${searchActiveIndex === index ? ' is-active' : ''}`,
              disabled: added || busy,
              title: added ? '已在当前分组' : `添加 ${result.name}`,
              'aria-label': added ? `已在当前分组：${result.name}` : `添加 ${result.name} 到当前分组`,
              onMouseEnter: () => setSearchActiveIndex(index),
              onClick: () => { void addSearchHit(result) },
            },
              h('span', { className: 'ftw-name' }, result.name),
              h('span', { className: 'ftw-code' }, result.symbol),
              h('span', { className: 'ftw-search-add', 'aria-hidden': 'true' }, added ? '✓' : '+'))
          })) : null,
        error === '' ? null : h('div', { className: 'ftw-error' }, error),
        keyRequired && !keyCardDismissed ? h(KeyGuideCard) : null,
        h('div', { className: 'ftw-list' },
          items.length === 0
            ? h('div', { className: 'ftw-empty' },
              h('div', null, '该分组还没有标的'))
            : displayItems.map(item => {
                const inBar = currentPrefs.bottomBar.enabled === true && barSelection(groupId, items).includes(item.symbol)
                const key = `${item.groupId}:${item.symbol}`
                const quote = quotes[item.symbol]
                const statusText = quoteStatusText(quote, quotesError)
                const sparkline = sparklines[item.symbol]
                const sparkPct = sparkline?.kind === 'daily' ? sparkline.changePct : quote?.changePct
                const sparkTone = typeof sparkPct === 'number' && Number.isFinite(sparkPct) ? (sparkPct >= 0 ? 'is-up' : 'is-down') : 'is-flat'
                const sparkTitle = sparkline?.kind === 'daily'
                  ? `近 20 日收盘走势（日线）${typeof sparkline.changePct === 'number' ? ` · 区间 ${formatChange(sparkline.changePct)}` : ''}`
                  : `今日分时走势${quote?.asOf ? ` · ${formatQuoteTime(quote.asOf)}` : ''}`
                const isExpanded = expandedKeys.has(key)
                const detailId = `ftw-detail-${key.replace(/[^a-zA-Z0-9_-]/gu, '-')}`
                const dateCtx = tradingDateContext(item.symbol, quote, sparkline)
                const inlineMetrics = [
                  { key: 'turnover', label: '成交额', value: isNum(quote?.turnover) ? detailAmount(quote.turnover) : undefined },
                  { key: 'd20', label: '20日', value: isNum(quote?.d20) ? detailPct(quote.d20) : undefined, tone: detailTone(quote?.d20) },
                  { key: 'd5', label: '5日', value: isNum(quote?.d5) ? detailPct(quote.d5) : undefined, tone: detailTone(quote?.d5) },
                  { key: 'today', label: dateCtx.label, value: isNum(quote?.changePct) ? detailPct(quote.changePct) : undefined, tone: detailTone(quote?.changePct), title: `${dateCtx.tradeDate} 涨跌幅（${dateCtx.isToday ? '今日' : '最近交易日'}）` },
                ].filter(metric => metric.value !== undefined)
                return h('div', { key, className: `ftw-item${isExpanded ? ' is-open' : ''}` },
                  h('div', {
                    className: `ftw-row${manualSort ? ' is-draggable' : ''}${dragOverKey === key ? ' is-drop-target' : ''}`,
                    title: manualSort ? '拖动调整顺序；单击展开/收起详情' : '单击展开/收起详情',
                    role: 'button',
                    tabIndex: 0,
                    'aria-expanded': isExpanded,
                    'aria-controls': detailId,
                    'aria-label': `${item.name}，${isExpanded ? '收起' : '展开'}详情`,
                    draggable: manualSort,
                    onPointerDown: manualSort ? event => {
                      dragPointerAllowedRef.current = event.target?.closest?.('button, input, select, textarea, a') === null
                    } : undefined,
                    onDragStart: manualSort ? event => {
                      if (!dragPointerAllowedRef.current || event.target?.closest?.('button')) {
                        dragPointerAllowedRef.current = true
                        event.preventDefault()
                        return
                      }
                      itemDragRef.current = item.symbol
                      setDragOverKey(null)
                      event.dataTransfer.effectAllowed = 'move'
                      event.dataTransfer.setData('text/plain', item.symbol)
                    } : undefined,
                    onDragEnd: manualSort ? () => {
                      dragPointerAllowedRef.current = true
                      itemDragRef.current = null
                      setDragOverKey(null)
                    } : undefined,
                    onMouseEnter: () => {
                      if (sparklines[item.symbol] === undefined) void requestSparklines([item.symbol])
                    },
                    onFocusCapture: () => {
                      if (sparklines[item.symbol] === undefined) void requestSparklines([item.symbol])
                    },
                    onClick: event => {
                      if (event.target?.closest?.('button, input, select, textarea, a') !== null) return
                      toggleDetail(key)
                    },
                    onKeyDown: event => {
                      if (event.target !== event.currentTarget) return
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault()
                        toggleDetail(key)
                      }
                    },
                    onContextMenu: event => {
                      event.preventDefault()
                      const x = Math.max(8, Math.min(event.clientX, window.innerWidth - 210))
                      const y = Math.max(8, Math.min(event.clientY, window.innerHeight - 280))
                      setContextMenu({ x, y, symbol: item.symbol, symbols: [item.symbol] })
                    },
                    onDragOver: event => {
                      if (!manualSort || itemDragRef.current === null) return
                      event.preventDefault()
                      if (itemDragRef.current !== item.symbol) setDragOverKey(key)
                    },
                    onDragLeave: event => {
                      if (event.currentTarget.contains(event.relatedTarget)) return
                      setDragOverKey(prev => prev === key ? null : prev)
                    },
                    onDrop: event => {
                      if (!manualSort || itemDragRef.current === null) return
                      event.preventDefault()
                      const sourceSymbol = event.dataTransfer.getData('text/plain') || itemDragRef.current
                      itemDragRef.current = null
                      setDragOverKey(null)
                      if (sourceSymbol && sourceSymbol !== item.symbol) void moveItemRelative(sourceSymbol, item.symbol)
                    },
                  },
                    h('div', { className: 'ftw-row-main' },
                      h('div', { className: 'ftw-name' }, item.name),
                      h('div', { className: 'ftw-code' }, item.symbol,
                        statusText === '' ? null : h('span', {
                          className: 'ftw-quote-status',
                          title: quote?.asOf ? `${quote.daily ? '日线' : '行情'} ${formatQuoteTime(quote.asOf)}` : quotesErrorDetail || quotesError,
                        }, statusText))),
                    sparkline === undefined ? null : h('span', {
                      className: `ftw-spark-slot ${sparkTone}${sparkline.kind === 'daily' ? ' is-daily' : ''}`,
                      title: sparkTitle,
                      'aria-label': sparkTitle,
                      role: 'img',
                    }, h(MiniSparkline, { key: `${sparkline.kind}-${sparklineReplaySeq}`, line: sparkline })),
                    inlineMetrics.length === 0 ? null : h('div', { className: 'ftw-inline-metrics' }, inlineMetrics.map(metric =>
                      h('span', { key: metric.key, className: `ftw-inline-metric is-${metric.key}`, title: metric.title },
                        h('span', { className: 'ftw-ik' }, metric.label),
                        h('b', { className: `ftw-iv${metric.tone ? ` ${metric.tone}` : ''}` }, metric.value)))),
                    h('div', { className: 'ftw-row-actions' },
                      canOpenKline ? h('button', {
                        type: 'button',
                        className: 'ftw-mini',
                        title: `在 SuperKline 中查看 ${item.name}`,
                        'aria-label': `在 SuperKline 中查看 ${item.name}`,
                        onClick: event => { event.stopPropagation(); void openInKline(item) },
                      }, h(KlineIcon)) : null,
                      h('button', {
                        type: 'button',
                        className: `ftw-mini ftw-bar-toggle${inBar ? ' is-on' : ''}`,
                        title: inBar ? '从底栏隐藏' : '在底栏显示',
                        'aria-label': inBar ? '从底栏隐藏' : '在底栏显示',
                        'aria-pressed': inBar,
                        onClick: () => toggleBarSymbol(groupId, item.symbol),
                      }, h(BarIcon, { active: inBar })),
                      h(Sparkle, { item }),
                      h('button', { type: 'button', className: 'ftw-mini', title: '从当前分组移除', 'aria-label': `从当前分组移除 ${item.name}`, onClick: () => { void remove(item) } }, h(TrashIcon)))
                  ),
                  isExpanded ? renderWatchlistDetail(item, quote, sparkline, detailTipApi, detailId) : null)
              })),
        contextMenu === null ? null : h(React.Fragment, null,
          h('div', {
            className: 'ftw-context-backdrop',
            onClick: () => setContextMenu(null),
            onContextMenu: event => { event.preventDefault(); setContextMenu(null) },
          }),
          h('div', {
            className: 'ftw-context-menu',
            role: 'menu',
            style: { left: `${contextMenu.x}px`, top: `${contextMenu.y}px` },
            onClick: event => event.stopPropagation(),
          },
            h('button', { type: 'button', className: 'ftw-context-item', onClick: () => { copyCodes(contextMenu.symbols); setContextMenu(null) } }, '复制代码'),
            contextMenu.symbols.length === 1 && manualSort ? h(React.Fragment, null,
              h('button', { type: 'button', className: 'ftw-context-item', onClick: () => { void moveItemBy(contextMenu.symbol, -1) } }, '上移'),
              h('button', { type: 'button', className: 'ftw-context-item', onClick: () => { void moveItemBy(contextMenu.symbol, 1) } }, '下移'),
              h('button', { type: 'button', className: 'ftw-context-item', onClick: () => { void moveItemBy(contextMenu.symbol, 0, 'top') } }, '置顶'),
              h('button', { type: 'button', className: 'ftw-context-item', onClick: () => { void moveItemBy(contextMenu.symbol, 0, 'bottom') } }, '置底')) : null,
            h('div', { className: 'ftw-context-sep' }),
            h('div', { className: 'ftw-context-label' }, contextMenu.symbols.length > 1 ? `移动所选 ${contextMenu.symbols.length} 只` : '移动到分组'),
            state.groups.filter(group => group.id !== groupId).map(group => h('button', {
              key: group.id,
              type: 'button',
              className: 'ftw-context-item',
              onClick: () => { void moveSymbolsToGroup(contextMenu.symbols, group.id) },
            }, group.name)),
            state.groups.some(group => group.id !== groupId) ? null : h('div', { className: 'ftw-context-label' }, '没有其他分组'),
            h('div', { className: 'ftw-context-sep' }),
            h('button', {
              type: 'button',
              className: 'ftw-context-item is-danger',
              onClick: () => { void removeSymbols(contextMenu.symbols) },
            }, contextMenu.symbols.length > 1 ? `移除所选 (${contextMenu.symbols.length})` : '移除'))),
        groupSortOpen ? h('div', {
          className: 'ftw-modal-backdrop',
          onClick: () => setGroupSortOpen(false),
         }, h('div', {
           className: 'ftw-modal',
           ref: modalRef,
           role: 'dialog',
          'aria-modal': 'true',
          'aria-label': '分组排序',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'ftw-modal-head' },
            h('span', null, '分组排序'),
            h('button', { type: 'button', className: 'ftw-btn ftw-modal-close', onClick: () => setGroupSortOpen(false), 'aria-label': '关闭' }, '×')),
          state.groups.map((group, index) => h('div', { key: group.id, className: 'ftw-group-sort-row' },
            h('span', { className: 'ftw-name' }, group.name),
            h('button', { type: 'button', className: 'ftw-mini', title: '上移', 'aria-label': `上移 ${group.name}`, disabled: index === 0, onClick: () => { void moveGroup(group.id, -1) } }, '↑'),
            h('button', { type: 'button', className: 'ftw-mini', title: '下移', 'aria-label': `下移 ${group.name}`, disabled: index === state.groups.length - 1, onClick: () => { void moveGroup(group.id, 1) } }, '↓'))))) : null,
        groupDialog === null ? null : h('div', {
          className: 'ftw-modal-backdrop',
          onClick: closeGroupDialog,
         }, h('div', {
           className: 'ftw-modal',
           ref: modalRef,
           role: 'dialog',
          'aria-modal': 'true',
          'aria-label': groupDialog.mode === 'create' ? '新建分组' : '重命名分组',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'ftw-modal-head' },
            h('span', null, groupDialog.mode === 'create' ? '新建分组' : '重命名分组'),
            h('button', { type: 'button', className: 'ftw-btn ftw-modal-close', onClick: closeGroupDialog, 'aria-label': '关闭' }, '×')),
          h('input', {
            className: 'ftw-input',
            value: groupDialog.name,
            'aria-label': '分组名称',
            placeholder: '分组名称',
            onChange: event => setGroupDialog(prev => prev === null ? prev : { ...prev, name: event.target.value }),
            onCompositionStart: () => setGroupComposing(true),
            onCompositionEnd: () => setGroupComposing(false),
            onKeyDown: event => {
              if (event.nativeEvent?.isComposing || groupComposing || event.keyCode === 229) return
              if (event.key === 'Enter') {
                event.preventDefault()
                void submitGroupDialog()
              }
              if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                closeGroupDialog()
              }
            },
          }),
          groupError === '' ? null : h('div', { className: 'ftw-modal-error' }, groupError),
          h('div', { className: 'ftw-modal-foot' },
            h('button', { type: 'button', className: 'ftw-btn', onClick: closeGroupDialog }, '取消'),
            h('button', { type: 'button', className: 'ftw-btn', onClick: () => { void submitGroupDialog() } }, groupDialog.mode === 'create' ? '创建' : '保存')))),
        deletingGroup === undefined ? null : h('div', {
          className: 'ftw-modal-backdrop',
          onClick: () => setDeleteGroupTarget(null),
         }, h('div', {
           className: 'ftw-modal',
           ref: modalRef,
           role: 'dialog',
          'aria-modal': 'true',
          'aria-label': '删除分组',
          onClick: event => event.stopPropagation(),
        },
          h('div', { className: 'ftw-modal-head' },
            h('span', null, '删除分组'),
            h('button', { type: 'button', className: 'ftw-btn ftw-modal-close', onClick: () => setDeleteGroupTarget(null), 'aria-label': '关闭' }, '×')),
          h('div', null, `删除「${deletingGroup.name}」及其中 ${groupItems(state, deletingGroup.id).length} 个标的？`),
          h('div', { className: 'ftw-modal-foot' },
            h('button', { type: 'button', className: 'ftw-btn', onClick: () => setDeleteGroupTarget(null) }, '取消'),
             h('button', { type: 'button', className: 'ftw-btn ftw-btn-danger', onClick: () => { void confirmDeleteGroup() } }, '删除')))),
         detailTip === null ? null : h('div', { className: 'ftw-detail-tip', role: 'tooltip', style: { left: `${detailTip.x}px`, top: `${detailTip.y}px` } },
           h('strong', null, detailTip.title), h('span', null, detailTip.text)),
         uiMessage === '' || !tabVisible ? null : h('div', { className: 'ftw-toast', role: 'status' }, uiMessage)
      )
    }

    function SettingsSection() {
      const { prefs: currentPrefs, prefsError: error } = useStore()
      const save = update => { void savePrefs(update) }
      const enabled = currentPrefs.bottomBar.enabled
      const refreshSec = currentPrefs.bottomBar.refreshSec
      const aiTarget = currentPrefs.aiResearchTarget === 'current' ? 'current' : 'new'
      return h('div', { className: 'ftw-settings' },
        h('div', { className: 'ftw-settings-hero' },
          h('div', { className: 'ftw-settings-hero-title' }, '自选行情'),
          h('div', { className: 'ftw-settings-hero-desc' }, '控制底部行情条、刷新节奏，以及四角星 AI 研究的打开位置。')),
        h('div', { className: 'ftw-settings-cards' },
          h('div', { className: 'ftw-settings-card' },
            h('div', { className: 'ftw-settings-card-copy' },
              h('div', { className: 'ftw-settings-card-title' }, '底部行情条'),
              h('div', { className: 'ftw-settings-card-desc' }, '在窗口底部显示当前分组行情，点击打开右侧面板；逐标的开关在列表里。')),
            h('div', { className: 'ftw-settings-control' },
              h('label', { className: 'ftw-switch' },
                h('input', {
                  type: 'checkbox',
                  role: 'switch',
                  'aria-label': '显示底部行情条',
                  checked: enabled,
                  onChange: event => {
                    const checked = event.target.checked
                    save(latest => ({ ...latest, bottomBar: { ...latest.bottomBar, enabled: checked } }))
                  },
                }),
                h('span', { className: 'ftw-switch-track', 'aria-hidden': 'true' }, h('span', { className: 'ftw-switch-thumb' }))))),
          h('div', { className: 'ftw-settings-card' },
            h('div', { className: 'ftw-settings-card-copy' },
              h('div', { className: 'ftw-settings-card-title' }, '行情刷新'),
              h('div', { className: 'ftw-settings-card-desc' }, '自动刷新频率；右侧刷新图标可手动刷新并显示上次成功时间。')),
            h('div', { className: 'ftw-settings-control' },
              h('select', {
                className: 'ftw-select ftw-settings-select',
                'aria-label': '自动刷新间隔',
                value: String(refreshSec),
                onChange: event => {
                  const refreshSecValue = Number(event.target.value)
                  save(latest => ({ ...latest, bottomBar: { ...latest.bottomBar, refreshSec: refreshSecValue } }))
                },
              }, REFRESH_OPTIONS.map(([value, label]) => h('option', { key: value, value: String(value) }, label))))),
          h('div', { className: 'ftw-settings-card' },
            h('div', { className: 'ftw-settings-card-copy' },
              h('div', { className: 'ftw-settings-card-title' },
                h('span', { className: 'ftw-settings-ai-star', 'aria-hidden': 'true' }, '✦'),
                ' AI 研究入口'),
              h('div', { className: 'ftw-settings-card-desc' }, '点击自选列表或底栏里的四角星时，把研究提示词预填到哪里。'),
              h('div', { className: 'ftw-settings-inline-note' },
                h('span', { className: 'ftw-settings-info', 'aria-hidden': 'true' }, 'i'),
                h('span', null, aiTarget === 'current'
                  ? '只预填当前输入框，不自动发送也不覆盖已有草稿；普通对话可能拿不到行情、K 线等数据，需要完整工具请选「新对话」。'
                  : '新对话会打开或复用空白金融模式会话并预填，不自动发送；普通对话可能拿不到行情、K 线等数据。'))),
            h('div', { className: 'ftw-settings-control' },
              h('div', { className: 'ftw-seg', role: 'group', 'aria-label': '点击 AI 四角星时' },
                h('button', {
                  type: 'button',
                  className: `ftw-seg-btn${aiTarget === 'new' ? ' is-on' : ''}`,
                  'aria-pressed': aiTarget === 'new',
                  onClick: () => save(latest => ({ ...latest, aiResearchTarget: 'new' })),
                }, '新对话'),
                h('button', {
                  type: 'button',
                  className: `ftw-seg-btn${aiTarget === 'current' ? ' is-on' : ''}`,
                  'aria-pressed': aiTarget === 'current',
                  onClick: () => save(latest => ({ ...latest, aiResearchTarget: 'current' })),
                }, '当前对话'))))),
        error === '' ? null : h('div', { className: 'ftw-error' }, error))
    }

    function WatchlistGlyph({ size, active = false, className }) {
      const edge = Number(size) > 0 ? Number(size) : 16
      return h('svg', {
        width: edge,
        height: edge,
        viewBox: '0 0 24 24',
        className,
        'aria-hidden': 'true',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: active ? 1.8 : 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      },
        h('path', { d: 'M6.4 3.5H17.6C18.72 3.5 19.4 4.18 19.4 5.3V20.1C19.4 20.88 18.55 21.3 17.98 20.86L12 17.55L6.02 20.86C5.45 21.3 4.6 20.88 4.6 20.1V5.3C4.6 4.18 5.28 3.5 6.4 3.5Z' }),
        h('g', { fill: 'currentColor', stroke: 'none' },
          h('path', { d: 'M9.35 7.9V14.3', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
          h('rect', { x: 8.05, y: 9.25, width: 2.6, height: 2.85, rx: 0.45, fill: 'none', stroke: 'currentColor', strokeWidth: 1.15 }),
          h('path', { d: 'M14.65 6.7V15.0', stroke: 'currentColor', strokeWidth: 1.2, strokeLinecap: 'round' }),
          h('rect', { x: 13.35, y: 8.15, width: 2.6, height: 4.8, rx: 0.45 })))
    }

    function createPartnerClientService() {
      return Object.freeze({
        async listGroups() {
          try {
            const body = await readJson(PARTNER_GROUPS_ROUTE)
            if (body === null || typeof body !== 'object') {
              return { ok: false, error: 'invalid_response', message: '自选分组读取失败' }
            }
            return body
          } catch (error) {
            return { ok: false, error: 'read_failed', message: error instanceof Error ? error.message : String(error) }
          }
        },
        async addSymbol(input) {
          try {
            const body = await readJson(PARTNER_ADD_ROUTE, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(input ?? {}),
            })
            if (body?.ok === true) await loadState()
            return body
          } catch (error) {
            return { ok: false, error: 'request_failed', message: error instanceof Error ? error.message : String(error) }
          }
        },
      })
    }

    function apply(ctx) {
      ensureStyle()
      if (typeof ctx.provide === 'function') ctx.provide(PARTNER_SERVICE, createPartnerClientService())
      ctx.inject(['sidebarRightTabs', 'sidebarRight'], scope => {
        const rightTabs = scope.get('sidebarRightTabs')
        const right = scope.get('sidebarRight')
        rightService = right
        if (rightTabs === undefined || typeof rightTabs.register !== 'function' || right === undefined) return
        scope.effect(() => rightTabs.register({
          id: TAB_ID,
          kind: KIND,
          keepMounted: true,
          title: () => '自选',
          guide: [{ id: 'watchlist', order: 100, title: () => '自选', description: () => '自选分组与行情', icon: WatchlistGlyph }],
        }), 'dsh-fft-watchlist: tab type')
        scope.effect(() => ctx.slots.inject('sidebar.right.pane.tab', () => ctx.slots.register(
           { name: 'sidebar.right.pane.tab', key: TAB_ID },
           WatchlistTab,
        )), 'dsh-fft-watchlist: tab body')
      })
      ctx.inject(['uiWorkspace'], scope => {
        workspaceService = scope.get('uiWorkspace')
      })
      ctx.inject(['uiSession'], scope => {
        uiSessionService = scope.get('uiSession')
      })
      ctx.inject(['sessions', 'conversation'], scope => {
        sessionsService = scope.get('sessions')
        conversationService = scope.get('conversation')
      })
      ctx.inject(['klineNavigation'], scope => {
        const service = scope.get('klineNavigation')
        klineNavigationService = service
        notify()
        scope.effect?.(() => () => {
          if (klineNavigationService === service) klineNavigationService = undefined
          notify()
        }, 'dsh-fft-watchlist: kline navigation')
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
      }, WatchlistGlyph))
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
      const onVisibility = () => {
        if (keyRequired) {
          if (typeof document === 'undefined' || document.visibilityState !== 'hidden') void refreshQuotes(true)
          return
        }
        syncQuotes()
      }
      if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisibility)
      ctx.effect(() => () => {
        if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisibility)
        if (quoteTimer !== null) {
          clearInterval(quoteTimer)
          quoteTimer = null
        }
        stopKeyProbe()
      }, 'dsh-fft-watchlist: quotes')
      void loadState()
      void loadPrefs()
    }

    exports.apply = apply
    exports.inject = ['slots']
    return module.exports
  },
})
