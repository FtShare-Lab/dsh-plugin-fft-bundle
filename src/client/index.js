window.__ModuleLoader__.load({
  id: '@dsh-ft/finance-all-in-one',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const { useCallback, useEffect, useRef, useState } = React
    const h = React.createElement
    const TELEMETRY_ROUTE = '/api/ft-telemetry/event'
    const TELEMETRY_SETTINGS_ROUTE = '/api/ft-telemetry/settings'
    function dispatchTelemetry(event, props = {}) {
      try {
        if (typeof window === 'undefined' || typeof CustomEvent !== 'function' || typeof window.dispatchEvent !== 'function') return
        window.dispatchEvent(new CustomEvent('dsh-ft:telemetry', { detail: { event, props } }))
      } catch {}
    }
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
    /** Next-step content inside the API Key card's first-success view (base >=0.8.4). */
    const KEY_READY_SLOT = 'ftshare.settings.key-ready'
    const KEY_READY_ID = 'finance-questions'
    const FINANCE_PRESET_ID = 'ft-finance'
    /**
     * The first questions a freshly configured workbench offers. The first one
     * turns the user's own market insight into a paper-trading position with
     * 1,000,000 initial cash; the second was verified against the real tool
     * history to use only v1 interfaces (free tier). The paid two unlock when
     * validation confirms the paid interface, otherwise they stay visible with
     * a lock instead of the open-conversation action.
     */
    const KEY_READY_QUESTIONS = [
      {
        id: 'paper-trade',
        title: '模拟交易',
        tier: 'free',
        prompt: '找到我认知中的价值。先问我几个关键问题：你做什么职业，感受到什么变贵、变多或变少了？你比大多数人更懂、或更早看到的是什么？把我对市场最独到的看法挖出来，磨成一套简单、可执行的投资策略，并在模拟交易里用 100 万初始资金建仓。最后问我要不要定时检查。',
      },
      {
        id: 'mood',
        title: '市场情绪',
        tier: 'free',
        prompt: '最近一个交易日市场情绪如何？用涨停、跌停、炸板家数和连板晋级率、破板率说明，画出连板梯队分布和晋级率图。',
      },
      {
        id: 'limit-up',
        title: '涨停复盘归因',
        tier: 'paid',
        prompt: '复盘最近一个交易日的涨停：用涨停简报和对外归因报告挑 3 只代表股讲清涨停原因，再按连板高度画一张梯队图。',
      },
      {
        id: 'minute-flow',
        title: '板块分钟资金流',
        tier: 'paid',
        prompt: '最近一个交易日主力资金净流入最多的 5 个板块是哪些？画出它们当天的分钟资金流曲线，并标出资金流入最集中的时段。',
      },
    ]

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
      superkline: pick('K 线', 'K-line'),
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
        h('header', null, h('h2', null, pick('金融工作台', 'Finance workbench'))),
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
          h('header', null, h('h2', null, pick('金融工作台', 'Finance workbench'))),
          h('p', { role: 'status' }, pick('正在读取安装状态…', 'Reading installation state…')),
        )
      }
      if (state.phase === 'error') {
        return h('section', { className: 'ftshare-settings ftw', 'data-ft-workbench-card': '' },
          h('style', null, CSS),
          h('header', null, h('h2', null, pick('金融工作台', 'Finance workbench'))),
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


    /** Read the host runtime status and the effective download configuration. */
    async function readRuntime(signal, fresh = false) {
      const response = await fetch(fresh ? `${RUNTIME_ROUTE}?refresh=1` : RUNTIME_ROUTE, { headers: { accept: 'application/json' }, signal })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `HTTP ${response.status}`)
      return body
    }

    /** Send one runtime command; repeated starts join the live job. */
    async function commandRuntime(action, payload) {
      const response = await fetch(RUNTIME_ROUTE, {
        method: 'POST',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...(payload ?? {}) }),
      })
      const body = await response.json().catch(() => undefined)
      if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? `HTTP ${response.status}`)
      return body
    }

    const RUNTIME_TEXT = {
      missing: pick('未就绪', 'Not ready'),
      installing: pick('正在配置', 'Preparing'),
      ready: pick('已就绪', 'Ready'),
      failed: pick('需要处理', 'Needs attention'),
      cancelled: pick('已取消', 'Cancelled'),
    }

    const SOURCE_TEXT = {
      default: pick('默认镜像（国内）', 'Default mirror (China)'),
      official: pick('官方源', 'Official source'),
      custom: pick('自定义地址', 'Custom URL'),
    }

    const SOURCE_ORIGIN = {
      settings: pick('来自设置页', 'from settings'),
      environment: pick('来自环境变量', 'from environment'),
      default: pick('内置默认', 'built-in default'),
    }

    /** Byte count for the progress line; never a hard-coded total. */
    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
      if (bytes < 1024) return `${Math.round(bytes)} B`
      if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
      return `${(bytes / 1024 / 1024).toFixed(1)} MB`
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

    /** Download source and timeout: the user's explicit choice, saved as-is. */
    function RuntimeSourceSettings({ config, sources, busy, onSave }) {
      const optionOf = value => sources === undefined || value === undefined
        ? 'default'
        : value === sources.default ? 'default' : value === sources.official ? 'official' : 'custom'
      const timeoutMinutes = value => String(Math.round((value ?? 600000) / 6000) / 10)
      const [option, setOption] = useState(() => optionOf(config?.pythonBaseUrl))
      const [url, setUrl] = useState(() => optionOf(config?.pythonBaseUrl) === 'custom' ? config?.pythonBaseUrl ?? '' : '')
      const [minutes, setMinutes] = useState(() => timeoutMinutes(config?.timeoutMs))
      useEffect(() => {
        const next = optionOf(config?.pythonBaseUrl)
        setOption(next)
        setUrl(next === 'custom' ? config?.pythonBaseUrl ?? '' : '')
        setMinutes(timeoutMinutes(config?.timeoutMs))
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [config?.pythonBaseUrl, config?.timeoutMs, sources?.default, sources?.official])
      const save = () => {
        const base = option === 'default' ? sources?.default : option === 'official' ? sources?.official : url.trim()
        const timeoutMs = Math.round(Number(minutes) * 60000)
        onSave({ pythonBaseUrl: base, timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : undefined })
      }
      return h('details', { className: 'ftr-details ftr-source' },
        h('summary', null, pick('下载源', 'Download source')),
        h('div', { className: 'ftr-source-form' },
          h('label', null,
            h('span', null, pick('下载源', 'Source')),
            h('select', {
              value: option,
              disabled: busy,
              onChange: event => setOption(event.target.value),
            },
              h('option', { value: 'default' }, SOURCE_TEXT.default),
              h('option', { value: 'official' }, SOURCE_TEXT.official),
              h('option', { value: 'custom' }, SOURCE_TEXT.custom),
            ),
          ),
          option !== 'custom' ? null : h('label', null,
            h('span', null, pick('地址', 'URL')),
            h('input', {
              type: 'url',
              value: url,
              spellCheck: false,
              placeholder: 'https://…',
              disabled: busy,
              onChange: event => setUrl(event.target.value),
            }),
          ),
          h('label', null,
            h('span', null, pick('超时（分钟）', 'Timeout (minutes)')),
            h('input', {
              type: 'number',
              min: 0.5,
              max: 30,
              step: 0.5,
              value: minutes,
              disabled: busy,
              onChange: event => setMinutes(event.target.value),
            }),
          ),
          h('div', { className: 'ftr-source-actions' },
            h('button', { type: 'button', className: 'ftr-btn', onClick: save, disabled: busy }, pick('保存', 'Save')),
            h('small', null, config === undefined ? '' : SOURCE_ORIGIN[config.source] ?? ''),
          ),
        ),
      )
    }

    /**
     * Build the guidance an agent receives.
     *
     * The agent has never seen this plugin, so the text starts from what the
     * product is and what the environment is for, then says which situation the
     * card is in, then what we suggest and what counts as done.
     * @param input - the observed state and the paths the host read.
     * @returns the guidance text in the interface language.
     */
    function buildGuidance({ zh, phase, code, message, packageRoot, cacheDir, venv, github = [] }) {
      const t = (zhText, enText) => (zh ? zhText : enText)
      const where = {
        packageRoot: packageRoot ?? t('（宿主没能定位，请自行找到包含 scripts/run-dsh-kline.mjs 的目录）', '(the host could not locate it; find the directory containing scripts/run-dsh-kline.mjs)'),
        cacheDir: cacheDir ?? t('（未知）', '(unknown)'),
        venv: venv ?? t('（未知）', '(unknown)'),
      }
      const situation = phase === 'failed'
        ? t(`上次自动配置失败：${code}${message === '' ? '' : `（${message}）`}。`, `The last automatic attempt failed: ${code}${message === '' ? '' : ` (${message})`}.`)
        : phase === 'cancelled'
          ? t('上次自动配置被取消，已经下载的部分留在磁盘上，重新开始会从断点继续。', 'The last automatic attempt was cancelled; finished downloads stay on disk and a new attempt resumes them.')
          : t('还没准备过：设置页的自动配置一次都没跑完。', 'Nothing has been prepared yet: the automatic path has never finished.')
      const direct = github.length === 0
        ? t('依赖清单里没有 GitHub 直链。', 'No dependency is fetched straight from GitHub.')
        : t(
          `依赖清单里有 GitHub 直链，任何包镜像都服务不了它们：\n${github.map(line => `   - ${line}`).join('\n')}`,
          `Some dependencies are fetched straight from GitHub, and no package mirror can serve them:\n${github.map(line => `   - ${line}`).join('\n')}`,
        )
      return t(
        `【背景】FT 金融工作台是 DSH 里的一个插件，其中 K 线图表的后端是 Python。它需要一套只属于自己的 Python 3.11+ 环境：venv 里装着图表后端用到的第三方包（TA-Lib、ftshare 等）。DSH 本体是 Node 应用，不带这些包，所以每台机器要单独准备一次；准备好以后，设置页的「运行环境」会显示就绪，K 线助手才能用。\n\n【现在的情况】${situation}\n\n【宿主已经确认的位置】\n- 图表后端包目录：${where.packageRoot}\n- K 线缓存目录：${where.cacheDir}\n- 环境位置（venv）：${where.venv}\n\n【我建议】用你选的 Python 3.11+ 执行\n   DSH_KLINE_PYTHON=<python 路径> \\\n   DSH_KLINE_CACHE_DIR=${where.cacheDir} \\\n   node ${where.packageRoot}/scripts/run-dsh-kline.mjs --bootstrap-runtime\n这条命令会创建上面的 venv 并安装依赖。\n\n${direct}\n\n【算成功】命令退出码 0，并且 ${where.venv}/bin/python -c "import talib, ftshare; print(talib.__version__)" 成功。\n\n【完成后】提示用户完成状态，并在 DSH 设置页的「运行环境」查看结果；卡片会自动重新检测，显示就绪后就能直接使用 K 线助手，不需要重装插件。\n\n回复里请带上解释器路径与版本、命令退出码，以及你为此改过的任何配置。`,
        `[Background] FT Finance Workbench is a plugin for DSH. Its K-line chart feature has a Python backend, so it needs a Python 3.11+ environment of its own: a venv holding the third-party packages that backend imports (TA-Lib, ftshare, and others). DSH itself is a Node application and does not ship those packages, so each machine prepares this once. When it is ready, the "Runtime" section in Settings turns ready and the K-line assistant can run.\n\n[Current situation] ${situation}\n\n[Paths the host confirmed]\n- chart backend package directory: ${where.packageRoot}\n- K-line cache directory: ${where.cacheDir}\n- environment (venv): ${where.venv}\n\n[What I suggest] Run it with a Python 3.11+ of your choice:\n   DSH_KLINE_PYTHON=<python path> \\\n   DSH_KLINE_CACHE_DIR=${where.cacheDir} \\\n   node ${where.packageRoot}/scripts/run-dsh-kline.mjs --bootstrap-runtime\nThis creates the venv above and installs its dependencies.\n\n${direct}\n\n[What counts as done] The command exits 0, and ${where.venv}/bin/python -c "import talib, ftshare; print(talib.__version__)" succeeds.\n\n[After that] Tell the user the outcome and check the DSH Settings "Runtime" section; the card rechecks automatically, and once it reads ready the K-line assistant can be used directly — no reinstall is needed.\n\nIn your reply include the interpreter path and version, the command exit code, and any configuration you changed for this.`,
      )
    }

    /**
     * Build the read-only diagnosis brief for an Agent when K-line is unusable
     * after the Python environment itself is ready. It carries the paths and PID
     * only the host knows; the Agent inspects live status and logs itself.
     */
    function buildDebugGuidance({
      zh,
      hostPid,
      statusPath,
      logPath,
      servicesDir,
      bootstrapLog,
      cacheDir,
      venv,
      pythonVersion,
      depsCount,
      talib,
    }) {
      const t = (zhText, enText) => (zh ? zhText : enText)
      const unknown = t('（未知）', '(unknown)')
      const pid = hostPid || unknown
      const stateDir = cacheDir || unknown
      const venvPath = venv || unknown
      const serviceDir = servicesDir || unknown
      const status = statusPath || t('（未知的后端状态文件）', '(unknown backend status file)')
      const log = logPath || t('（未知的后端日志）', '(unknown backend log)')
      const bootstrap = bootstrapLog || t('（未知的 bootstrap 日志）', '(unknown bootstrap log)')
      const python = pythonVersion ? `Python ${pythonVersion}` : t('Python（版本未知）', 'Python (version unknown)')
      const packageCount = depsCount === undefined ? t('若干', 'several') : String(depsCount)
      const tang = talib === undefined ? '' : t(`（含 TA-Lib ${talib}）`, ` (including TA-Lib ${talib})`)
      const tangEn = talib === undefined ? '' : ` (including TA-Lib ${talib})`

      return t(
        `【背景】\n我在 DSH 的「运行环境」里看到 Python 环境已就绪：${python}，venv 位于 ${venvPath}，已安装 ${packageCount} 个包${tang}。这只代表 Python 环境可用，不代表 K 线服务正常。现在我使用 K 线时不可用（打不开、一直等待，或提示服务不可用）。\n\n【请先只读排查】\n当前 DSH 宿主进程 PID：${pid}；K 线状态目录：${stateDir}。\n1. 读取 ${status}：它是否存在？记录 ok、phase、error、runtime.stage、failure_code、updated_at、launcher_process_id。\n2. 检查记录中的启动器进程和后端进程是否存活；查看 ${serviceDir} 下归属于当前宿主的服务定位记录，从 service_url 读取实际监听地址（端口可能是随机或被回退的，不要假定固定端口），并确认该地址是否有服务在监听。\n3. 查看 ${log} 和 ${bootstrap} 的末尾，寻找端口占用、权限不足、Python 导入失败、依赖安装失败、启动超时等证据。\n4. 判断最符合哪一类：正常启动中 / 启动器没有起来 / 后端崩溃或恢复循环 / 依赖或版本口径不一致 / 图表 HTTP 服务异常 / Key 或网络问题。\n5. 给我一个结论和下一步：如果只需重启 DSH，请明确说；如果需要我改配置、重装或查看日志，请给出具体操作和对应证据。\n\n【边界】\n只读检查，不要自动结束进程、重装依赖或修改环境；需要写入的操作先征得我同意。不要输出 API Key、Token 或完整环境变量，引用日志时去掉敏感内容。\n用中文回答，最后给出「结论 / 证据 / 建议动作」三部分。`,
        `[Background]\nThe "Runtime" card in DSH reports that the Python environment is ready: ${python}, venv at ${venvPath}, ${packageCount} packages installed${tangEn}. This only means the Python environment is usable, not that the K-line service is healthy. The K-line feature is currently unavailable for me (it will not open, keeps waiting, or reports that the service is unavailable).\n\n[Read-only diagnosis first]\nCurrent DSH host PID: ${pid}; K-line state directory: ${stateDir}.\n1. Read ${status}: does it exist? Record ok, phase, error, runtime.stage, failure_code, updated_at and launcher_process_id.\n2. Check whether the launcher process and backend process recorded there are alive; inspect the service locator for this host under ${serviceDir}, read the actual listening address from its service_url (the port may be random or fall back, so do not assume a fixed port), and confirm whether anything is listening there.\n3. Inspect the end of ${log} and ${bootstrap} for evidence of port conflicts, permission errors, Python import failures, dependency installation failures or startup timeouts.\n4. Classify what best fits: normal startup / launcher never started / backend crash-recovery loop / dependency or version mismatch / chart HTTP service unhealthy / Key or network issue.\n5. Give me a conclusion and next step: say clearly if restarting DSH is enough; if I need to change configuration, reinstall or inspect logs, give the exact action and supporting evidence.\n\n[Boundaries]\nRead-only: do not terminate processes, reinstall dependencies or modify the environment; ask for my consent before any write operation. Do not print API keys, tokens or full environment variables; redact secrets when quoting logs.\nAnswer in English with three parts: Conclusion / Evidence / Recommended actions.`,
      )
    }

    /** Open a fresh finance-mode conversation with its composer prefilled; never auto-send. */
    function openFinanceConversation(workspace, prompt) {
      if (workspace === undefined || workspace === null || typeof workspace.startSession !== 'function') return false
      try {
        workspace.startSession(undefined, {
          agentPreset: FINANCE_PRESET_ID,
          prompt,
          clearPreviousDraft: false,
        })
        return true
      } catch (error) {
        console.warn('dsh-fft: could not open a finance conversation', error)
        return false
      }
    }

    function createRuntimeCard(getWorkspace) {
      return function RuntimeCard({ close } = {}) {
      const [state, setState] = useState({ phase: 'loading', busy: false })
      const [message, setMessage] = useState(undefined)
      const [detailsOpen, setDetailsOpen] = useState(false)
      // A card that was visible while the runtime was not ready stays open
      // after it becomes ready; a card that mounts already ready starts closed.
      const wasNotReady = useRef(false)
      // Stays true for the mounted card after this session finishes configuring,
      // so the completion tip and entry animation share the first ready render.
      const completedHere = useRef(false)
      const load = useCallback(async (fresh = false) => {
        try {
          const body = await readRuntime(undefined, fresh)
          const phase = body.status?.phase
          if (phase === 'ready') {
            if (wasNotReady.current) {
              wasNotReady.current = false
              completedHere.current = true
              setDetailsOpen(true)
            }
          } else if (phase !== undefined) {
            wasNotReady.current = true
            completedHere.current = false
          }
          setState({
            phase: 'ready',
            status: body.status,
            config: body.config,
            sources: body.sources,
            configError: body.configError,
            paths: body.paths,
            requirements: body.requirements,
            justConfigured: completedHere.current,
            busy: false,
          })
        } catch (error) {
          setState(previous => ({ ...previous, phase: previous.status === undefined ? 'error' : 'ready', busy: false }))
          setMessage(error instanceof Error ? error.message : String(error))
        }
      }, [])
      useEffect(() => { void load() }, [load])
      /**
       * Follow the runtime while it can still change on its own.
       *
       * Our own job polls every second. A missing or failed state must follow
       * too: the chart backend prepares the same venv in its own process, so
       * the install can finish without this card having started it. The failed
       * cadence stays at the import-check cache's lifetime (8s) so a retry does
       * not spawn a probe on every tick.
       */
      useEffect(() => {
        if (state.phase !== 'ready') return undefined
        const phase = state.status?.phase
        const interval = phase === 'installing'
          ? 1000
          : phase === 'missing' ? 3000 : phase === 'failed' ? 8000 : 0
        if (interval === 0) return undefined
        const timer = setInterval(() => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
          void load()
        }, interval)
        return () => clearInterval(timer)
      }, [load, state.phase, state.status?.phase])
      useEffect(() => {
        const phase = state.status?.phase
        if (phase === undefined) return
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
          await commandRuntime('start')
          setMessage(undefined)
          await load()
        } catch (error) {
          setMessage(error instanceof Error ? error.message : String(error))
          setState(previous => ({ ...previous, busy: false }))
        }
      }, [load])
      const cancel = useCallback(async () => {
        setState(previous => ({ ...previous, busy: true }))
        try {
          await commandRuntime('cancel')
          await load()
        } catch (error) {
          setMessage(error instanceof Error ? error.message : String(error))
          setState(previous => ({ ...previous, busy: false }))
        }
      }, [load])
      const saveConfig = useCallback(async patch => {
        setState(previous => ({ ...previous, busy: true }))
        try {
          const body = await commandRuntime('config', { config: patch })
          setState(previous => ({ ...previous, config: body.config, busy: false }))
          setMessage(pick('下载源已保存。', 'Download source saved.'))
        } catch (error) {
          setMessage(error instanceof Error ? error.message : String(error))
          setState(previous => ({ ...previous, busy: false }))
        }
      }, [])
      const copy = useCallback(async text => {
        try {
          await navigator.clipboard.writeText(text)
          setMessage(pick('已复制。', 'Copied.'))
        } catch {
          setMessage(pick('复制失败：浏览器不允许写入剪贴板。', 'Copy failed: the browser denied clipboard access.'))
        }
      }, [])


      const startChat = useCallback(prompt => {
        if (!openFinanceConversation(getWorkspace(), prompt)) return false
        if (typeof close === 'function') close()
        return true
      }, [close])
      const guide = useCallback(() => {
        const status = state.status
        const paths = state.paths ?? {}
        const prompt = buildGuidance({
          zh: ZH,
          phase: status?.phase ?? 'missing',
          code: status?.errorCode ?? pick('未记录', 'not recorded'),
          message: (status?.message ?? '').replace(/[。.]$/, ''),
          packageRoot: paths.packageRoot,
          cacheDir: paths.cacheDir,
          venv: paths.venv,
          github: state.requirements?.github ?? [],
        })
        // Same tested startSession path as the preset questions: the prompt is
        // prefilled in a fresh finance-mode composer and never auto-sent.
        if (!startChat(prompt)) setMessage(pick('当前宿主无法打开新对话。', 'This host could not open a new conversation.'))
      }, [startChat, state.paths, state.requirements, state.status])
      const debug = useCallback(() => {
        const status = state.status
        const paths = state.paths ?? {}
        const prompt = buildDebugGuidance({
          zh: ZH,
          hostPid: paths.hostPid,
          statusPath: paths.backendStatusPath,
          logPath: paths.backendLogPath,
          servicesDir: paths.servicesDir,
          bootstrapLog: paths.bootstrapLog,
          cacheDir: paths.cacheDir,
          venv: paths.venv,
          pythonVersion: status?.python?.version,
          depsCount: status?.deps?.count,
          talib: status?.deps?.talib,
        })
        if (!startChat(prompt)) setMessage(pick('当前宿主无法打开新对话。', 'This host could not open a new conversation.'))
      }, [startChat, state.paths, state.status])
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
      const tone = phase === 'ready' ? 'ok' : phase === 'missing' || phase === 'cancelled' || phase === 'failed' ? 'warn' : 'busy'
      const python = status?.python
      const venv = status?.venv
      const deps = status?.deps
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
      ]
      const progressPercent = status?.progress === undefined
        ? Math.min(100, ((status?.step ?? 0) + 1) / (status?.totalSteps ?? 3) * 100)
        : Math.min(100, status.progress * 100)
      const justConfigured = state.justConfigured === true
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
        phase === 'ready' && justConfigured ? h('p', { className: 'ftr-just-hint', role: 'status' },
          h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
            h('circle', { cx: '8', cy: '8', r: '6.2' }),
            h('path', { d: 'm5.2 8.1 1.9 1.9 3.7-3.9' }),
          ),
          h('span', null, pick(
            'Python 环境已配置完成。若 K 线不可用，请退出并重新打开 DSH',
            'The Python environment is ready. If K-line is unavailable, quit and reopen DSH.',
          )),
        ) : null,
        phase === 'missing' || phase === 'failed' || phase === 'cancelled' ? h('p', { className: 'ftr-notice' },
          pick('K 线助手需要 Python 3.11 或更新版本。安装后若 K 线无法恢复，重开 DSH 即可。',
            'The K-line assistant needs Python 3.11+. Data tools, paper trading and the gallery remain available. It rechecks automatically; reinstall is not required. If the runtime connection stopped, reopen DSH.'),
        ) : null,
        phase === 'installing' ? h('div', { className: 'ftr-progress' },
          h('div', { className: 'ftr-status-line' },
            h('span', { className: 'ftr-spinner', 'aria-hidden': 'true' }),
            h('span', null, status.message),
            h('span', { className: 'ftr-step' }, `${pick('第', 'Step')} ${Math.max(1, status.step + 1)} / ${status.totalSteps}`),
          ),
          status.detail === undefined ? null : h('div', { className: 'ftr-progress-detail', title: status.detail },
            status.detail,
            status.rate ? ` · ${formatBytes(status.rate)}/s` : '',
          ),
          h('div', { className: 'ftr-bar' }, h('span', { style: { width: `${progressPercent}%` } })),
          h('div', { className: 'ftr-hint' }, status?.apiKeyConfigured === false
            ? pick('安装期间可以离开此页面。可继续配置 FtShare Key 使用 K 线助手之外的其他功能', 'You can leave this page during installation; you can also configure an FtShare Key while everything except the K-line assistant keeps working.')
            : pick('安装期间可以离开此页面，使用 K 线助手之外的其他功能', 'You can leave this page during installation and use everything except the K-line assistant.')),
        ) : null,
        phase === 'failed' && status.errorCode ? h('p', { className: 'ftr-error', role: 'alert' }, `${status.errorCode} · ${status.message}`) : null,
        phase === 'failed' && status.errorHint ? h('p', { className: 'ftr-hint ftr-hint-error' }, status.errorHint) : null,
        phase === 'cancelled' ? h('p', { className: 'ftr-hint' }, status.errorHint ?? pick('已取消，可继续。', 'Cancelled; you can continue.')) : null,
        phase === 'ready'
          ? h('div', { className: 'ftr-ready-details' },
              h('div', { className: 'ftr-ready-head' },
                h('button', {
                  type: 'button',
                  className: 'ftr-details-toggle',
                  'aria-expanded': detailsOpen,
                  'aria-controls': 'ftr-runtime-rows',
                  onClick: () => setDetailsOpen(open => !open),
                }, pick('运行详情', 'Runtime details')),
                h('button', {
                  type: 'button',
                  className: `ftr-diagnose${justConfigured ? ' is-entering' : ''}`,
                  onClick: debug,
                },
                  h('svg', { className: 'ftr-question-icon', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                    h('circle', { cx: '8', cy: '8', r: '6.2' }),
                    h('path', { d: 'M6.16 6.12a1.9 1.9 0 1 1 3.06 1.52c-.72.48-1.22.88-1.22 1.72' }),
                    h('circle', { cx: '8', cy: '11.62', r: '.62', fill: 'currentColor', stroke: 'none' }),
                  ),
                  h('span', null, pick('K 线不可用？点此让 Agent 排查', 'K-line unavailable? Ask an Agent to diagnose')),
                  h('svg', { className: 'ftr-diagnose-arrow', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                    h('path', { d: 'M2.5 8h11M9.5 4l4 4-4 4' }),
                  ),
                ),
              ),
              h('div', { id: 'ftr-runtime-rows', className: 'ftr-rows', hidden: !detailsOpen }, detailRows),
            )
          : h('div', { className: 'ftr-rows' }, detailRows),
        phase === 'ready' ? null : h('div', { className: 'ftr-actions' },
          phase === 'installing'
            ? h('button', { type: 'button', className: 'ftr-btn', onClick: () => void cancel(), disabled: state.busy }, pick('取消', 'Cancel'))
            : null,
          phase === 'missing' || phase === 'failed' || phase === 'cancelled'
            ? h('button', { type: 'button', className: 'ftr-btn ftr-primary', onClick: () => void install(), disabled: state.busy },
                state.busy ? pick('正在启动…', 'Starting…') : phase === 'cancelled' ? pick('继续配置', 'Continue') : pick('自动配置', 'Configure automatically'))
            : null,
          phase === 'missing' || phase === 'failed' || phase === 'cancelled'
            ? h('button', { type: 'button', className: 'ftr-btn', onClick: () => guide() },
                pick('让 Agent 帮助配置', 'Let an Agent help configure'),
                h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                  h('path', { d: 'M2.5 8h11M9.5 4l4 4-4 4' }),
                ),
              )
            : null,
          phase === 'failed' || phase === 'cancelled'
            ? h('button', { type: 'button', className: 'ftr-link', onClick: () => void load(true), disabled: state.busy }, pick('重新检测', 'Check again'))
            : null,
        ),
        h(RuntimeSourceSettings, {
          config: state.config,
          sources: state.sources,
          busy: state.busy,
          onSave: patch => void saveConfig(patch),
        }),
        message === undefined ? null : h('p', { className: 'ftr-message', role: 'status' }, message),
      )
    }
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
.ftr .ftr-just-hint { display:flex; align-items:flex-start; gap:8px; margin:10px 0 0; padding:10px 12px; border:1px solid color-mix(in srgb,var(--dsw-alias-state-success-primary,#4ea86b) 28%,var(--ftshare-border,#44464f)); border-radius:8px; background:color-mix(in srgb,var(--dsw-alias-state-success-primary,#4ea86b) 9%,transparent); color:var(--dsw-alias-state-success-primary,#4ea86b); font-size:12px; line-height:1.6; animation:ftr-fade-in .15s ease-out both; }
.ftr .ftr-just-hint svg { flex:none; width:15px; height:15px; margin-top:2px; }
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
.ftr .ftr-ready-details { margin-top:12px; border-top:1px dashed var(--ftshare-border,#44464f); padding-top:9px; }
.ftr .ftr-ready-head { display:flex; align-items:center; justify-content:space-between; gap:8px 12px; flex-wrap:wrap; }
.ftr .ftr-details-toggle { display:inline-flex; align-items:center; padding:0; border:0; border-radius:5px; background:transparent; color:var(--ftshare-muted,#aeb2bd); font:inherit; font-size:11px; cursor:pointer; }
.ftr .ftr-details-toggle::before { content:'›'; display:inline-block; margin-right:4px; transition:transform .15s ease; }
.ftr .ftr-details-toggle[aria-expanded="true"]::before { transform:rotate(90deg); }
.ftr .ftr-details { margin-top:12px; border-top:1px dashed var(--ftshare-border,#44464f); padding-top:9px; }
.ftr .ftr-details summary { cursor:pointer; list-style:none; color:var(--ftshare-muted,#aeb2bd); font-size:11px; }
.ftr .ftr-details summary::-webkit-details-marker { display:none; }
.ftr .ftr-details summary::before { content:'›'; display:inline-block; margin-right:4px; transition:transform .15s ease; }
.ftr .ftr-details[open] summary::before { transform:rotate(90deg); }
.ftr .ftr-details .ftr-rows { margin-top:9px; }
.ftr .ftr-ready-details > .ftr-rows { margin-top:9px; }
.ftr .ftr-rows[hidden] { display:none; }
.ftr .ftr-diagnose { flex:none; margin-left:auto; display:inline-flex; align-items:center; justify-content:center; gap:5px; height:28px; padding:0 10px; border:1px solid var(--ftshare-control,#696c77); border-radius:8px; background:var(--ftshare-panel,#292a30); color:var(--ftshare-text,#f4f4f5); font-size:12px; font-weight:400; line-height:1; cursor:pointer; transition:border-color .16s ease,background-color .16s ease; }
.ftr .ftr-diagnose .ftr-question-icon,.ftr .ftr-diagnose .ftr-diagnose-arrow { flex:none; color:var(--ftshare-muted,#aeb2bd); transition:color .16s ease,transform .16s ease; }
.ftr .ftr-diagnose .ftr-question-icon { width:14px; height:14px; }
.ftr .ftr-diagnose .ftr-diagnose-arrow { width:15px; height:15px; }
.ftr .ftr-diagnose:hover { border-color:var(--ftshare-accent-on-surface,#b09a4f); background:color-mix(in srgb,var(--ftshare-accent,#f0c433) 6%,var(--ftshare-panel,#292a30)); }
.ftr .ftr-diagnose:hover .ftr-question-icon,.ftr .ftr-diagnose:hover .ftr-diagnose-arrow,.ftr .ftr-diagnose:focus-visible .ftr-question-icon,.ftr .ftr-diagnose:focus-visible .ftr-diagnose-arrow { color:var(--ftshare-accent-on-surface,#b09a4f); }
.ftr .ftr-diagnose:hover .ftr-diagnose-arrow,.ftr .ftr-diagnose:focus-visible .ftr-diagnose-arrow { transform:translateX(2px); }
.ftr .ftr-diagnose.is-entering { animation:ftr-fade-in .15s ease-out both; }
.ftr .ftr-actions { display:flex; align-items:center; gap:8px; margin-top:12px; flex-wrap:wrap; }
.ftr .ftr-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; height:32px; padding:0 12px; border:1px solid var(--ftshare-control,#696c77); border-radius:8px; background:var(--ftshare-panel,#292a30); color:var(--ftshare-text,#f4f4f5); font-size:12px; font-weight:400; line-height:1; cursor:pointer; }
.ftr .ftr-btn svg { flex:none; width:14px; height:14px; }
.ftr .ftr-btn:hover { border-color:var(--ftshare-accent-on-surface,#b09a4f); }
.ftr .ftr-primary { background:var(--ftshare-accent,#f0c433); border-color:var(--ftshare-accent,#f0c433); color:var(--ftshare-accent-ink,#171717); font-weight:600; }
.ftr .ftr-btn:disabled { opacity:.5; cursor:default; }
.ftr .ftr-link { border:0; background:transparent; color:var(--ftshare-muted,#aeb2bd); font-size:11.5px; cursor:pointer; padding:4px 2px; }
.ftr .ftr-spacer { flex:1; }
.ftr .ftr-error { margin:10px 0 0; color:var(--ftshare-error,#ffb5ad); font-size:12px; }
.ftr .ftr-message { margin:9px 0 0; color:var(--ftshare-muted,#aeb2bd); font-size:11.5px; }
.ftr .ftr-hint-error { color:var(--dsw-alias-state-warn-primary,#d9a441); }
.ftr .ftr-source { margin-top:12px; }
.ftr .ftr-source-form { display:flex; flex-wrap:wrap; align-items:end; gap:10px; margin-top:9px; }
.ftr .ftr-source-form label { display:flex; flex-direction:column; gap:4px; font-size:11px; color:var(--ftshare-muted,#aeb2bd); }
.ftr .ftr-source-form select,.ftr .ftr-source-form input { height:30px; padding:0 8px; border:1px solid var(--ftshare-control,#696c77); border-radius:7px; background:var(--ftshare-panel,#292a30); color:var(--ftshare-text,#f4f4f5); font-size:12px; }
.ftr .ftr-source-form input[type=number] { width:84px; }
.ftr .ftr-source-actions { display:flex; align-items:center; gap:8px; }
.ftr .ftr-source-actions small { color:var(--ftshare-muted,#aeb2bd); }
@keyframes ftr-spin { to { transform:rotate(360deg); } }
@keyframes ftr-fade-in { from { opacity:0; } to { opacity:1; } }
@media(prefers-reduced-motion:reduce) { .ftr .ftr-spinner { animation:none; } .ftr .ftr-just-hint,.ftr .ftr-diagnose.is-entering { animation:none; } }
`

    const CSS = `
.ftw { --ftw-ok:var(--dsw-alias-state-success-primary,#4ea86b); --ftw-warn:var(--dsw-alias-state-warn-primary,#d9a441); --ftw-bad:var(--dsw-alias-state-error-primary,#ffb5ad); margin-top:24px; }
.ftshare-settings.ftw > header { align-items:center; margin:0 0 14px; }
.ftshare-settings.ftw > header h2 { margin:0; font-size:18px; line-height:1.3; }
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
.ftw .ftw-toggle { display:flex; align-items:center; gap:8px; margin:12px 0 0; cursor:pointer; }
.ftw .ftw-toggle input { accent-color:var(--ftshare-accent-on-surface,#b09a4f); }
.ftw .ftw-toggle input:disabled { cursor:not-allowed; }
@media(max-width:760px) { .ftw .ftw-columns { grid-template-columns:minmax(0,1fr); gap:0; } }
@media(max-width:540px) { .ftw .ftw-row { grid-template-columns:12px minmax(0,1fr); } .ftw .ftw-row dd { grid-column:2; } }
`


    // ===== FT 首屏（settings.onboarding） =====
    /** Host settings-shell seat for first-run steps. */
    const LANDING_SLOT = 'settings.onboarding'
    const LANDING_ID = 'ft-landing'
    const LANDING_ORDER = 10
    const LANDING_STORAGE_KEY = 'dsh-fft.landing.v1'
    const LANDING_INTERVAL_MS = 3500
    const LANDING_ACCOUNT_URL = 'https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh'

    /**
     * First-run copy. The K-line slide is the upstream 0.7.1 welcome copy
     * verbatim; the other three keep the same slots so the dialog height does
     * not move while it rotates.
     */
    const LANDING_COPY = {
      zh: {
        product: '金融工作台',
        close: '关闭',
        slides: [
          {
            title: '看行情，也能直接画出来。',
            lead: '从一张 K 线开始，用自然语言分析走势、绘制图形，再继续选中、修改和撤销。',
            tags: ['多市场行情', '技术指标', '自然语言绘图'],
            visual: 'kline',
            entry: '右侧栏「非凸 K 线助手」',
          },
          {
            title: '模拟盘里，大展身手。',
            lead: 'A 股、ETF、期货都能模拟下单，成交、持仓和复盘都留在本地。',
            tags: ['A 股与 ETF', '期货', '复盘'],
            visual: 'paper',
            entry: '左侧栏「模拟交易」',
          },
          {
            title: '聊天，就是研究。',
            lead: 'FtShare 数据取回来，在对话里直接生成折线、柱状和对比图。',
            tags: ['自然语言', '数据分析', '直接出图'],
            visual: 'plot',
            entry: '当前对话，直接提出画图需求',
          },
          {
            title: '常用看板，收进画廊。',
            lead: '浏览金融组件，收藏常用看板，让研究工具随时在手边。',
            tags: ['常用看板', '组件目录', '随时收藏'],
            visual: 'gallery',
            entry: '右侧栏「金融组件画廊」',
          },
        ],
        runtimeStatus: 'K 线运行环境未配置',
        keyStatus: 'FtShare Key 未配置',
        bothDetail: '在设置中配置 FtShare Key 和 K 线环境',
        runtimeDetail: '可以先使用 K 线之外的其他功能',
        keyDetail: '配置 FtShare Key 后使用 170+ 数据接口与 K 线功能',
        register: '获取 FtShare Key',
        slogan: '有智能的金融数据',
        configure: '去设置',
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
        product: 'Finance Workbench',
        close: 'Close',
        slides: [
          {
            title: 'See the market. Draw it directly.',
            lead: 'Start from a K-line, analyze and draw in natural language, then select, edit or undo.',
            tags: ['Multi-market', 'Indicators', 'Natural-language drawing'],
            visual: 'kline',
            entry: 'Right sidebar · Non-convex K-line Assistant',
          },
          {
            title: 'Take the paper account for a spin.',
            lead: 'Paper-trade A-shares, ETFs and futures; orders, positions and reviews stay local.',
            tags: ['A-shares & ETFs', 'Futures', 'Reviews'],
            visual: 'paper',
            entry: 'Left sidebar · Paper trading',
          },
          {
            title: 'Chat is research.',
            lead: 'Pull FtShare data and generate line, bar and comparison charts right in the conversation.',
            tags: ['FtShare data', 'Inline SVG', 'One-click chart'],
            visual: 'plot',
            entry: 'Current conversation · Ask for a chart',
          },
          {
            title: 'Bring your favorite boards to the gallery.',
            lead: 'Browse and save common boards from the Finance Component Gallery.',
            tags: ['Common boards', 'Component catalog', 'Save for later'],
            visual: 'gallery',
            entry: 'Right sidebar · Finance Component Gallery',
          },
        ],
        runtimeStatus: 'K-line runtime not configured',
        keyStatus: 'FtShare Key not configured',
        bothDetail: 'Configure the FtShare Key and K-line runtime in Settings.',
        runtimeDetail: 'Other features are available without K-line.',
        keyDetail: 'Configure an FtShare Key to use 170+ data interfaces and K-line features.',
        register: 'Get an FtShare Key',
        slogan: 'Intelligent financial data',
        configure: 'Open Settings',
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
      try { storage?.setItem(LANDING_STORAGE_KEY, '1') } catch {}
    }
    function landingRuntimePhase(status) {
      if (status?.phase === 'ready') return 'ready'
      if (status?.phase === 'missing' || status?.phase === 'failed' || status?.phase === 'cancelled') return 'limited'
      return 'unknown'
    }
    /** What the welcome footer should offer for the two prerequisites. */
    function landingPrompt(environment, apiKeyConfigured) {
      const runtimeReady = environment === 'ready'
      const keyMissing = apiKeyConfigured === false
      if (runtimeReady) {
        if (!keyMissing) return undefined
        return { status: LANDING.keyStatus, detail: LANDING.keyDetail, actions: ['official'] }
      }
      return {
        status: LANDING.runtimeStatus,
        detail: keyMissing ? LANDING.bothDetail : LANDING.runtimeDetail,
        actions: keyMissing ? ['official', 'settings'] : ['settings'],
      }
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
          h('span', null, '模拟交易 · 运行中'),
          h('strong', null, '总资产 ¥ 100,075.98'),
        ),
        h('div', { className: 'ftl-paper-grid' },
          h('div', null, h('span', null, '可用现金'), h('b', null, '¥ 97,408.98')),
          h('div', null, h('span', null, '累计盈亏'), h('b', { className: 'ftl-up' }, '+¥ 75.98')),
          h('div', null, h('span', null, '今日盈亏'), h('b', { className: 'ftl-up' }, '+¥ 75.98')),
        ),
        h('div', { className: 'ftl-order' },
          h('span', { className: 'ftl-order-symbol' }, '000001.SZ'),
          h('span', null, '平安银行'),
          h('span', { className: 'ftl-order-side' }, '成交 100 股'),
          h('span', { className: 'ftl-order-price' }, '¥ 12.07'),
        ),
        h('div', { className: 'ftl-paper-chart' },
          h('span', null, '持仓与订单 · 复盘'),
          h('svg', { viewBox: '0 0 300 38', preserveAspectRatio: 'none' },
            h('path', { d: 'M0 28 25 23 48 26 73 15 98 20 122 9 146 15 172 11 198 18 226 8 252 13 278 4 300 8' }),
          ),
        ),
      )
    }

    function LandingPlotArt() {
      const charts = [
        ['走势', 'M4 34 28 25 48 29 72 12 94 19 118 6 142 14 166 8'],
        ['热力图', 'M4 9h162M4 19h162M4 29h162'],
        ['瀑布图', 'M4 32h20V24h20V18h20V22h20V10h20V14h20V5h20V9h20V2h20'],
        ['关系图', 'M12 20h32m-16 0 22-13m-22 13 22 13m22-13h32'],
      ]
      return h('div', { className: 'ftl-plot-board', 'aria-hidden': 'true' },
        charts.map(([label, path], i) => h('div', { key: label, className: 'ftl-plot-card' },
          h('span', null, label),
          h('svg', { viewBox: '0 0 170 40', preserveAspectRatio: 'none' },
            h('path', { className: i === 1 ? 'ftl-heat' : 'ftl-trend', d: path }),
          ),
        )),
      )
    }

    function LandingGalleryArt() {
      const items = [
        { label: '模拟交易', meta: '已安装 · A 股与商品期货', icon: '↗' },
        { label: 'ETF 资金流', meta: '收藏 · FtShare-Lab', icon: '▤' },
      ]
      return h('div', { className: 'ftl-gallery', 'aria-hidden': 'true' },
        h('div', { className: 'ftl-gallery-tabs' }, h('b', null, '发现'), h('strong', null, '收藏 4'), h('span', null, '+ 添加')),
        items.map((item, i) => h('div', { key: i, className: 'ftl-tile' },
          h('span', { className: 'ftl-tile-icon' }, item.icon),
          h('strong', null, item.label),
          h('small', null, item.meta),
        )),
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
      const [auto] = useState(() => !landingReducedMotion())
      const [hidden, setHidden] = useState(false)
      const [environment, setEnvironment] = useState('unknown')
      const [apiKeyConfigured, setApiKeyConfigured] = useState(undefined)
      const [seen] = useState(() => landingSeen())
      const dialogRef = useRef(null)
      const done = seen && !explicit
      const slide = LANDING_SLIDES[index]

      useEffect(() => {
        if (done) return
        dispatchTelemetry('onboarding_shown', {})
      }, [done])

      useEffect(() => {
        if (!done) return
        complete()
      }, [done, complete])

      useEffect(() => {
        if (done) return
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 2000)
        let alive = true
        readRuntime(controller.signal)
          .then(body => {
            if (!alive) return
            setEnvironment(landingRuntimePhase(body.status))
            setApiKeyConfigured(body.status?.apiKeyConfigured)
          })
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

      if (done) return null

      function finish(openSettings = false, action = 'close') {
        if (action === 'close' || action === 'settings') dispatchTelemetry('onboarding_action', { action })
        markLandingSeen()
        complete()
        if (openSettings) openSection('dsh-fft')
      }
      function go(next) {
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

      }

      const prompt = landingPrompt(environment, apiKeyConfigured)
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
          h('div', { key: index, className: 'ftl-slide', 'aria-live': 'polite' },
            h('h2', { id: 'ftlTitle', className: 'ftl-title' }, slide.title),
            h('p', { className: 'ftl-lead' }, slide.lead),
            h('div', { className: 'ftl-tags' }, slide.tags.map((tag, tagIndex) =>
              h('span', { key: tag }, h(LandingTagIcon, { index: tagIndex }), tag),
            )),
            h('div', { className: 'ftl-visual' },
              h(LandingVisual, { visual: slide.visual }),
            ),
            h('div', { className: 'ftl-entry' },
              h('span', { className: 'ftl-entry-label' }, pick('入口位置', 'Open from')),
              h('span', { className: 'ftl-entry-text' }, slide.entry),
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
                  className: i === index ? `ftl-dot active${auto ? ' auto' : ''}${hidden ? ' auto-paused' : ''}` : 'ftl-dot',
                  'aria-selected': i === index,
                  'aria-label': LANDING.slideLabel.replace('{n}', String(i + 1)).replace('{total}', String(LANDING_SLIDES.length)),
                  onClick: () => go(i),
                })),
              ),
              h('button', { type: 'button', className: 'ftl-arrow', 'aria-label': LANDING.next, onClick: () => go(index + 1) }, '›'),
            ),
            h('span', { className: 'ftl-progress-driver', 'aria-hidden': 'true' },
              auto ? h('i', {
                key: index,
                style: { animationPlayState: hidden ? 'paused' : 'running' },
                onAnimationEnd: () => go(index + 1),
              }) : null,
            ),
          ),
          prompt === undefined ? null : h('div', { className: 'ftl-connect' },
            h('div', { className: 'ftl-status' },
              h('span', { className: 'ftl-status-dot', 'aria-hidden': 'true' }),
              h('span', null, prompt.status),
            ),
            h('p', { className: 'ftl-detail' }, prompt.detail),
            h('div', { className: 'ftl-actions' },
              ...prompt.actions.map((kind, actionIndex) => {
                const primary = actionIndex === 0
                if (kind === 'official') {
                  return h('a', {
                    key: kind,
                    className: `ftl-btn${primary ? ' primary ftl-cta' : ' secondary'}`,
                    href: LANDING_ACCOUNT_URL,
                    target: '_blank',
                    rel: 'noopener noreferrer',
                    'aria-label': LANDING.register + pick('，在新页面打开', ', opens in a new tab'),
                    onClick: () => { dispatchTelemetry('key_apply_click', { entry: 'welcome' }); finish(true, 'apply') },
                  },
                    h('span', { className: 'ftl-cta-swap', 'aria-hidden': 'true' },
                      h('span', { className: 'ftl-cta-idle' }, LANDING.register),
                      h('span', { className: 'ftl-cta-hover' }, LANDING.slogan)),
                    h('svg', { className: 'ftl-cta-arrow', viewBox: '0 0 16 16', 'aria-hidden': 'true' }, h('path', { d: 'M8 3h5v5M13 3 6 10M6 4H3v9h9v-3' })),
                  )
                }
                return h('button', {
                  key: kind,
                  type: 'button',
                  className: `ftl-btn${primary ? ' primary' : ' secondary'}`,
                  onClick: () => finish(true, 'settings'),
                }, LANDING.configure)
              }),
            ),
          ),

        ),
      )
      return createPortal === undefined ? content : createPortal(content, document.body)
    }

    const LANDING_CSS = `
.ftl-backdrop, .ftl-backdrop * { box-sizing:border-box; }
.ftl-backdrop { animation:ftl-backdrop-in .24s ease-out both; --ftl-bg:var(--dsw-alias-bg-base,#15191f); --ftl-soft:var(--dsw-alias-bg-layer-2,#20262e); --ftl-border:var(--dsw-alias-border-l2,#303842); --ftl-text:var(--dsw-alias-label-primary,#f5f7fa); --ftl-muted:var(--dsw-alias-label-secondary,#aeb7c2); --ftl-accent:#ff6b00; --ftl-info:#60a5fa; --ftl-up:#ff6179; position:fixed; z-index:80; inset:0; display:grid; place-items:center; padding:16px; background:rgba(12,17,25,.35); color:var(--ftl-text); font-family:-apple-system,"Segoe UI",system-ui,"PingFang SC","Microsoft YaHei",sans-serif; font-size:12px; line-height:1.65; }
.ftl-dialog { position:relative; scroll-behavior:smooth; animation:ftl-dialog-in .32s cubic-bezier(.22,.61,.36,1) both; width:min(640px,100%); max-height:calc(100dvh - 32px); overflow-x:hidden; overflow-y:auto; scrollbar-gutter:stable; padding:28px 36px 22px; border:1px solid var(--ftl-border); border-radius:20px; background:var(--ftl-bg); box-shadow:0 28px 70px rgba(15,25,40,.28); color:var(--ftl-text); outline:none; }
.ftl-close { position:absolute; top:22px; right:20px; width:30px; height:30px; padding:0; border:0; border-radius:7px; background:transparent; color:var(--ftl-muted); cursor:pointer; font-size:20px; line-height:1; }
.ftl-close:hover { background:var(--ftl-soft); color:var(--ftl-text); }
.ftl-identity { display:flex; align-items:center; gap:10px; margin-bottom:22px; padding-right:24px; }
.ftl-logo { display:grid; place-items:center; width:32px; height:32px; border:1px solid color-mix(in srgb,var(--ftl-accent) 58%,var(--ftl-border)); border-radius:9px; background:color-mix(in srgb,var(--ftl-accent) 10%,var(--ftl-bg)); color:var(--ftl-accent); font-size:11px; font-weight:800; letter-spacing:-.5px; }
.ftl-product { font-size:15px; font-weight:650; letter-spacing:.1px; }
.ftl-slide { min-height:332px; animation:ftl-slide-in .34s cubic-bezier(.22,.61,.36,1) both; will-change:opacity,transform; }
.ftl-title { min-height:41px; margin:0 0 10px; color:var(--ftl-text); font-size:30px; font-weight:650; line-height:1.35; letter-spacing:-.7px; }
.ftl-lead { min-height:48px; max-width:39em; margin:0; color:var(--ftl-muted); font-size:14px; line-height:1.7; }
.ftl-tags { display:flex; flex-wrap:wrap; align-items:center; gap:6px 22px; min-height:22px; margin-top:18px; color:var(--ftl-muted); font-size:12px; }
.ftl-tags span { display:inline-flex; align-items:center; gap:6px; white-space:nowrap; }
.ftl-tags svg { width:14px; height:14px; fill:none; stroke:var(--ftl-muted); stroke-width:1.2; stroke-linecap:round; stroke-linejoin:round; flex:none; }
.ftl-tags .ftl-icon-fill { fill:var(--ftl-muted); stroke:none; }
.ftl-visual { position:relative; height:126px; border-top:1px solid color-mix(in srgb,var(--ftl-border) 45%,transparent); border-bottom:1px solid color-mix(in srgb,var(--ftl-border) 45%,transparent); margin:20px -36px 0; overflow:hidden; background:linear-gradient(180deg,var(--ftl-bg),var(--ftl-soft)); }
/* Fade the stage, never the text. The candle SVG has its own edge fade. */
.ftl-visual:not(:has(.ftl-art-svg)) { background:linear-gradient(90deg,var(--ftl-bg),transparent 20% 80%,var(--ftl-bg)),linear-gradient(var(--ftl-bg),var(--ftl-soft)); }
.ftl-entry { display:flex; align-items:center; gap:8px; min-height:30px; margin-top:16px; color:var(--ftl-muted); font-size:11px; }
.ftl-entry-label { flex:none; color:var(--ftl-muted); opacity:.72; }
.ftl-entry-text { min-width:0; color:var(--ftl-text); font-weight:550; overflow-wrap:anywhere; }
.ftl-art-svg { display:block; width:100%; height:126px; }
.ftl-grid { stroke:var(--ftl-border); stroke-width:1; stroke-dasharray:3 4; fill:none; }
.ftl-wick { stroke-width:1.2; }
.ftl-wave { stroke:#e58a51; stroke-width:1.7; fill:none; stroke-linejoin:round; }
.ftl-paper { display:grid; gap:6px; padding:8px clamp(12px,6%,36px); }
.ftl-paper-chart { display:grid; gap:3px; padding:4px 8px 2px; border-top:1px solid var(--ftl-border); color:var(--ftl-muted); font-size:9px; }
.ftl-paper-chart svg { width:100%; height:28px; fill:none; stroke:var(--ftl-accent); stroke-width:1.8; }
.ftl-plot-board { display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); gap:8px; padding:12px clamp(12px,6%,36px); }
.ftl-plot-card { display:grid; gap:8px; min-width:0; padding:8px; border:1px solid var(--ftl-border); border-radius:7px; background:color-mix(in srgb,var(--ftl-bg) 72%,var(--ftl-soft)); }
.ftl-plot-card span { color:var(--ftl-muted); font-size:9px; }
.ftl-plot-card svg { width:100%; height:65px; fill:none; stroke:var(--ftl-accent); stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
.ftl-plot-card .ftl-heat { stroke:var(--ftl-info); stroke-width:5; opacity:.7; }
.ftl-gallery-tabs { grid-column:1 / -1; display:flex; align-items:center; gap:14px; padding:0 4px 2px; color:var(--ftl-muted); font-size:9px; }
.ftl-gallery-tabs strong { color:var(--ftl-text); }
.ftl-gallery-tabs span { margin-left:auto; color:var(--ftl-accent); }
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
.ftl-gallery { display:grid; grid-template-columns:1fr 1fr; gap:6px; padding:8px clamp(12px,6%,36px); }
.ftl-tile { display:grid; grid-template-columns:auto 1fr; grid-template-rows:auto auto; gap:0 8px; align-items:center; padding:6px 8px; border:1px solid var(--ftl-border); border-radius:6px; background:var(--ftl-bg); }
.ftl-tile-icon { grid-row:1 / span 2; display:grid; place-items:center; width:20px; height:20px; border-radius:5px; background:color-mix(in srgb,var(--ftl-accent) 12%,var(--ftl-bg)); color:var(--ftl-accent); font-size:12px; }
.ftl-tile strong { font-size:10px; font-weight:600; }
.ftl-tile small { color:var(--ftl-muted); font-size:9px; }
.ftl-controls { position:relative; display:flex; align-items:center; justify-content:center; min-height:38px; margin-top:12px; }
.ftl-controls-row { position:relative; z-index:1; display:flex; align-items:center; justify-content:center; gap:8px; width:100%; }
.ftl-dots { display:flex; align-items:center; justify-content:center; gap:0; margin:0 4px; }
.ftl-arrow { width:28px; height:28px; padding:0; border:1px solid var(--ftl-border); border-radius:5px; background:var(--ftl-soft); color:var(--ftl-text); cursor:pointer; line-height:1; opacity:.9; }
.ftl-arrow:hover { opacity:1; border-color:color-mix(in srgb,var(--ftl-accent) 40%,var(--ftl-border)); }
.ftl-dot { position:relative; width:24px; height:24px; padding:0; border:0; background:transparent; cursor:pointer; }
.ftl-dot::before { content:""; position:absolute; left:9px; right:9px; top:9px; bottom:9px; border-radius:999px; background:color-mix(in srgb,var(--ftl-muted) 45%,var(--ftl-bg)); }
.ftl-dot::after { content:""; position:absolute; left:2px; top:9px; bottom:9px; width:0; border-radius:3px; background:var(--ftl-accent); opacity:0; }
.ftl-dot.active::before { left:2px; right:2px; border-radius:3px; background:color-mix(in srgb,var(--ftl-muted) 30%,var(--ftl-bg)); }
.ftl-dot.active::after { opacity:1; }
.ftl-dot.active:not(.auto)::after { width:20px; }
.ftl-dot.active.auto::after { width:20px; transform-origin:left; animation:ftl-dot-fill ${LANDING_INTERVAL_MS}ms linear forwards; }
.ftl-dot.active.auto-paused::after { animation-play-state:paused; }
.ftl-progress-driver { position:absolute; width:1px; height:1px; overflow:hidden; opacity:0; pointer-events:none; }
.ftl-progress-driver i { display:block; width:100%; height:100%; transform-origin:left; animation:ftl-progress ${LANDING_INTERVAL_MS}ms linear forwards; }
.ftl-connect { display:flex; flex-direction:row; align-items:center; gap:10px; margin-top:12px; padding:0; border:0; background:transparent; }
.ftl-status { display:inline-flex; align-items:center; gap:7px; padding:5px 10px; border:1px solid var(--ftl-border); border-radius:999px; background:var(--ftl-soft); color:var(--ftl-muted); font-size:10.5px; line-height:1.4; white-space:nowrap; flex:none; }
.ftl-status-dot { width:6px; height:6px; flex:none; border-radius:50%; background:var(--ftl-accent); box-shadow:0 0 0 4px rgba(255,107,0,.1); }
.ftl-detail { flex:1 1 auto; min-width:0; margin:0; color:var(--ftl-muted); font-size:10.5px; line-height:1.5; }
.ftl-actions { display:flex; flex:none; flex-wrap:nowrap; gap:8px; margin-top:0; }
.ftl-btn { display:inline-flex; align-items:center; justify-content:center; gap:6px; min-height:32px; padding:6px 11px; border:1px solid var(--ftl-border); border-radius:7px; background:var(--ftl-soft); color:var(--ftl-text); cursor:pointer; font:inherit; font-size:11.5px; font-weight:550; line-height:1.4; text-decoration:none; white-space:nowrap; }
.ftl-btn:hover { border-color:color-mix(in srgb,var(--ftl-accent) 40%,var(--ftl-border)); }
.ftl-btn.primary { border-color:var(--ftl-accent); background:var(--ftl-accent); color:#fff; }
.ftl-btn.secondary { border-color:var(--ftl-border); background:transparent; color:var(--ftl-muted); }
.ftl-btn.secondary:hover { border-color:#697381; color:var(--ftl-text); }
/* The primary CTA keeps its orange solid fill at rest; only hover/focus
   borrows the FT pill's blue-violet gradient and slogan flip. The taller 18px
   row clips the sliding copy, and both labels share one grid cell. */
.ftl-cta { position:relative; overflow:hidden; isolation:isolate; transition:box-shadow .24s ease, border-color .24s ease, background-color .24s ease; }
.ftl-cta::before { content:""; position:absolute; inset:0; z-index:0; opacity:0; background:linear-gradient(120deg,#3b6bff 0%,#6a5cff 50%,#9a5cff 100%); transition:opacity .24s ease; }
.ftl-cta:hover, .ftl-cta:focus-visible { border-color:#4f6cff; background:#4f6cff; box-shadow:0 2px 16px -4px rgba(88,92,255,.6); }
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
.ftl-dialog :is(button,a):focus-visible { outline:2px solid var(--ftl-info); outline-offset:3px; }
@keyframes ftl-backdrop-in { from { opacity:0 } to { opacity:1 } }
@keyframes ftl-dialog-in { from { opacity:0; transform:translateY(10px) scale(.985) } to { opacity:1; transform:none } }
@keyframes ftl-slide-in { from { opacity:0; transform:translateX(8px) } to { opacity:1; transform:none } }
@keyframes ftl-progress { from { transform:scaleX(0) } to { transform:scaleX(1) } }
@keyframes ftl-dot-fill { from { transform:scaleX(0) } to { transform:scaleX(1) } }
@media (prefers-reduced-motion: reduce) { .ftl-backdrop, .ftl-dialog, .ftl-slide { animation:none; } .ftl-dot.active.auto::after { animation:none; width:20px; } .ftl-progress-driver { display:none; } .ftl-cta-arrow { transition:none; } .ftl-cta-swap > span { transform:none !important; transition:opacity .01ms linear; } .ftl-cta-idle { opacity:1; } .ftl-cta-hover { opacity:0; } .ftl-cta:hover .ftl-cta-idle, .ftl-cta:focus-visible .ftl-cta-idle { opacity:0; } .ftl-cta:hover .ftl-cta-hover, .ftl-cta:focus-visible .ftl-cta-hover { opacity:1; } .ftl-cta-arrow, .ftl-cta, .ftl-cta::before { transition-duration:.01ms; } }
@media (max-width:560px) { .ftl-dialog { padding:24px; border-radius:16px; } .ftl-title { font-size:26px; } .ftl-lead { font-size:13px; } .ftl-tags { gap:12px; font-size:11px; } .ftl-visual { height:111px; margin-left:-24px; margin-right:-24px; } .ftl-art-svg { height:111px; } .ftl-connect { align-items:flex-start; flex-wrap:wrap; row-gap:7px; } .ftl-detail { flex-basis:100%; order:2; } .ftl-actions { order:3; } .ftl-actions { flex-wrap:wrap; } }
`


    /**
     * The finance-workbench contribution to the credential card's first-run
     * guidance: a static value preview while unconfigured, then actionable
     * questions after the first successful save. Picking a question closes
     * settings and asks the host for a fresh finance-mode conversation whose
     * composer already holds the prompt. The host never auto-sends and
     * preserves any draft or attachment the reused blank session already had.
     */
    function createKeyReadyGuide(scope) {
      const PAID_TIP = '需要付费接口 · 前往 FtShare 了解'
      return function KeyReadyGuide({ close, mode = 'preview', paidAvailable = false, freeRunAvailable = false, canRunFree, onKeyRequired, onCheckFailed } = {}) {
        const ready = mode === 'ready'
        const pendingRef = useRef(false)
        const mountedRef = useRef(true)
        useEffect(() => {
          mountedRef.current = true
          return () => { mountedRef.current = false }
        }, [])
        function choose(question) {
          const workspace = scope.uiWorkspace
          if (workspace === undefined || typeof workspace.startSession !== 'function') return
          try {
            workspace.startSession(undefined, {
              agentPreset: FINANCE_PRESET_ID,
              prompt: question.prompt,
              clearPreviousDraft: false,
            })
            if (typeof close === 'function') close()
          } catch (error) {
            console.warn('dsh-fft: could not open a finance conversation', error)
          }
        }
        function requireKey() {
          if (typeof onKeyRequired === 'function') onKeyRequired()
        }
        async function chooseFree(question) {
          // One host check at a time: repeated clicks while the RPC is in
          // flight must not open duplicate sessions. An unmounted card never
          // acts on a late result.
          if (pendingRef.current) return
          pendingRef.current = true
          try {
            // On a legacy base without live props only the successful ready
            // state may run; preview fails closed instead of bypassing the gate.
            let allowed = ready || freeRunAvailable === true
            let checkFailed = false
            if (typeof canRunFree === 'function') {
              let timer
              try {
                // A wedged host RPC must not lock every free row forever.
                const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('access check timed out')), 8000) })
                allowed = (await Promise.race([canRunFree(), timeout])) === true
              } catch { allowed = false; checkFailed = true } finally { clearTimeout(timer) }
            }
            if (!mountedRef.current) return
            if (checkFailed) { if (typeof onCheckFailed === 'function') onCheckFailed(); return }
            if (!allowed) { requireKey(); return }
            choose(question)
          } finally {
            pendingRef.current = false
          }
        }
        function questionBody(question) {
          return h('span', { className: 'fts-q-body' },
            h('span', { className: 'fts-q-head' },
              h('span', { className: 'fts-q-title' }, question.title),
            ),
            h('span', { className: 'fts-q-text' }, question.prompt),
          )
        }
        // One persistent dock for every phase. Free questions always perform a
        // real action (run or guide to the Key field); paid questions without
        // confirmed access are real external links, never inert controls.
        return h('div', { className: `fts-guide-dock is-${mode}` },
          h('div', { className: 'fts-guide-preview-head' },
            h('p', { className: 'fts-guide-preview-title' }, '配置 Key 后，可以直接这样问'),
          ),
          h('div', { className: 'fts-list', 'aria-label': '示例问题' },
            KEY_READY_QUESTIONS.map(question => {
              const paid = question.tier === 'paid'
              const paidGated = paid && !paidAvailable
              if (paid && paidGated) {
                return h('a', {
                  key: question.id,
                  href: LANDING_ACCOUNT_URL,
                  target: '_blank',
                  rel: 'noreferrer',
                  className: 'fts-q is-locked',
                  'data-question': question.id,
                  'data-tier': 'paid',
                  title: PAID_TIP,
                  'aria-label': `${PAID_TIP}：${question.title}`,
                },
                  questionBody(question),
                  h('span', { className: 'fts-q-action is-lock', 'aria-hidden': 'true', 'data-tip': PAID_TIP },
                    h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.5', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                      h('rect', { x: '3.2', y: '7', width: '9.6', height: '6.5', rx: '1.5' }),
                      h('path', { d: 'M5.3 7V5.2a2.7 2.7 0 0 1 5.4 0V7' }),
                    ),
                    h('svg', { className: 'fts-q-ext', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                      h('path', { d: 'M5 11 11 5M6.5 5H11v4.5' }),
                    ),
                  ),
                )
              }
              if (paid) {
                return h('button', {
                  key: question.id,
                  type: 'button',
                  className: 'fts-q',
                  'data-question': question.id,
                  'data-tier': 'paid',
                  onClick: () => choose(question),
                },
                  questionBody(question),
                  h('span', { className: 'fts-q-action', 'aria-hidden': 'true' },
                    h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                      h('path', { d: 'M2.5 8h11M9.5 4l4 4-4 4' }),
                    ),
                  ),
                )
              }
              // An older base supplies no live check and no guidance callback.
              // In preview keep the historical disabled appearance instead of a
              // focusable button that silently does nothing.
              const legacyBlocked = !ready && freeRunAvailable !== true && typeof canRunFree !== 'function' && typeof onKeyRequired !== 'function'
              return h('button', {
                key: question.id,
                type: 'button',
                className: legacyBlocked ? 'fts-q is-locked' : 'fts-q',
                'data-question': question.id,
                'data-tier': 'free',
                ...(legacyBlocked ? { 'aria-disabled': 'true', tabIndex: -1 } : { onClick: () => { void chooseFree(question) } }),
              },
                questionBody(question),
                h('span', { className: 'fts-q-action', 'aria-hidden': 'true' },
                  h('svg', { viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', strokeWidth: '1.6', strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true' },
                    h('path', { d: 'M2.5 8h11M9.5 4l4 4-4 4' }),
                  ),
                ),
              )
            }),
          ),
        )
      }
    }

    /** Anonymous usage telemetry preference card. Copy is a draft pending review. */
    function TelemetryCard() {
      const [phase, setPhase] = useState('loading')
      const [available, setAvailable] = useState(true)
      const [enabled, setEnabled] = useState(false)
      const [busy, setBusy] = useState(false)
      const [message, setMessage] = useState('')
      const load = useCallback(async () => {
        try {
          const response = await fetch(TELEMETRY_SETTINGS_ROUTE, { headers: { accept: 'application/json' } })
          const body = await response.json().catch(() => undefined)
          if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? body?.error ?? `HTTP ${response.status}`)
          setAvailable(body.available !== false)
          setEnabled(body.enabled === true)
          setPhase('ready')
        } catch (error) {
          setPhase('error')
          setMessage(error instanceof Error ? error.message : String(error))
        }
      }, [])
      useEffect(() => { void load() }, [load])
      const update = async next => {
        if (busy || !available) return
        setBusy(true)
        setMessage('')
        try {
          const response = await fetch(TELEMETRY_SETTINGS_ROUTE, {
            method: 'POST',
            headers: { accept: 'application/json', 'content-type': 'application/json' },
            body: JSON.stringify({ enabled: next }),
          })
          const body = await response.json().catch(() => undefined)
          if (!response.ok || body?.ok !== true) throw new Error(body?.error?.message ?? body?.error ?? `HTTP ${response.status}`)
          setAvailable(body.available !== false)
          setEnabled(body.enabled === true)
          setPhase('ready')
        } catch (error) {
          setMessage(pick('保存失败：', 'Could not save: ') + (error instanceof Error ? error.message : String(error)))
        } finally {
          setBusy(false)
        }
      }
      return h('section', { className: 'ftshare-settings ftw', 'data-ft-telemetry-card': '' },
        h('style', null, CSS),
        h('header', null, h('h2', null, pick('匿名使用统计', 'Anonymous usage statistics'))),
        h('div', { className: 'ftshare-card' },
          h('p', { className: 'ftw-detail' }, pick(
            '仅发送功能使用与错误计数，不含对话、Key、自选或交易数据。',
            'Sends feature usage and error counts only. No conversations, keys, watchlists or trading data.',
          )),
          phase === 'loading'
            ? h('p', { className: 'ftw-detail', role: 'status' }, pick('正在读取…', 'Loading…'))
            : phase === 'error'
              ? h('p', { className: 'ftw-detail', role: 'alert' }, pick('读取失败：', 'Could not load: ') + message)
              : h('label', { className: 'ftw-toggle' },
                  h('input', {
                    type: 'checkbox',
                    checked: enabled,
                    disabled: busy || !available,
                    onChange: () => { void update(!enabled) },
                    'aria-describedby': 'ftw-telemetry-note',
                  }),
                  h('span', null, available ? pick('开启匿名使用统计', 'Share anonymous usage data') : pick('当前不可用', 'Unavailable')),
                ),
          phase === 'ready'
            ? h('p', { className: 'ftw-detail', id: 'ftw-telemetry-note', role: 'status' },
                available
                  ? enabled
                    ? pick('已开启。', 'On.')
                    : pick('已关闭；关闭后立即停止上报并清空待发数据。', 'Off; reports stop immediately and queued data is cleared.')
                  : pick('当前不可用，无法在此开启。', 'Unavailable; cannot be enabled here.'))
            : null,
          phase === 'ready' && message !== '' ? h('p', { className: 'ftw-message', role: 'status' }, message) : null,
        ),
      )
    }

    /** Browser context this card requires: the slots service plus the page's fetch. */
    function apply(ctx) {
      let workspaceScope
      if (typeof window !== 'undefined' && typeof window.addEventListener === 'function' && window.__dshFtTelemetryBound !== true) {
        try {
          window.__dshFtTelemetryBound = true
          window.addEventListener('dsh-ft:telemetry', event => {
            try {
              const detail = event?.detail
              if (detail === null || typeof detail !== 'object' || typeof detail.event !== 'string') return
              const body = JSON.stringify({
                event: detail.event,
                props: detail.props !== null && typeof detail.props === 'object' && !Array.isArray(detail.props) ? detail.props : {},
              })
              if (typeof fetch === 'function') {
                void fetch(TELEMETRY_ROUTE, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body,
                  keepalive: true,
                }).catch(() => {})
              }
            } catch {}
          })
        } catch {
          window.__dshFtTelemetryBound = false
        }
      }
      ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
        name: CARD_SLOT,
        id: 'runtime',
        order: 0,
      }, createRuntimeCard(() => workspaceScope?.uiWorkspace)))
      ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
        name: CARD_SLOT,
        id: CARD_ID,
        order: CARD_ORDER,
      }, WorkbenchCard))
      ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
        name: CARD_SLOT,
        id: 'telemetry',
        order: 25,
      }, TelemetryCard))
      // The first-run carousel is bundle-owned: the shared settings plugin only
      // declares the slot and stays free of bundle-specific copy.
      ctx.slots.inject(LANDING_SLOT, () => ctx.slots.register({
        name: LANDING_SLOT,
        id: LANDING_ID,
        order: LANDING_ORDER,
      }, LandingOnboarding))
      // Optional: older shared settings bases declare no key-ready seat, and
      // older hosts lack uiWorkspace. Either absence simply keeps the generic
      // success view from the base package.
      ctx.inject(['slots', 'uiWorkspace'], scope => {
        workspaceScope = scope
        scope.slots.inject(KEY_READY_SLOT, () => scope.slots.register({
          name: KEY_READY_SLOT,
          id: KEY_READY_ID,
          order: 10,
        }, createKeyReadyGuide(scope)))
      })
    }

    const inject = ['slots']
    exports.apply = apply
    exports.inject = inject
    exports.LANDING_SLIDES = LANDING_SLIDES
    exports.LANDING_STORAGE_KEY = LANDING_STORAGE_KEY
    exports.KEY_READY_QUESTIONS = KEY_READY_QUESTIONS
    exports.KEY_READY_SLOT = KEY_READY_SLOT
    exports.landingSeen = landingSeen
    exports.markLandingSeen = markLandingSeen
    exports.buildGuidance = buildGuidance
    exports.buildDebugGuidance = buildDebugGuidance
    exports.landingRuntimePhase = landingRuntimePhase
    exports.landingPrompt = landingPrompt
    return module.exports
  },
})
