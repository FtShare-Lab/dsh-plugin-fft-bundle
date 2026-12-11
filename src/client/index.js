window.__ModuleLoader__.load({
  id: '@dsh-ft/finance-all-in-one',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const { useCallback, useEffect, useRef, useState } = React
    const h = React.createElement
    // The onboarding step is mounted inside the settings layout. A portal keeps
    // its fixed backdrop relative to the viewport even when a parent transforms.
    const createPortal = (() => {
      try { return require('react-dom')?.createPortal } catch { return undefined }
    })()

    /** Exact route the host half serves; the two are one contract. */
    const ROUTE = '/api/ft-workbench'
    const RUNTIME_ROUTE = '/api/ft-runtime'
    /** Card seat inside the existing FT settings page. */
    const CARD_SLOT = 'ftshare.settings.card'
    const CARD_ID = 'workbench'
    /** After the API Key card (10) and the request log card (20). */
    const CARD_ORDER = 15

    /** The card is single-language: it follows the interface language at render time. */
    const ZH = typeof navigator === 'undefined' || !/^zh/i.test(navigator.language ?? '')
      ? false
      : true
    const pick = (zh, en) => (ZH ? zh : en)

    /**
     * Names for dependencies without locale metadata of their own. Plot has one
     * since 0.1.1 but older installs resolve 0.1.0; the text matches its locale
     * so the two agree either way. Kline lives upstream and publishes none.
     */
    const FALLBACK_TITLES = {
      '@dsh-ft/dsh-fft-plot': pick('FT 绘图', 'FT Plot'),
      '@ftshare-lab/dsh-kline': pick('K 线', 'K-line'),
    }

    /**
     * The interface-language title the package publishes, else a local name, else
     * the package name. The host falls back to the package name when a package
     * declares no locale title, so that value is treated as "no title".
     */
    function titleOf(pkg) {
      const published = pkg.title?.[ZH ? 'zh' : 'en'] ?? pkg.title?.en ?? pkg.title?.zh
      return (published !== undefined && published !== pkg.name ? published : FALLBACK_TITLES[pkg.name]) ?? pkg.name
    }

    const PRESET_TEXT = {
      ready: pick('就绪', 'ready'),
      broken: pick('损坏', 'broken'),
      missing: pick('未注册', 'not registered'),
      unavailable: pick('不可用', 'unavailable'),
    }
    const ROW_TEXT = {
      mounted: pick('已挂载', 'mounted'),
      disabled: pick('已禁用', 'disabled'),
      missing: pick('未挂载', 'not mounted'),
    }
    const PACKAGE_TEXT = {
      aligned: pick('一致', 'aligned'),
      mismatch: pick('不一致', 'mismatch'),
      missing: pick('未安装', 'not installed'),
      unchecked: pick('未校验', 'unchecked'),
    }

    /**
     * One read of the host route. A route failure is shown, never swallowed: a
     * card that silently keeps stale state is worse than one that says it failed.
     */
    async function readStatus() {
      const response = await fetch(ROUTE, { headers: { accept: 'application/json' } })
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const body = await response.json()
      if (body?.ok !== true) throw new Error(body?.error?.message ?? pick('读取失败', 'read failed'))
      return body.status
    }

    /** The preset's state, appended to its row so the lists stay the only surface. */
    function presetSuffix(preset) {
      if (preset === undefined) return ''
      const text = PRESET_TEXT[preset.state] ?? preset.state
      return preset.state === 'ready'
        ? preset.isDefault ? pick(' · 默认', ' · default') : ''
        : ` · ${text}`
    }

    /** Dots use host state colours, so they follow the live palette. */
    function Dot({ tone }) {
      return h('span', { className: `ftw-dot ftw-dot-${tone}`, 'aria-hidden': 'true' })
    }

    /** One titled list column; the card is exactly these two. */
    function Section({ title, children }) {
      return h('section', null, h('h3', null, title), children)
    }

    function ActivityCard({ status, busy, message, onRefresh, onCopy }) {
      const packages = status?.packages ?? []
      const rows = status?.rows ?? []
      const preset = status?.preset
      return h('section', { className: 'ftshare-settings ftw', 'data-ft-workbench-card': '', 'aria-busy': busy },
        h('style', null, CSS),
        h('header', null, h('div', null,
          h('span', { className: 'ftshare-eyebrow' }, 'FINANCE / WORKBENCH'),
          h('h2', null, pick('金融工作台', 'Finance workbench')),
        )),
        h('div', { className: 'ftshare-card' },
          h('div', { className: 'ftw-columns' },
            h(Section, { title: pick('依赖包', 'Dependency packages') },
              h('dl', { className: 'ftw-list' }, packages.map(pkg =>
                h('div', { key: pkg.name, className: 'ftw-row' },
                  h(Dot, { tone: pkg.state === 'aligned' ? 'ok' : pkg.state === 'unchecked' ? 'muted' : 'warn' }),
                  h('dt', null, titleOf(pkg)),
                  h('dd', null,
                    pkg.installed === undefined ? pick('未解析', 'unresolved') : `v${pkg.installed}`,
                    h('span', { className: 'ftw-dim' }, pkg.state === 'aligned' || pkg.state === 'unchecked'
                      ? ` · ${pkg.state === 'unchecked' ? declaredText(pkg) : PACKAGE_TEXT[pkg.state]}`
                      : ` · ${declaredText(pkg)} · ${PACKAGE_TEXT[pkg.state] ?? pkg.state}`),
                  ),
                ),
              )),
            ),
            h(Section, { title: pick('挂载点', 'Mount points') },
              h('dl', { className: 'ftw-list' }, rows.map(row => {
                const presetRow = row.id === 'preset-ft-finance' ? preset : undefined
                const tone = row.state === 'mounted'
                  ? presetRow !== undefined && presetRow.state !== 'ready' ? 'bad' : 'ok'
                  : row.state === 'disabled' ? 'muted' : 'bad'
                return h('div', { key: row.id, className: 'ftw-row' },
                  h(Dot, { tone }),
                  h('dt', null, row.id),
                  h('dd', null, row.state === 'mounted' ? `${ROW_TEXT[row.state]}${presetSuffix(presetRow)}` : ROW_TEXT[row.state]),
                )
              })),
            ),
          ),
          preset?.detail === undefined ? null : h('p', { className: 'ftw-detail' }, preset.detail),
          h('div', { className: 'ftshare-actions' },
            h('button', { type: 'button', className: 'primary', onClick: onRefresh, disabled: busy },
              busy ? pick('读取中…', 'Reading…') : pick('重新读取', 'Read again')),
            h('button', { type: 'button', onClick: onCopy, disabled: status === undefined },
              pick('复制诊断', 'Copy diagnostics')),
            h('small', null, pick(
              '只读检查：不联网、不读取密钥、不改配置。',
              'Read-only: no network, no credential read, no configuration write.',
            )),
          ),
          message === undefined ? null : h('p', { className: 'ftw-message', role: 'status' }, message),
          h('small', null, pick(
            `检查于 ${new Date(status.checkedAt).toLocaleString()}，工作台 v${status.bundle.version ?? '?'}。`,
            `Checked ${new Date(status.checkedAt).toLocaleString()}, workbench v${status.bundle.version ?? '?'}.`,
          )),
        ),
      )
    }

    function WorkbenchCard() {
      const [state, setState] = useState({ phase: 'loading', busy: false })
      const [message, setMessage] = useState(undefined)
      const load = useCallback(async () => {
        setState(previous => ({ ...previous, phase: previous.status === undefined ? 'loading' : 'ready', busy: true }))
        try {
          const status = await readStatus()
          setState({ phase: 'ready', status, busy: false })
          setMessage(undefined)
        } catch (error) {
          setState(previous => ({ ...previous, phase: previous.status === undefined ? 'error' : 'ready', busy: false }))
          setMessage(error instanceof Error ? error.message : String(error))
        }
      }, [])
      useEffect(() => { void load() }, [load])
      const copy = useCallback(async () => {
        if (state.status === undefined) return
        const text = JSON.stringify(state.status, null, 2)
        try {
          await navigator.clipboard.writeText(text)
          setMessage(pick('诊断信息已复制。', 'Diagnostics copied.'))
        } catch {
          setMessage(pick('复制失败：浏览器不允许写入剪贴板。', 'Copy failed: the browser denied clipboard access.'))
        }
      }, [state.status])
      if (state.phase === 'loading') {
        return h('section', { className: 'ftshare-settings ftw', 'data-ft-workbench-card': '', 'aria-busy': 'true' },
          h('style', null, CSS),
          h('header', null, h('div', null,
            h('span', { className: 'ftshare-eyebrow' }, 'FINANCE / WORKBENCH'),
            h('h2', null, pick('金融工作台', 'Finance workbench')),
          )),
          h('p', { role: 'status' }, pick('正在读取安装状态…', 'Reading installation state…')),
        )
      }
      if (state.phase === 'error') {
        return h('section', { className: 'ftshare-settings ftw', 'data-ft-workbench-card': '' },
          h('style', null, CSS),
          h('header', null, h('div', null,
            h('span', { className: 'ftshare-eyebrow' }, 'FINANCE / WORKBENCH'),
            h('h2', null, pick('金融工作台', 'Finance workbench')),
          )),
          h('p', { className: 'ftshare-error', role: 'alert' },
            pick('读取安装状态失败：', 'Could not read installation state: ') + message),
          h('div', { className: 'ftshare-actions' },
            h('button', { type: 'button', onClick: () => void load() }, pick('重试', 'Retry')),
          ),
        )
      }
      return h(ActivityCard, {
        status: state.status,
        busy: state.busy,
        message,
        onRefresh: () => void load(),
        onCopy: () => void copy(),
      })
    }


    /** Read the host runtime status; a failure is shown, never hidden. */
    async function readRuntime(signal) {
      const response = await fetch(RUNTIME_ROUTE, { headers: { accept: 'application/json' }, signal })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `HTTP ${response.status}`)
      return body.status
    }

    /** Start preparation; repeated clicks join the live job. */
    async function startRuntime() {
      const response = await fetch(RUNTIME_ROUTE, { method: 'POST', headers: { accept: 'application/json' } })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `HTTP ${response.status}`)
      return body.status
    }

    const RUNTIME_TEXT = {
      missing: pick('未就绪', 'Not ready'),
      installing: pick('正在配置', 'Preparing'),
      starting: pick('等待服务', 'Starting'),
      ready: pick('已就绪', 'Ready'),
      failed: pick('需要处理', 'Needs attention'),
    }

    /** One row in the expanded runtime details. */
    function RuntimeRow({ label, value, meta, tone, status, onCopy }) {
      return h('div', { className: 'ftr-row' },
        h('span', { className: `ftr-dot ftr-dot-${tone ?? 'muted'}`, 'aria-hidden': 'true' }),
        h('div', { className: 'ftr-row-main' },
          h('div', { className: 'ftr-row-value' },
            h('span', null, value),
            h('span', { className: `ftr-row-status ftr-${tone ?? 'muted'}` }, status),
          ),
          meta === undefined ? null : h('div', { className: 'ftr-row-meta' },
            h('span', null, meta),
            onCopy === undefined ? null : h('button', {
              type: 'button', className: 'ftr-copy', onClick: onCopy, title: pick('复制路径', 'Copy path'), 'aria-label': pick('复制路径', 'Copy path'),
            }, '⧉'),
          ),
        ),
      )
    }

    function RuntimeCard() {
      const [state, setState] = useState({ phase: 'loading', busy: false })
      const [message, setMessage] = useState(undefined)
      const [detailsOpen, setDetailsOpen] = useState(false)
      // A card that was visible while the runtime was not ready stays open
      // after it becomes ready; a card that mounts already ready starts closed.
      const wasNotReady = useRef(false)
      const load = useCallback(async () => {
        try {
          const status = await readRuntime()
          setState(previous => ({ phase: 'ready', status, busy: false }))
        } catch (error) {
          setState(previous => ({ ...previous, phase: previous.status === undefined ? 'error' : 'ready', busy: false }))
          setMessage(error instanceof Error ? error.message : String(error))
        }
      }, [])
      useEffect(() => { void load() }, [load])
      useEffect(() => {
        if (state.phase !== 'ready') return undefined
        const phase = state.status?.phase
        if (phase !== 'installing' && phase !== 'starting') return undefined
        const timer = setInterval(() => { void load() }, 1000)
        return () => clearInterval(timer)
      }, [load, state.phase, state.status?.phase])
      useEffect(() => {
        const phase = state.status?.phase
        if (phase === undefined) return
        if (phase !== 'ready') wasNotReady.current = true
        else if (wasNotReady.current) setDetailsOpen(true)
        try {
          if (phase === 'ready') globalThis.sessionStorage?.setItem('dsh-fft:runtime-ready', '1')
          else globalThis.sessionStorage?.removeItem('dsh-fft:runtime-ready')
        } catch { /* storage is optional */ }
        if (phase === 'ready' && typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('dsh-fft:runtime-ready'))
        }
      }, [state.status?.phase])
      const install = useCallback(async () => {
        setState(previous => ({ ...previous, busy: true }))
        try {
          await startRuntime()
          setMessage(undefined)
          await load()
        } catch (error) {
          setMessage(error instanceof Error ? error.message : String(error))
          setState(previous => ({ ...previous, busy: false }))
        }
      }, [load])
      const copy = useCallback(async text => {
        try {
          await navigator.clipboard.writeText(text)
          setMessage(pick('已复制。', 'Copied.'))
        } catch {
          setMessage(pick('复制失败：浏览器不允许写入剪贴板。', 'Copy failed: the browser denied clipboard access.'))
        }
      }, [])
      const guide = useCallback(async () => {
        const prompt = pick(
          `请为 DSH 的 FT 运行环境配置 Python 3.11+：\n1. 先复用已有 3.11/3.12/3.13；没有就用 uv 安装私有 Python 3.12 到稳定目录，不改系统 Python。\n2. 找到 K 线包目录，执行：\n   DSH_KLINE_PYTHON=<python 路径> \\\n   DSH_KLINE_CACHE_DIR=<与 DSH 一致> \\\n   DSH_KLINE_RUNTIME_DIR=<与 DSH 一致> \\\n   node scripts/run-dsh-kline.mjs --bootstrap-runtime\n3. 退出码为 0 即成功；它会创建 venv 并安装依赖。\n4. 不要替换系统 Python，不要使用 sudo，不要写运行时指针文件。\n5. 完成后报告 Python 路径、版本和命令退出码。`,
          `Configure the DSH FT runtime with Python 3.11+:\n1. Reuse an existing 3.11/3.12/3.13; otherwise install a private Python 3.12 with uv, without changing the system Python.\n2. Find the chart package and run:\n   DSH_KLINE_PYTHON=<python path> \\\n   DSH_KLINE_CACHE_DIR=<same as DSH> \\\n   DSH_KLINE_RUNTIME_DIR=<same as DSH> \\\n   node scripts/run-dsh-kline.mjs --bootstrap-runtime\n3. Exit code 0 means success; it creates the venv and installs dependencies.\n4. Do not replace the system Python, use sudo, or write a runtime pointer.\n5. Report the Python path, version, and exit code.`,
        )
        // Copy first: it is the safe path when a draft is waiting, and the
        // new-session API gives no draft snapshot to inspect from this card.
        await copy(prompt)
        setMessage(pick('指引已复制，请粘贴到 Agent 对话。', 'Guidance copied; paste it into an Agent conversation.'))
      }, [copy])
      if (state.phase === 'loading') {
        return h('section', { className: 'ftshare-settings ftr', 'data-ft-runtime-card': '', 'aria-busy': 'true' },
          h('style', null, RUNTIME_CSS),
          h('header', { className: 'ftr-head' }, h('h2', null, pick('运行环境', 'Runtime'))),
          h('p', { role: 'status' }, pick('正在读取运行环境…', 'Reading runtime…')),
        )
      }
      if (state.phase === 'error') {
        return h('section', { className: 'ftshare-settings ftr', 'data-ft-runtime-card': '' },
          h('style', null, RUNTIME_CSS),
          h('header', { className: 'ftr-head' }, h('h2', null, pick('运行环境', 'Runtime'))),
          h('p', { className: 'ftr-error', role: 'alert' }, pick('读取运行环境失败：', 'Could not read the runtime: ') + message),
          h('div', { className: 'ftr-actions' }, h('button', { type: 'button', className: 'ftr-btn', onClick: () => void load() }, pick('重试', 'Retry'))),
        )
      }
      const status = state.status
      const phase = status?.phase ?? 'missing'
      const tone = phase === 'ready' ? 'ok' : phase === 'missing' || phase === 'failed' ? 'warn' : 'busy'
      const python = status?.python
      const venv = status?.venv
      const deps = status?.deps
      const service = status?.service
      const detailRows = [
        h(RuntimeRow, {
          key: 'python', label: pick('解释器', 'Interpreter'),
          value: python?.path === undefined ? pick('未找到可用的 Python 3.11+', 'No usable Python 3.11+') : `Python ${python.version || '…'}`,
          meta: python?.path,
          tone: python === undefined ? 'warn' : 'ok',
          status: python === undefined ? pick('未配置', 'Not configured') : pick('可用', 'Available'),
          onCopy: python?.path === undefined ? undefined : () => void copy(python.path),
        }),
        h(RuntimeRow, {
          key: 'deps', label: pick('运行依赖', 'Dependencies'),
          value: deps === undefined ? (phase === 'installing' ? pick('正在安装', 'Installing') : pick('未配置', 'Not configured')) : `${deps.count ?? '—'} ${pick('个包', 'packages')}${deps.talib ? ` · TA-Lib ${deps.talib}` : ''}`,
          meta: venv?.path,
          tone: deps === undefined ? 'muted' : 'ok',
          status: deps === undefined ? (phase === 'installing' ? pick('安装中', 'Installing') : pick('未配置', 'Not configured')) : pick('已安装', 'Installed'),
          onCopy: venv?.path === undefined ? undefined : () => void copy(venv.path),
        }),
        h(RuntimeRow, {
          key: 'service', label: pick('运行服务', 'Service'),
          value: service?.address ?? (phase === 'ready' ? pick('运行中', 'Running') : pick('未配置', 'Not configured')),
          meta: service?.checkedAt === undefined ? undefined : pick('最近检查：', 'Checked: ') + new Date(service.checkedAt).toLocaleString(),
          tone: phase === 'ready' ? 'ok' : phase === 'failed' ? 'warn' : 'muted',
          status: phase === 'ready' ? pick('运行中', 'Running') : phase === 'failed' ? pick('需要处理', 'Needs attention') : pick('未配置', 'Not configured'),
        }),
      ]
      const progressPercent = status?.progress === undefined
        ? Math.min(100, ((status?.step ?? 0) + 1) / (status?.totalSteps ?? 3) * 100)
        : Math.min(100, status.progress * 100)
      return h('section', { className: 'ftshare-settings ftr', 'data-ft-runtime-card': '', 'aria-busy': state.busy || phase === 'installing' },
        h('style', null, RUNTIME_CSS),
        h('header', { className: 'ftr-head' },
          h('h2', null, pick('运行环境', 'Runtime')),
          h('span', { className: `ftr-state ftr-${tone}` }, (tone === 'ok' ? '✓ ' : tone === 'warn' ? '! ' : '') + (RUNTIME_TEXT[phase] ?? phase)),
        ),
        h('div', { className: 'ftr-summary' },
          h('span', { className: `ftr-dot ftr-dot-${tone}`, 'aria-hidden': 'true' }),
          h('span', { className: 'ftr-name' }, pick('Python 环境', 'Python environment')),
          phase === 'ready' ? h('span', { className: `ftr-value ftr-${tone}` }, python?.version ?? '') : null,
        ),
        phase === 'missing' || phase === 'failed' ? h('p', { className: 'ftr-notice' },
          pick('K 线助手需要 Python 3.11 或更新版本。数据工具、模拟交易和画廊仍可用。准备好后会自动重新检测，不需要重新安装插件；若运行连接已停止，重开 DSH 即可。',
            'The K-line assistant needs Python 3.11+. Data tools, paper trading and the gallery remain available. It rechecks automatically; reinstall is not required. If the runtime connection stopped, reopen DSH.'),
        ) : null,
        phase === 'installing' ? h('div', { className: 'ftr-progress' },
          h('div', { className: 'ftr-status-line' },
            h('span', { className: 'ftr-spinner', 'aria-hidden': 'true' }),
            h('span', null, status.message),
            h('span', { className: 'ftr-step' }, `${pick('第', 'Step')} ${Math.max(1, status.step + 1)} / ${status.totalSteps}`),
          ),
          status.detail === undefined ? null : h('div', { className: 'ftr-progress-detail', title: status.detail }, status.detail),
          h('div', { className: 'ftr-bar' }, h('span', { style: { width: `${progressPercent}%` } })),
          h('div', { className: 'ftr-hint' }, pick('可以离开此页面，完成后会自动更新。', 'You can leave this page; it updates automatically.')),
        ) : phase === 'starting' ? h('div', { className: 'ftr-status-line ftr-starting' },
          h('span', { className: 'ftr-spinner', 'aria-hidden': 'true' }),
          h('span', null, status.message),
        ) : null,
        phase === 'failed' && status.errorCode ? h('p', { className: 'ftr-error', role: 'alert' }, `${status.errorCode} · ${status.message}`) : null,
        phase === 'ready'
          ? h('details', {
              className: 'ftr-details',
              open: detailsOpen,
              onToggle: event => setDetailsOpen(event.currentTarget.open),
            },
            h('summary', null, pick('运行详情', 'Runtime details')),
            h('div', { className: 'ftr-rows' }, detailRows),
          )
          : h('div', { className: 'ftr-rows' }, detailRows),
        phase === 'ready' ? null : h('div', { className: 'ftr-actions' },
          phase === 'missing' || phase === 'failed'
            ? h('button', { type: 'button', className: 'ftr-btn ftr-primary', onClick: () => void install(), disabled: state.busy }, state.busy ? pick('正在启动…', 'Starting…') : pick('自动配置', 'Configure automatically'))
            : null,
          phase === 'missing' || phase === 'failed'
            ? h('button', { type: 'button', className: 'ftr-btn', onClick: () => void guide() }, pick('复制指引给 Agent', 'Copy guidance for Agent'))
            : null,
          phase === 'starting' || phase === 'failed'
            ? h('button', { type: 'button', className: 'ftr-link', onClick: () => void load(), disabled: state.busy }, pick('重新检测', 'Check again'))
            : null,
        ),
        message === undefined ? null : h('p', { className: 'ftr-message', role: 'status' }, message),
      )
    }

    const RUNTIME_CSS = `
.ftr { margin:0 0 24px; padding:0 0 24px; border-bottom:1px solid var(--ftshare-border,#44464f); }
.ftr .ftr-head { display:flex; align-items:center; gap:10px; margin:0 0 14px; }
.ftr h2 { font-size:18px; line-height:1.3; margin:0; }
.ftr .ftr-state { margin-left:auto; font-size:12px; color:var(--ftshare-muted,#aeb2bd); }
.ftr .ftr-ok { color:var(--dsw-alias-state-success-primary,#4ea86b); }
.ftr .ftr-warn { color:var(--dsw-alias-state-warn-primary,#d9a441); }
.ftr .ftr-busy { color:var(--ftshare-accent-on-surface,#b09a4f); }
.ftr .ftr-muted { color:var(--ftshare-muted,#aeb2bd); }
.ftr .ftr-dot { flex:none; width:7px; height:7px; border-radius:999px; background:var(--ftshare-muted,#aeb2bd); }
.ftr .ftr-dot-ok { background:var(--dsw-alias-state-success-primary,#4ea86b); }
.ftr .ftr-dot-warn { background:var(--dsw-alias-state-warn-primary,#d9a441); }
.ftr .ftr-dot-busy { background:var(--ftshare-accent-on-surface,#b09a4f); }
.ftr .ftr-summary { display:flex; align-items:center; gap:9px; padding:11px 13px; border:1px solid var(--ftshare-border,#44464f); border-radius:9px; background:var(--ftshare-panel,#292a30); }
.ftr .ftr-name { font-size:13px; color:var(--ftshare-text,#f4f4f5); }
.ftr .ftr-value { margin-left:auto; font-size:12px; color:var(--ftshare-muted,#aeb2bd); }
.ftr .ftr-notice { margin:10px 0 0; padding:10px 12px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d9a441) 26%,var(--ftshare-border,#44464f)); border-radius:8px; background:color-mix(in srgb,var(--dsw-alias-state-warn-primary,#d9a441) 10%,transparent); font-size:12px; line-height:1.65; }
.ftr .ftr-progress { margin-top:12px; padding:12px 13px; border:1px solid var(--ftshare-border,#44464f); border-radius:9px; background:var(--ftshare-panel,#292a30); }
.ftr .ftr-status-line { display:flex; align-items:center; gap:8px; min-height:20px; font-size:12px; color:var(--ftshare-text,#f4f4f5); }
.ftr .ftr-step { margin-left:auto; color:var(--ftshare-muted,#aeb2bd); font-size:11px; }
.ftr .ftr-spinner { flex:none; width:13px; height:13px; border:1.6px solid color-mix(in srgb,var(--ftshare-accent-on-surface,#b09a4f) 30%,transparent); border-top-color:var(--ftshare-accent-on-surface,#b09a4f); border-radius:999px; animation:ftr-spin .8s linear infinite; }
.ftr .ftr-bar { height:4px; margin-top:10px; border-radius:999px; background:var(--ftshare-border,#44464f); overflow:hidden; }
.ftr .ftr-bar span { display:block; height:100%; border-radius:999px; background:linear-gradient(90deg,var(--ftshare-accent,#f0c433),var(--ftshare-accent-on-surface,#b09a4f)); transition:width .35s ease; }
.ftr .ftr-progress-detail { margin-top:6px; color:var(--ftshare-muted,#aeb2bd); font-size:11px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.ftr .ftr-hint { margin-top:6px; color:var(--ftshare-muted,#aeb2bd); font-size:11px; }
.ftr .ftr-rows { margin-top:12px; border:1px solid var(--ftshare-border,#44464f); border-radius:9px; overflow:hidden; background:var(--ftshare-panel,#292a30); }
.ftr .ftr-row { display:grid; grid-template-columns:10px minmax(0,1fr); gap:9px; padding:10px 12px; }
.ftr .ftr-row + .ftr-row { border-top:1px solid var(--ftshare-border,#44464f); }
.ftr .ftr-row .ftr-dot { margin-top:6px; }
.ftr .ftr-row-main { min-width:0; }
.ftr .ftr-row-value { display:flex; align-items:baseline; gap:8px; font-size:12px; color:var(--ftshare-text,#f4f4f5); }
.ftr .ftr-row-status { margin-left:auto; flex:none; font-size:10.5px; }
.ftr .ftr-row-meta { display:grid; grid-template-columns:minmax(0,1fr) auto; align-items:start; gap:5px; margin-top:2px; color:var(--ftshare-muted,#aeb2bd); font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-size:10.5px; line-height:1.55; }
.ftr .ftr-row-meta > span { min-width:0; overflow-wrap:anywhere; }
.ftr .ftr-copy { flex:none; border:0; background:transparent; color:var(--ftshare-muted,#aeb2bd); cursor:pointer; padding:0 1px; }
.ftr .ftr-copy:hover { color:var(--ftshare-text,#f4f4f5); }
.ftr .ftr-details { margin-top:12px; border-top:1px dashed var(--ftshare-border,#44464f); padding-top:9px; }
.ftr .ftr-details summary { cursor:pointer; list-style:none; color:var(--ftshare-muted,#aeb2bd); font-size:11px; }
.ftr .ftr-details summary::-webkit-details-marker { display:none; }
.ftr .ftr-details summary::before { content:'›'; display:inline-block; margin-right:4px; transition:transform .15s ease; }
.ftr .ftr-details[open] summary::before { transform:rotate(90deg); }
.ftr .ftr-details .ftr-rows { margin-top:9px; }
.ftr .ftr-actions { display:flex; align-items:center; gap:8px; margin-top:12px; flex-wrap:wrap; }
.ftr .ftr-btn { height:32px; padding:0 12px; border:1px solid var(--ftshare-control,#696c77); border-radius:8px; background:var(--ftshare-panel,#292a30); color:var(--ftshare-text,#f4f4f5); font-size:12px; cursor:pointer; }
.ftr .ftr-btn:hover { border-color:var(--ftshare-accent-on-surface,#b09a4f); }
.ftr .ftr-primary { background:var(--ftshare-accent,#f0c433); border-color:var(--ftshare-accent,#f0c433); color:var(--ftshare-accent-ink,#171717); font-weight:600; }
.ftr .ftr-btn:disabled { opacity:.5; cursor:default; }
.ftr .ftr-link { border:0; background:transparent; color:var(--ftshare-muted,#aeb2bd); font-size:11.5px; cursor:pointer; padding:4px 2px; }
.ftr .ftr-spacer { flex:1; }
.ftr .ftr-error { margin:10px 0 0; color:var(--ftshare-error,#ffb5ad); font-size:12px; }
.ftr .ftr-message { margin:9px 0 0; color:var(--ftshare-muted,#aeb2bd); font-size:11.5px; }
.ftr .ftr-starting { margin-top:10px; padding:10px 12px; border:1px solid var(--ftshare-border,#44464f); border-radius:8px; }
@keyframes ftr-spin { to { transform:rotate(360deg); } }
@media(prefers-reduced-motion:reduce) { .ftr .ftr-spinner { animation:none; } }
`

    const CSS = `
.ftw { --ftw-ok:var(--dsw-alias-state-success-primary,#4ea86b); --ftw-warn:var(--dsw-alias-state-warn-primary,#d9a441); --ftw-bad:var(--dsw-alias-state-error-primary,#ffb5ad); }
.ftw .ftw-dot { flex:none; width:8px; height:8px; margin-top:7px; border-radius:999px; background:var(--ftshare-muted,#aeb2bd); }
.ftw .ftw-dot-ok { background:var(--ftw-ok); }
.ftw .ftw-dot-warn { background:var(--ftw-warn); }
.ftw .ftw-dot-bad { background:var(--ftw-bad); }
.ftw .ftw-dot-muted { background:var(--ftshare-muted,#aeb2bd); }
.ftw .ftw-detail { margin:10px 0 0; font-size:12px; color:var(--ftshare-muted,#aeb2bd); white-space:pre-wrap; }
.ftw .ftw-list { margin:0; }
.ftw .ftw-row { display:grid; grid-template-columns:12px auto minmax(0,1fr); align-items:start; gap:8px; padding:6px 0; border-top:0.5px solid var(--ftshare-border,#44464f); }
.ftw .ftw-row:first-child { border-top:0; }
.ftw .ftw-row .ftw-dot { margin-top:6px; }
.ftw .ftw-row dt { color:var(--ftshare-text,#f4f4f5); white-space:nowrap; }
.ftw .ftw-row dd { margin:0; color:var(--ftshare-muted,#aeb2bd); overflow-wrap:anywhere; }
.ftw .ftw-dim { color:var(--ftshare-muted,#aeb2bd); opacity:.85; }
.ftw .ftw-columns { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:24px; }
.ftw .ftw-columns > section { min-width:0; }
.ftw .ftw-message { margin:12px 0 0; color:var(--ftshare-muted,#aeb2bd); }
.ftw :is(button,a):focus-visible { outline:2px solid var(--ftshare-accent-on-surface,#b09a4f); outline-offset:3px; }
@media(max-width:760px) { .ftw .ftw-columns { grid-template-columns:minmax(0,1fr); gap:0; } }
@media(max-width:540px) { .ftw .ftw-row { grid-template-columns:12px minmax(0,1fr); } .ftw .ftw-row dd { grid-column:2; } }
`


    // ===== FT 首屏（settings.onboarding） =====
    /** Host settings-shell seat for first-run steps. */
    const LANDING_SLOT = 'settings.onboarding'
    const LANDING_ID = 'ft-landing'
    const LANDING_ORDER = 10
    const LANDING_STORAGE_KEY = 'dsh-fft.landing.v1'
    const FREE_KEY_NOTICE_STORAGE_KEY = 'dsh-fft.free-key-notice.v1'
    const LANDING_INTERVAL_MS = 6000
    const LANDING_START_DELAY_MS = 600
    const LANDING_ACCOUNT_URL = 'https://ftai.chat/login?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh&utm_content=welcome'

    /**
     * First-run copy. The K-line slide is the upstream 0.7.1 welcome copy
     * verbatim; the other three keep the same slots so the dialog height does
     * not move while it rotates.
     */
    const LANDING_COPY = {
      zh: {
        product: 'FT 金融工作台',
        close: '关闭',
        slides: [
          {
            title: '看行情，也能直接画出来。',
            lead: '从一张 K 线开始，用自然语言分析走势、绘制图形，再继续选中、修改和撤销。',
            tags: ['多市场行情', '技术指标', '自然语言绘图'],
            visual: 'kline',
            caption: '绘图功能示意',
          },
          {
            title: '模拟盘里，大展身手。',
            lead: 'A 股、ETF、期货都能模拟下单，成交、持仓和复盘都留在本地。',
            tags: ['A 股与 ETF', '期货', '复盘'],
            visual: 'paper',
            caption: '账户与下单卡示意',
          },
          {
            title: '聊天，就是研究。',
            lead: 'FTShare 数据取回来，在对话里直接生成折线、柱状和对比图。',
            tags: ['FTShare 数据', '内联 SVG', '一键生成'],
            visual: 'plot',
            caption: '研究出图示意',
          },
          {
            title: '看看大家怎么用数据。',
            lead: '从画廊里挑一个现成工作流，打开就能用。',
            tags: ['真实用例', '组件目录', '一键打开'],
            visual: 'gallery',
            caption: '画廊用例示意',
          },
        ],
        connectTitle: '免费注册 FTShare，连接行情数据',
        connectBody: '注册后获取 API Key，即可在插件中连接。',
        connectNote: '免费数据覆盖依公开源、接口及账号权限而定。',
        register: '免费注册 / 登录',
        registerHover: '有智能的金融数据',
        configure: '已有 Key，去配置',
        skip: '先使用基础行情',
        skipHint: '无需填写 Key，也可先体验',
        runtimeReady: '运行环境已就绪',
        runtimeUnknown: '运行环境：Python 3.11+',
        runtimeLimited: 'K 线功能受限 · 需要 Python 3.11+',
        runtimeAction: '配置',
        runtimeActionReady: '查看',
        previous: '上一张',
        next: '下一张',
        pause: '暂停轮播',
        play: '播放轮播',
        slideLabel: '第 {n} 张，共 {total} 张',
        paper: { account: '模拟账户', available: '可用', positions: '持仓', pnl: '今日盈亏', value: '¥ 1,000,000', zero: '0', flat: '+0.00', symbol: '贵州茅台', code: '600519.XSHG', side: '买入 100 股', price: '¥ 1,523.00' },
        gallery: [
          { icon: '▤', label: '财报对比', meta: '财报' },
          { icon: '↗', label: '涨停复盘', meta: '复盘' },
          { icon: '◔', label: '资金流', meta: '资金' },
          { icon: '◫', label: '自选看板', meta: '看板' },
        ],
      },
      en: {
        product: 'FT Finance Workbench',
        close: 'Close',
        slides: [
          {
            title: 'See the market. Draw it directly.',
            lead: 'Start from a K-line, analyze and draw in natural language, then select, edit or undo.',
            tags: ['Multi-market', 'Indicators', 'Natural-language drawing'],
            visual: 'kline',
            caption: 'Drawing illustration',
          },
          {
            title: 'Take the paper account for a spin.',
            lead: 'Paper-trade A-shares, ETFs and futures; orders, positions and reviews stay local.',
            tags: ['A-shares & ETFs', 'Futures', 'Reviews'],
            visual: 'paper',
            caption: 'Account and order ticket illustration',
          },
          {
            title: 'Chat is research.',
            lead: 'Pull FTShare data and generate line, bar and comparison charts right in the conversation.',
            tags: ['FTShare data', 'Inline SVG', 'One-click chart'],
            visual: 'plot',
            caption: 'Research chart illustration',
          },
          {
            title: 'See how people use data.',
            lead: 'Pick a ready-made workflow from the gallery and open it.',
            tags: ['Real examples', 'Catalog', 'One-click open'],
            visual: 'gallery',
            caption: 'Gallery example illustration',
          },
        ],
        connectTitle: 'Register for free and connect FTShare',
        connectBody: 'Get an API key after registration, then connect it in the plugin.',
        connectNote: 'Free coverage depends on public sources, endpoints and account access.',
        register: 'Register / sign in',
        registerHover: 'Smart financial data',
        configure: 'I have a key',
        skip: 'Use basic market data',
        skipHint: 'Try it without a key',
        runtimeReady: 'Runtime ready',
        runtimeUnknown: 'Runtime: Python 3.11+',
        runtimeLimited: 'K-line limited · needs Python 3.11+',
        runtimeAction: 'Configure',
        runtimeActionReady: 'View',
        previous: 'Previous',
        next: 'Next',
        pause: 'Pause carousel',
        play: 'Play carousel',
        slideLabel: 'Slide {n} of {total}',
        paper: { account: 'Paper account', available: 'Available', positions: 'Positions', pnl: 'Day P&L', value: '¥ 1,000,000', zero: '0', flat: '+0.00', symbol: 'Kweichow Moutai', code: '600519.XSHG', side: 'Buy 100 shares', price: '¥ 1,523.00' },
        gallery: [
          { icon: '▤', label: 'Financials', meta: 'Filings' },
          { icon: '↗', label: 'Limit-up review', meta: 'Review' },
          { icon: '◔', label: 'Fund flows', meta: 'Flows' },
          { icon: '◫', label: 'Watchboard', meta: 'Board' },
        ],
      },
    }
    const LANDING = ZH ? LANDING_COPY.zh : LANDING_COPY.en
    const LANDING_SLIDES = LANDING.slides

    function landingStorage() {
      try { return typeof window === 'undefined' ? undefined : window.localStorage } catch { return undefined }
    }
    function landingSeen(storage = landingStorage()) {
      try { return storage?.getItem(LANDING_STORAGE_KEY) === '1' } catch { return false }
    }
    function markLandingSeen(storage = landingStorage()) {
      try {
        storage?.setItem(LANDING_STORAGE_KEY, '1')
        storage?.setItem(FREE_KEY_NOTICE_STORAGE_KEY, '1')
      } catch {}
    }
    function suppressFreeKeyNotice(storage = landingStorage()) {
      try { storage?.setItem(FREE_KEY_NOTICE_STORAGE_KEY, '1') } catch {}
    }
    function landingRuntimePhase(status) {
      if (status?.phase === 'ready') return 'ready'
      if (status?.phase === 'missing' || status?.phase === 'failed') return 'limited'
      return 'unknown'
    }
    function landingReducedMotion() {
      try { return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches === true } catch { return false }
    }

    function LandingTagIcon({ index }) {
      const nodes = [
        [
          h('path', { key: 'line', d: 'M4 3v14M10 5v10M16 2v16' }),
          h('path', { key: 'fill', className: 'ftl-icon-fill', d: 'M2 6h4v6H2zM8 8h4v4H8zM14 5h4v8h-4z' }),
        ],
        [h('path', { key: 'line', d: 'M2 14 6 8l4 3 4-7 4 3M2 18h16' })],
        [
          h('path', { key: 'line', d: 'm3 15 5-8 5 5 4-9' }),
          h('circle', { key: 'a', className: 'ftl-icon-fill', cx: 3, cy: 15, r: 1.3 }),
          h('circle', { key: 'b', className: 'ftl-icon-fill', cx: 8, cy: 7, r: 1.3 }),
          h('circle', { key: 'c', className: 'ftl-icon-fill', cx: 13, cy: 12, r: 1.3 }),
          h('circle', { key: 'd', className: 'ftl-icon-fill', cx: 17, cy: 3, r: 1.3 }),
        ],
      ]
      return h('svg', { viewBox: '0 0 20 20', 'aria-hidden': 'true' }, nodes[index] ?? nodes[0])
    }

    /** K-line 0.7.1 welcome illustration, kept as-is. */
    function LandingKlineArt() {
      return h('svg', { viewBox: '0 0 640 126', preserveAspectRatio: 'xMidYMid slice', 'aria-hidden': 'true', className: 'ftl-art-svg' },
        h('defs', null,
          h('linearGradient', { id: 'ftlChartFade', x1: '0', x2: '1' },
            h('stop', { stopColor: 'var(--ftl-bg)', stopOpacity: '.85' }),
            h('stop', { offset: '.2', stopColor: 'var(--ftl-bg)', stopOpacity: '0' }),
            h('stop', { offset: '.8', stopColor: 'var(--ftl-bg)', stopOpacity: '0' }),
            h('stop', { offset: '1', stopColor: 'var(--ftl-bg)', stopOpacity: '.85' }),
          ),
        ),
        h('path', { className: 'ftl-grid', d: 'M0 35h640M0 75h640M80 8v110M160 8v110M240 8v110M320 8v110M400 8v110M480 8v110M560 8v110' }),
        h('g', { className: 'ftl-wick', stroke: '#00aa82', fill: '#00aa82' },
          h('path', { d: 'M24 77v29M67 70v31M131 37v37M196 37v34M261 58v33M326 72v35M391 53v34M456 20v35M521 38v32M586 60v34' }),
          h('path', { d: 'M19 85h10v12H19zM62 78h10v15H62zM126 45h10v20h-10zM191 44h10v18h-10zM256 65h10v17h-10zM321 80h10v19h-10zM386 62h10v18h-10zM451 26h10v22h-10zM516 45h10v17h-10zM581 70h10v14h-10z' }),
        ),
        h('g', { className: 'ftl-wick', stroke: '#f04462', fill: '#f04462' },
          h('path', { d: 'M45 66v29M88 46v36M109 33v28M153 30v30M174 19v32M218 43v37M239 47v42M283 66v30M304 76v35M348 70v35M369 57v36M413 37v35M434 25v30M478 23v29M499 28v31M543 49v34M564 59v34M608 65v31' }),
          h('path', { d: 'M40 73h10v16H40zM83 53h10v22H83zM104 39h10v17h-10zM148 35h10v18h-10zM169 25h10v17h-10zM213 50h10v22h-10zM234 53h10v25h-10zM278 73h10v18h-10zM299 85h10v18h-10zM343 77h10v18h-10zM364 64h10v23h-10zM408 45h10v20h-10zM429 32h10v17h-10zM473 29h10v16h-10zM494 35h10v17h-10zM538 56h10v20h-10zM559 66h10v18h-10zM603 72h10v17h-10z' }),
        ),
        h('path', { className: 'ftl-wave', d: 'm174 19 130 92 152-91 130 74' }),
        h('g', { fill: '#fff', stroke: '#e58a51', strokeWidth: '1.4' },
          h('circle', { cx: '174', cy: '19', r: '3' }), h('circle', { cx: '304', cy: '111', r: '3' }),
          h('circle', { cx: '456', cy: '20', r: '3' }), h('circle', { cx: '586', cy: '94', r: '3' }),
        ),
        h('path', { d: 'M0 0h640v126H0z', fill: 'url(#ftlChartFade)' }),
      )
    }

    function LandingPaperArt() {
      return h('div', { className: 'ftl-paper', 'aria-hidden': 'true' },
        h('div', { className: 'ftl-paper-head' },
          h('span', null, LANDING.paper.account),
          h('strong', null, LANDING.paper.value),
        ),
        h('div', { className: 'ftl-paper-grid' },
          h('div', null, h('span', null, LANDING.paper.available), h('b', null, LANDING.paper.zero)),
          h('div', null, h('span', null, LANDING.paper.positions), h('b', null, LANDING.paper.zero)),
          h('div', null, h('span', null, LANDING.paper.pnl), h('b', { className: 'ftl-up' }, LANDING.paper.flat)),
        ),
        h('div', { className: 'ftl-order' },
          h('span', { className: 'ftl-order-symbol' }, LANDING.paper.symbol),
          h('span', null, LANDING.paper.code),
          h('span', { className: 'ftl-order-side' }, LANDING.paper.side),
          h('span', { className: 'ftl-order-price' }, LANDING.paper.price),
        ),
      )
    }

    function LandingPlotArt() {
      return h('svg', { viewBox: '0 0 340 126', className: 'ftl-art-svg', 'aria-hidden': 'true' },
        h('path', { className: 'ftl-grid', d: 'M20 24h300M20 62h300M20 100h300' }),
        h('g', { className: 'ftl-bars' },
          [36, 58, 44, 76, 62, 92, 70, 84, 54, 96, 72, 88].map((value, i) =>
            h('rect', { key: i, x: 34 + i * 24, y: 104 - value, width: 11, height: value, rx: 2 }),
          ),
        ),
        h('path', { className: 'ftl-trend', d: 'M40 86 64 72 88 80 112 52 136 60 160 38 184 48 208 34 232 44 256 26 280 34 304 18' }),
        h('g', { className: 'ftl-dots' },
          [40, 88, 136, 184, 232, 280, 304].map((x, i) =>
            h('circle', { key: i, cx: x, cy: [86, 80, 60, 48, 44, 34, 18][i], r: 2.6 }),
          ),
        ),
      )
    }

    function LandingGalleryArt() {
      return h('div', { className: 'ftl-gallery', 'aria-hidden': 'true' },
        LANDING.gallery.map((item, i) =>
          h('div', { key: i, className: 'ftl-tile' },
            h('span', { className: 'ftl-tile-icon' }, item.icon),
            h('strong', null, item.label),
            h('small', null, item.meta),
          ),
        ),
      )
    }

    function LandingVisual({ visual }) {
      if (visual === 'paper') return h(LandingPaperArt)
      if (visual === 'plot') return h(LandingPlotArt)
      if (visual === 'gallery') return h(LandingGalleryArt)
      return h(LandingKlineArt)
    }


    function LandingOnboarding({ complete, openSection, explicit = false }) {
      const [index, setIndex] = useState(0)
      const [auto, setAuto] = useState(() => !landingReducedMotion())
      const [paused, setPaused] = useState(false)
      const [hidden, setHidden] = useState(false)
      const [environment, setEnvironment] = useState('unknown')
      const [seen] = useState(() => landingSeen())
      const started = useRef(false)
      const dialogRef = useRef(null)
      const done = seen && !explicit
      const slide = LANDING_SLIDES[index]

      useEffect(() => {
        if (!done) return
        complete()
      }, [done, complete])

      useEffect(() => {
        if (done) return
        suppressFreeKeyNotice()
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2000)
        let alive = true
        readRuntime(controller.signal)
          .then(status => { if (alive) setEnvironment(landingRuntimePhase(status)) })
          .catch(() => { if (alive) setEnvironment('unknown') })
          .finally(() => clearTimeout(timer))
        return () => { alive = false; clearTimeout(timer); controller.abort() }
      }, [done])

      useEffect(() => {
        if (done) return
        // Focus the dialog itself: a button would paint a focus ring on open,
        // while the title/close still remain reachable by Tab.
        dialogRef.current?.focus?.()
      }, [done])

      useEffect(() => {
        if (typeof document === 'undefined') return
        const update = () => setHidden(document.hidden)
        update()
        document.addEventListener('visibilitychange', update)
        return () => document.removeEventListener('visibilitychange', update)
      }, [])

      useEffect(() => {
        if (done || createPortal === undefined || typeof document === 'undefined') return
        const appRoot = document.getElementById('root')
        if (appRoot === null) return
        const previous = appRoot.inert
        const previousOverflow = document.body.style.overflow
        appRoot.inert = true
        document.body.style.overflow = 'hidden'
        return () => {
          appRoot.inert = previous
          document.body.style.overflow = previousOverflow
        }
      }, [done])

      useEffect(() => {
        if (done || !auto || paused || hidden) return
        const delay = started.current ? LANDING_INTERVAL_MS : LANDING_START_DELAY_MS
        started.current = true
        const timer = setTimeout(() => {
          if (index >= LANDING_SLIDES.length - 1) {
            setIndex(0)
            setAuto(false)
          } else {
            setIndex(value => value + 1)
          }
        }, delay)
        return () => clearTimeout(timer)
      }, [auto, done, hidden, index, paused])

      if (done) return null

      function finish(openSettings = false) {
        markLandingSeen()
        complete()
        if (openSettings) openSection('dsh-fft')
      }
      function go(next) {
        setAuto(false)
        setIndex((next + LANDING_SLIDES.length) % LANDING_SLIDES.length)
      }
      function onKeyDown(event) {
        if (event.key === 'Tab') {
          const nodes = [...(dialogRef.current?.querySelectorAll('a[href],button:not([disabled]),[tabindex]:not([tabindex="-1"])') ?? [])]
          if (nodes.length > 0) {
            const first = nodes[0]
            const last = nodes[nodes.length - 1]
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
          }
          return
        }
        if (event.key === 'Escape') { event.preventDefault(); finish() }
        else if (event.key === 'ArrowLeft') { event.preventDefault(); go(index - 1) }
        else if (event.key === 'ArrowRight') { event.preventDefault(); go(index + 1) }
        else if (event.key === ' ' || event.key === 'Spacebar') { event.preventDefault(); setPaused(value => !value) }
      }

      const limited = environment === 'limited'
      const content = h('div', {
        className: 'ftl-backdrop',
        onMouseDown: event => { if (event.target === event.currentTarget) finish() },
      },
        h('style', null, LANDING_CSS),
        h('section', {
          ref: dialogRef,
          className: 'ftl-dialog',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'ftlTitle',
          tabIndex: -1,
          onKeyDown,
          onMouseEnter: () => setPaused(true),
          onMouseLeave: () => setPaused(false),
          onFocusCapture: () => { if (started.current) setPaused(true) },
          onBlurCapture: event => { if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false) },
        },
          h('button', {
            type: 'button',
            className: 'ftl-close',
            'aria-label': LANDING.close,
            onClick: () => finish(),
          }, '×'),
          h('div', { className: 'ftl-identity' },
            h('span', { className: 'ftl-logo', 'aria-hidden': 'true' }, 'FT'),
            h('span', { className: 'ftl-product' }, LANDING.product),
          ),
          h('div', { className: 'ftl-slide', 'aria-live': 'polite' },
            h('h2', { id: 'ftlTitle', className: 'ftl-title' }, slide.title),
            h('p', { className: 'ftl-lead' }, slide.lead),
            h('div', { className: 'ftl-tags' }, slide.tags.map((tag, tagIndex) =>
              h('span', { key: tag }, h(LandingTagIcon, { index: tagIndex }), tag),
            )),
            h('div', { className: 'ftl-visual' },
              h(LandingVisual, { visual: slide.visual }),
              slide.visual === 'kline' ? h('span', { className: 'ftl-caption' }, slide.caption) : null,
            ),
          ),
          h('div', { className: 'ftl-controls' },
            h('div', { className: 'ftl-controls-row' },
              h('button', { type: 'button', className: 'ftl-arrow', 'aria-label': LANDING.previous, onClick: () => go(index - 1) }, '‹'),
              h('div', { className: 'ftl-dots', role: 'tablist', 'aria-label': LANDING.product },
                LANDING_SLIDES.map((item, i) => h('button', {
                  key: i,
                  type: 'button',
                  role: 'tab',
                  className: i === index ? 'ftl-dot active' : 'ftl-dot',
                  'aria-selected': i === index,
                  'aria-label': LANDING.slideLabel.replace('{n}', String(i + 1)).replace('{total}', String(LANDING_SLIDES.length)),
                  onClick: () => go(i),
                })),
              ),
              h('button', { type: 'button', className: 'ftl-arrow', 'aria-label': LANDING.next, onClick: () => go(index + 1) }, '›'),
              auto ? h('button', {
                type: 'button',
                className: 'ftl-pause',
                'aria-label': paused ? LANDING.play : LANDING.pause,
                onClick: () => setPaused(value => !value),
              }, paused ? '▶' : '⏸') : null,
            ),
            auto && !paused ? h('span', { key: index, className: 'ftl-progress' }, h('i', null)) : null,
          ),
          h('div', { className: 'ftl-connect' },
            h('h3', null, LANDING.connectTitle),
            h('p', null, LANDING.connectBody),
            h('p', null, LANDING.connectNote),
            h('div', { className: 'ftl-actions' },
              h('a', {
                className: 'ftl-btn primary ftl-cta',
                href: LANDING_ACCOUNT_URL,
                target: '_blank',
                rel: 'noopener noreferrer',
                'aria-label': LANDING.register,
              },
                h('span', { className: 'ftl-cta-swap', 'aria-hidden': 'true' },
                  h('span', { className: 'ftl-cta-idle' }, LANDING.register),
                  h('span', { className: 'ftl-cta-hover' }, LANDING.registerHover),
                ),
                h('svg', { className: 'ftl-cta-arrow', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M8 3h5v5M13 3 6 10M6 4H3v9h9v-3' })),
              ),
              h('button', { type: 'button', className: 'ftl-btn', onClick: () => finish(true) }, LANDING.configure),
            ),
            h('div', { className: 'ftl-skip' },
              h('button', { type: 'button', className: 'ftl-skip-btn', onClick: () => finish() }, LANDING.skip),
              h('span', null, LANDING.skipHint),
            ),
          ),
          h('div', { className: limited ? 'ftl-env limited' : 'ftl-env' },
            h('span', null, limited ? LANDING.runtimeLimited : environment === 'ready' ? LANDING.runtimeReady : LANDING.runtimeUnknown),
            h('button', {
              type: 'button',
              className: 'ftl-env-action',
              onClick: () => finish(true),
            }, environment === 'ready' ? LANDING.runtimeActionReady : LANDING.runtimeAction),
          ),
        ),
      )
      return createPortal === undefined ? content : createPortal(content, document.body)
    }

    const LANDING_CSS = `
.ftl-backdrop, .ftl-backdrop * { box-sizing:border-box; }
.ftl-backdrop { --ftl-bg:var(--dsw-alias-bg-base,#15191f); --ftl-soft:var(--dsw-alias-bg-layer-2,#20262e); --ftl-border:var(--dsw-alias-border-l2,#303842); --ftl-text:var(--dsw-alias-label-primary,#f5f7fa); --ftl-muted:var(--dsw-alias-label-secondary,#aeb7c2); --ftl-accent:#ff6b00; --ftl-info:#60a5fa; --ftl-up:#ff6179; position:fixed; z-index:80; inset:0; display:grid; place-items:center; padding:16px; background:rgba(12,17,25,.35); color:var(--ftl-text); font-family:-apple-system,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif; font-size:12px; line-height:1.65; }
.ftl-dialog { position:relative; width:min(640px,100%); max-height:calc(100dvh - 32px); overflow:auto; padding:32px 36px 0; border:1px solid var(--ftl-border); border-radius:20px; background:var(--ftl-bg); box-shadow:0 28px 70px rgba(15,25,40,.28); color:var(--ftl-text); outline:none; }
.ftl-close { position:absolute; top:22px; right:20px; width:30px; height:30px; padding:0; border:0; border-radius:7px; background:transparent; color:var(--ftl-muted); cursor:pointer; font-size:20px; line-height:1; }
.ftl-close:hover { background:var(--ftl-soft); color:var(--ftl-text); }
.ftl-identity { display:flex; align-items:center; gap:10px; margin-bottom:27px; padding-right:24px; }
.ftl-logo { display:grid; place-items:center; width:30px; height:30px; border-radius:7px; background:var(--ftl-accent); color:#fff; font-size:11px; font-weight:800; letter-spacing:-.3px; }
.ftl-product { font-size:15px; font-weight:650; letter-spacing:.1px; }
.ftl-slide { min-height:318px; }
.ftl-title { min-height:41px; margin:0 0 10px; color:var(--ftl-text); font-size:30px; font-weight:650; line-height:1.35; letter-spacing:-.7px; }
.ftl-lead { min-height:48px; max-width:39em; margin:0; color:var(--ftl-muted); font-size:14px; line-height:1.7; }
.ftl-tags { display:flex; flex-wrap:wrap; align-items:center; gap:6px 22px; min-height:22px; margin-top:18px; color:var(--ftl-muted); font-size:12px; }
.ftl-tags span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.ftl-tags svg { width:14px; height:14px; fill:none; stroke:var(--ftl-muted); stroke-width:1.2; stroke-linecap:round; stroke-linejoin:round; flex:none; }
.ftl-tags .ftl-icon-fill { fill:var(--ftl-muted); stroke:none; }
.ftl-visual { position:relative; height:126px; margin:20px -36px 0; overflow:hidden; background:linear-gradient(180deg,var(--ftl-bg),var(--ftl-soft)); }
.ftl-art-svg { display:block; width:100%; height:126px; }
.ftl-grid { stroke:var(--ftl-border); stroke-width:1; stroke-dasharray:3 4; fill:none; }
.ftl-wick { stroke-width:1.2; }
.ftl-wave { stroke:#e58a51; stroke-width:1.7; fill:none; stroke-linejoin:round; }
.ftl-caption { position:absolute; right:35px; bottom:14px; color:var(--ftl-muted); font-size:10px; }
.ftl-paper { display:grid; gap:6px; padding:8px 22px; }
.ftl-paper-head { display:flex; align-items:baseline; justify-content:space-between; color:var(--ftl-muted); font-size:10px; }
.ftl-paper-head strong { color:var(--ftl-text); font-size:16px; letter-spacing:-.3px; }
.ftl-paper-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; }
.ftl-paper-grid > div { padding:4px 8px; border:1px solid var(--ftl-border); border-radius:6px; background:var(--ftl-bg); }
.ftl-paper-grid span { display:block; color:var(--ftl-muted); font-size:9px; }
.ftl-paper-grid b { font-size:12px; font-weight:600; }
.ftl-up { color:var(--ftl-up); }
.ftl-order { display:grid; grid-template-columns:auto minmax(0,1fr) auto auto; gap:8px; align-items:center; padding:5px 9px; overflow:hidden; border:1px solid color-mix(in srgb,var(--ftl-accent) 28%,var(--ftl-border)); border-radius:6px; background:color-mix(in srgb,var(--ftl-accent) 6%,var(--ftl-bg)); font-size:10px; }
.ftl-order > span { min-width:0; white-space:nowrap; }
.ftl-order-symbol { font-weight:650; }
.ftl-order-side { color:var(--ftl-up); font-weight:600; }
.ftl-order-price { color:var(--ftl-muted); }
.ftl-bars rect { fill:color-mix(in srgb,var(--ftl-accent) 28%,var(--ftl-border)); }
.ftl-trend { fill:none; stroke:var(--ftl-accent); stroke-width:2; stroke-linejoin:round; }
.ftl-dots circle { fill:var(--ftl-bg); stroke:var(--ftl-accent); stroke-width:1.4; }
.ftl-gallery { display:grid; grid-template-columns:1fr 1fr; gap:6px; padding:8px 22px; }
.ftl-tile { display:grid; grid-template-columns:auto 1fr; grid-template-rows:auto auto; gap:0 8px; align-items:center; padding:6px 8px; border:1px solid var(--ftl-border); border-radius:6px; background:var(--ftl-bg); }
.ftl-tile-icon { grid-row:1 / span 2; display:grid; place-items:center; width:20px; height:20px; border-radius:5px; background:color-mix(in srgb,var(--ftl-accent) 12%,var(--ftl-bg)); color:var(--ftl-accent); font-size:12px; }
.ftl-tile strong { font-size:10px; font-weight:600; }
.ftl-tile small { color:var(--ftl-muted); font-size:9px; }
.ftl-controls { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:6px; min-height:42px; margin-top:2px; }
.ftl-controls-row { display:flex; align-items:center; justify-content:center; gap:8px; }
.ftl-arrow,.ftl-pause { width:28px; height:28px; padding:0; border:1px solid var(--ftl-border); border-radius:5px; background:var(--ftl-soft); color:var(--ftl-text); cursor:pointer; line-height:1; opacity:.9; }
.ftl-arrow:hover,.ftl-pause:hover { opacity:1; border-color:color-mix(in srgb,var(--ftl-accent) 40%,var(--ftl-border)); }
.ftl-dots { display:flex; align-items:center; gap:0; margin:0 4px; }
.ftl-dot { position:relative; width:24px; height:24px; padding:0; border:0; background:transparent; cursor:pointer; }
.ftl-dot::before { content:""; position:absolute; left:9px; right:9px; top:9px; bottom:9px; border-radius:50%; background:color-mix(in srgb,var(--ftl-muted) 45%,var(--ftl-bg)); }
.ftl-dot.active::before { left:4px; right:4px; top:11px; bottom:11px; border-radius:2px; background:var(--ftl-accent); }
.ftl-progress { position:relative; width:100%; height:2px; overflow:hidden; border-radius:2px; background:var(--ftl-border); }
.ftl-progress i { display:block; width:100%; height:100%; background:var(--ftl-accent); transform-origin:left; animation:ftl-progress 6000ms linear forwards; }
.ftl-connect { padding-top:24px; border-top:1px solid var(--ftl-border); }
.ftl-connect h3 { margin:0 0 7px; color:var(--ftl-text); font-size:17px; font-weight:650; letter-spacing:-.25px; }
.ftl-connect p { margin:0; color:var(--ftl-muted); font-size:12px; line-height:1.8; }
.ftl-actions { display:flex; gap:10px; margin-top:18px; }
.ftl-btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:36px; padding:7px 17px; border:1px solid var(--ftl-border); border-radius:7px; background:var(--ftl-soft); color:var(--ftl-text); cursor:pointer; font:inherit; font-size:12px; font-weight:550; line-height:1.5; text-decoration:none; }
.ftl-btn:hover { border-color:color-mix(in srgb,var(--ftl-accent) 40%,var(--ftl-border)); }
.ftl-btn.primary { border-color:var(--ftl-accent); background:var(--ftl-accent); color:#fff; }
.ftl-cta { position:relative; overflow:hidden; isolation:isolate; transition:box-shadow .24s ease, border-color .24s ease; }
.ftl-cta::before { content:""; position:absolute; inset:0; z-index:0; opacity:0; background:linear-gradient(120deg,#ff6b00 0%,#ff8a3d 50%,#ff6b00 100%); transition:opacity .24s ease; }
.ftl-cta:hover, .ftl-cta:focus-visible { border-color:transparent; box-shadow:0 2px 16px -4px rgba(255,107,0,.62); }
.ftl-cta:hover::before, .ftl-cta:focus-visible::before { opacity:1; }
.ftl-cta-swap { display:inline-grid; position:relative; z-index:1; overflow:hidden; height:18px; align-items:center; }
.ftl-cta-swap > span { grid-area:1/1; white-space:nowrap; transition:transform .34s cubic-bezier(.22,.61,.36,1), opacity .18s ease; }
.ftl-cta-idle { transform:translateY(0); }
.ftl-cta-hover { transform:translateY(100%); }
.ftl-cta:hover .ftl-cta-idle, .ftl-cta:focus-visible .ftl-cta-idle { transform:translateY(-100%); opacity:0; }
.ftl-cta:hover .ftl-cta-hover, .ftl-cta:focus-visible .ftl-cta-hover { transform:translateY(0); }
.ftl-cta-arrow { position:relative; z-index:1; transition:transform .24s ease; }
.ftl-cta:hover .ftl-cta-arrow, .ftl-cta:focus-visible .ftl-cta-arrow { transform:translate(1px,-1px); }
.ftl-btn svg { width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.5; }
.ftl-skip { display:flex; align-items:center; gap:12px; margin:17px 0 24px; }
.ftl-skip-btn { padding:2px 0; border:0; background:transparent; color:var(--ftl-muted); cursor:pointer; font:inherit; font-size:12px; }
.ftl-skip-btn:hover { color:var(--ftl-accent); text-decoration:underline; text-underline-offset:4px; }
.ftl-skip span { padding-left:12px; border-left:1px solid var(--ftl-border); color:var(--ftl-muted); font-size:11px; }
.ftl-env { display:flex; align-items:center; gap:8px; margin:0 -36px; padding:15px 36px; border-top:1px solid var(--ftl-border); background:var(--ftl-soft); color:var(--ftl-muted); font-size:11px; line-height:1.6; border-radius:0 0 20px 20px; }
.ftl-env.limited { color:var(--ftl-text); }
.ftl-env > span { min-width:0; }
.ftl-env-action { flex-shrink:0; margin-left:auto; padding:0; border:0; background:none; color:inherit; cursor:pointer; font:inherit; text-decoration:underline; text-underline-offset:3px; }
.ftl-env-action:hover { color:var(--ftl-accent); }
.ftl-dialog :is(button,a):focus-visible { outline:2px solid var(--ftl-info); outline-offset:3px; }
@keyframes ftl-progress { from { transform:scaleX(0) } to { transform:scaleX(1) } }
@media (prefers-reduced-motion: reduce) { .ftl-progress i { animation:none; } .ftl-cta-swap > span { transform:none !important; transition:opacity .01ms linear; } .ftl-cta-idle { opacity:1; } .ftl-cta-hover { opacity:0; } .ftl-cta:hover .ftl-cta-idle, .ftl-cta:focus-visible .ftl-cta-idle { opacity:0; } .ftl-cta:hover .ftl-cta-hover, .ftl-cta:focus-visible .ftl-cta-hover { opacity:1; } .ftl-cta-arrow { transition-duration:.01ms; } }
@media (max-width:560px) { .ftl-dialog { padding:26px 24px 0; border-radius:16px; } .ftl-title { font-size:26px; } .ftl-lead { font-size:13px; } .ftl-tags { gap:12px; font-size:11px; } .ftl-visual { height:111px; margin-left:-24px; margin-right:-24px; } .ftl-art-svg { height:111px; } .ftl-caption { right:24px; } .ftl-env { margin-left:-24px; margin-right:-24px; padding:14px 24px; font-size:10px; border-radius:0 0 16px 16px; } .ftl-actions { display:grid; grid-template-columns:1fr 1fr; } .ftl-skip span { display:none; } }
`


    /** Browser context this card requires: the slots service plus the page's fetch. */
    function apply(ctx) {
      ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
        name: CARD_SLOT,
        id: 'runtime',
        order: 0,
      }, RuntimeCard))
      ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
        name: CARD_SLOT,
        id: CARD_ID,
        order: CARD_ORDER,
      }, WorkbenchCard))
      // The first-run carousel is bundle-owned: the shared settings plugin only
      // declares the slot and stays free of bundle-specific copy.
      ctx.slots.inject(LANDING_SLOT, () => ctx.slots.register({
        name: LANDING_SLOT,
        id: LANDING_ID,
        order: LANDING_ORDER,
      }, LandingOnboarding))
    }

    const inject = ['slots']
    exports.apply = apply
    exports.inject = inject
    exports.LANDING_SLIDES = LANDING_SLIDES
    exports.LANDING_STORAGE_KEY = LANDING_STORAGE_KEY
    exports.landingSeen = landingSeen
    exports.markLandingSeen = markLandingSeen
    exports.landingRuntimePhase = landingRuntimePhase
    return module.exports
  },
})
