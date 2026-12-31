# Changelog

本文件记录 `@ft/dsh-fft-bundle` 及其绑定组件的对外变更。格式参考
[Keep a Changelog](https://keepachangelog.com/zh-CN/1.1.0/)，版本号遵循
[SemVer](https://semver.org/lang/zh-CN/)。

## [1.6.5] - 2026-12-31

模拟交易依赖下界抬到 0.15.0，升级金融工作台即可获得股票与期货「分析持仓」看板、九图/十图可视化库与统一后的次级按钮样式。

### Changed

- 模拟交易依赖下界抬到 0.15.0，升级即可使用分析持仓看板

### Components

- `@dsh-ft/dsh-fft-paper-trading`：0.14.2 → 0.15.0
- `@dsh-ft/dsh-fft-settings`：0.8.9（不变）
- `@dsh-ft/dsh-fft-ftshare`：0.4.14（不变）
- `@dsh-ft/dsh-fft-watchlist`：0.2.2（不变）
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.6.4] - 2026-12-28

新增匿名使用统计，默认开启，可在设置页关闭或设环境变量 `FAIO_TELEMETRY=off` 停用；覆盖首屏、Key 配置、数据取数、运行环境、金融会话、自选与模拟盘。事件保留 90 天后自动删除。依赖下界抬到 settings 0.8.9、ftshare 0.4.14、paper 0.14.2；自选升至 0.2.2。

### Added

- 新增匿名使用统计，可在设置页关闭

### Changed

- 设置页可关闭匿名使用统计，关闭后清空待发数据

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.8 → 0.8.9
- `@dsh-ft/dsh-fft-ftshare`：0.4.13 → 0.4.14
- `@dsh-ft/dsh-fft-paper-trading`：0.14.1 → 0.14.2
- `@dsh-ft/dsh-fft-watchlist`：0.2.1 → 0.2.2
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.6.3] - 2026-12-28

修复 DSH 0.4.0-rc.1 下金融模式预设因仍挂载已移除的 workflow 插件而整体不可用的问题。

### Fixed

- 修复金融模式在 DSH 0.4.0 下无法挂载

## [1.6.2] - 2026-12-26

FtShare Key 全量准入落地到自选、模拟盘与欢迎页：无 Key 时自选与模拟盘统一显示蓝色引导卡，可免费获取 FtShare Key 或一键打开金融终端设置；模拟盘取消页头常驻品牌胶囊；欢迎页优先引导获取 Key，并采用同款悬浮效果。依赖下界抬到 settings 0.8.8、ftshare 0.4.13、paper 0.14.1、watchlist 0.2.1。

### Added

- 自选无 Key 时展示蓝色引导，免费获取 FtShare Key

### Changed

- 自选与模拟盘统一蓝色引导卡，可一键打开金融终端设置
- 模拟盘右上角取消常驻品牌胶囊，× 收起后仅保留小入口
- 欢迎页缺 Key 时高亮“获取 FtShare Key”及同款悬浮效果

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.7 → 0.8.8
- `@dsh-ft/dsh-fft-ftshare`：0.4.12 → 0.4.13
- `@dsh-ft/dsh-fft-paper-trading`：0.14.0 → 0.14.1
- `@dsh-ft/dsh-fft-watchlist`：0.2.0 → 0.2.1
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.6.1] - 2026-12-25

自选新增行内行情指标、可独立展开的完整详情卡与全局可用的 Agent 工具，优化首次打开行情加载、交易时段外刷新、默认自选和详情卡视觉；修复新版 DSH 下自选工具掩码失效。自选组件升至 0.2.0。

### Added

- 自选行内展示成交额与5日/20日/今日涨跌
- 单击自选行展开完整行情详情卡
- 首次打开自动加载最新行情
- 自选工具在所有会话模式全局可用

### Changed

- 自选详情背景改为与展开行一致的透明浅底色
- README 展示金融模式新增自选面板与行情条

### Fixed

- 修复新版DSH下自选工具掩码失效

### Components

- `@dsh-ft/dsh-fft-watchlist`：0.1.0 → 0.2.0

## [1.6.0] - 2026-12-24

新增用户自选工作台：右侧栏与底栏展示 A 股、港股和美股行情，支持分组、拖拽排序、搜索多选添加、批量 AI 研究与提示词编辑、合作接口和迷你星轨；运行环境卡收敛为只显示 Python 环境状态，并在 K 线未就绪或不可用时提供 Agent 直达入口；金融工作台预置示例新增模拟交易引导。依赖下界抬到 settings 0.8.7、paper 0.14.0。

### Added

- K 线不可用时可直接让 Agent 排查
- 未就绪时可直接让 Agent 帮助配置
- 自选增加 Agent 工具与图标式底栏开关
- 自选显示 A 股涨跌幅并定时刷新
- 自选支持批量 AI 研究与提示词编辑
- 自选支持分组管理与标的移动排序
- 自选支持搜索添加标的
- 自选搜索支持多选添加
- 自选支持港股美股行情
- 自选右侧栏补充价格状态和键盘操作
- 自选补齐手动添加、分组排序和右键菜单
- 自选列表支持按涨跌幅排序
- 自选底栏空状态支持直达搜索
- 自选操作有即时提示
- 自选开放只读分组与单个添加合作接口
- 安装新版 SuperKline 后点击自选标的可直达 K 线
- 底栏新增刷新行情图标按钮
- 金融工作台预置示例新增模拟交易引导

### Changed

- 运行环境卡只显示 Python 环境状态
- 自选分组管理改为常驻图标，标的改为拖拽排序
- 自选搜索改为点右侧加号直接添加
- 自选改用书签K线图标，底栏显示自选行情
- 自选界面配色适配自定义主题背景
- 自选按钮搜索和弹窗交互更顺手
- 自选精简批量入口，图标与AI星更清晰
- 自选搜索只留校验入口，排序改图标，图标红绿着色
- 自选搜索与底栏体验优化，图标降饱和
- 自选AI可预填当前或新对话，刷新时间与布局优化
- 自选设置页卡片化，底栏悬停动效与分隔符
- 手动排序整行可拖拽，不再显示手柄图标
- 自选底栏悬停改柔和底色框，设置页更紧凑
- 自选合作接口并发写入最多重试三次
- 手动刷新时重播已缓存迷你星轨的绘制动画
- 自选列表删除现价列，仅保留涨跌幅
- 自选星轨统一为日线，不再探测v4分时
- 依赖下界抬到 `@dsh-ft/dsh-fft-settings >=0.8.7`、`@dsh-ft/dsh-fft-paper-trading >=0.14.0`。

### Fixed

- 自选输入框占位文字跟随主题
- 自选面板打开更可靠
- 修复底栏右侧多余竖条，两个刷新图标点击旋转
- 修复自选输入法、底栏选择与连续设置保存问题
- SuperKline 异常时点击标的静默忽略
- 修复A股涨跌幅显示缩小一百倍的问题

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.6 → 0.8.7
- `@dsh-ft/dsh-fft-paper-trading`：0.13.2 → 0.14.0
- `@dsh-ft/dsh-fft-watchlist`：新增 0.1.0
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `@dsh-ft/dsh-fft-ftshare`：0.4.12（不变）
- `superkline`：0.9.0（不变）

## [1.5.4] - 2026-12-23

聊天取数被 FtShare Key 门禁拦截时，模型回复直接给出官方获取入口和设置粘贴路径；点击示例被拦仍直接打开设置。依赖下界抬到 settings 0.8.6、ftshare 0.4.12。

### Changed

- 聊天取数被 Key 门禁拦截时直接给出官方获取链接与设置粘贴路径
- 依赖下界抬到 `@dsh-ft/dsh-fft-settings >=0.8.6`、`@dsh-ft/dsh-fft-ftshare >=0.4.12`。

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.5 → 0.8.6
- `@dsh-ft/dsh-fft-ftshare`：0.4.11 → 0.4.12
- `@dsh-ft/dsh-fft-paper-trading`：0.13.2（不变）
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.5.3] - 2026-12-22

金融工作台的示例问题接入 FtShare Key 访问状态：免费示例点击时实时确认可用性，需要 Key 时引导到设置页输入框；付费示例无权限时保留为 FtShare 说明外链。依赖下界抬到 settings 0.8.5、ftshare 0.4.11、paper 0.13.2。

### Added

- 免费金融示例可直接点击，需要 Key 时会引导到设置输入框
- 付费示例无权限时点击可了解 FtShare

### Changed

- 金融工作台统一使用 FtShare 和 FtShare Key 文案
- 依赖下界抬到 `@dsh-ft/dsh-fft-settings >=0.8.5`、`@dsh-ft/dsh-fft-ftshare >=0.4.11`、`@dsh-ft/dsh-fft-paper-trading >=0.13.2`。

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.4 → 0.8.5
- `@dsh-ft/dsh-fft-ftshare`：0.4.10 → 0.4.11
- `@dsh-ft/dsh-fft-paper-trading`：0.13.1 → 0.13.2
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.5.2] - 2026-12-21

首次验证 Key 成功后可在设置页直接选择合适的金融问题并打开金融模式；同时调整金融工作台标题间距，依赖底座 `@dsh-ft/dsh-fft-settings >=0.8.4`。

### Added

- 配置 Key 后可一键打开金融模式并带入示例问题。

### Fixed

- 金融工作台标题与自身卡片更紧凑。

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.3 → 0.8.4
- `@dsh-ft/dsh-fft-ftshare`：0.4.10（不变）
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-paper-trading`：0.13.1（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `superkline`：0.9.0（不变）

## [1.5.1] - 2026-12-20

K 线依赖迁到上游更名后的 `superkline`，金融工作台在 DSH 0.3 上可加载新版 K 线。

### Changed

- K 线依赖由 `@ftshare-lab/dsh-kline` 改为 `superkline >=0.9.0`，挂载配置、运行环境定位、页面标题映射与打包校验统一使用新包名。
- `@dsh-ft/dsh-fft-settings` 下界抬到 `>=0.8.3`，`@dsh-ft/dsh-fft-paper-trading` 下界抬到 `>=0.13.1`。
- MCP 行同步透传上游新增的 `DSH_KLINE_STATE_DIR`。

### Fixed

- 修复在 DSH 0.3 上 K 线无法加载的问题。

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.2 → 0.8.3
- `@dsh-ft/dsh-fft-paper-trading`：0.13.0 → 0.13.1
- `superkline`：0.9.0（由 `@ftshare-lab/dsh-kline` 0.6.11 更名迁移）
- `@dsh-ft/dsh-fft-ftshare`：0.4.10（不变）
- `@dsh-ft/dsh-fft-gallery`：0.1.6（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）

## [1.5.0] - 2026-12-15

欢迎页按缺少的 Key 或运行环境给出下一步；金融模式补齐插件市场与文档工具；依赖下界抬到已发布的底座、模拟盘与画廊版本。

### Added

- 金融模式补齐插件市场与文档工具。
- 金融预设守卫在 CI 上真正运行。

### Changed

- 欢迎页按缺 Key/运行环境给出下一步。
- 依赖下界抬到 `@dsh-ft/dsh-fft-settings` `>=0.8.2`、`@dsh-ft/dsh-fft-ftshare` `>=0.4.10`、`@dsh-ft/dsh-fft-paper-trading` `>=0.13.0`、`@dsh-ft/dsh-fft-gallery` `>=0.1.6`。

### Fixed

- 宿主版本下限真正生效。

### Components

- `@dsh-ft/dsh-fft-settings`：0.8.1 → 0.8.2
- `@dsh-ft/dsh-fft-ftshare`：0.4.9 → 0.4.10
- `@dsh-ft/dsh-fft-paper-trading`：0.12.3 → 0.13.0
- `@dsh-ft/dsh-fft-gallery`：0.1.5 → 0.1.6
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `@ftshare-lab/dsh-kline`：0.6.11（不变）

## [1.4.1] - 2026-12-14

共享底座的网关迁到新域名后，聚合包跟上：安装时拉到的是已改为请求 `ftai.chat/ftshare-gateway` 的设置页与 FTShare 底座，不再被模拟交易原先的 `^0.7.3` 钉在请求旧网关的旧版设置页上。

### Changed

- 依赖下界抬到含新网关的版本：`@dsh-ft/dsh-fft-settings` `>=0.8.1`、`@dsh-ft/dsh-fft-ftshare` `>=0.4.9`、`@dsh-ft/dsh-fft-paper-trading` `>=0.12.3`。

## [1.4.0] - 2026-12-13

首次安装的欢迎页改版，新增各功能入口提示；设置页新增「运行环境」卡片，自动准备 K 线所需的 Python 环境并显示进度与失败详情，失败时可复制一份给 Agent 的安装指引。运行环境不再依赖 uv，改用固定的 Python 安装包。

### Added

- 首次安装新增 FT 金融工作台欢迎页，带各功能入口提示。
- 设置页新增「运行环境」卡片：自动准备 Python 与依赖，显示下载/安装进度，完成后可查看解释器、依赖与服务详情。
- 运行环境失败时可复制一份自包含的安装指引给 Agent。
- 画廊条目可用 SVG 封面，带 256KB 体积上限与脚本扫描。

### Changed

- 运行环境改用固定的 python-build-standalone 安装包，不再依赖 uv；默认使用国内镜像，可切换官方源或自定义地址。
- 运行环境安装完成后自动刷新，不需要手动点「重新检测」。
- 别的进程正在安装依赖时，卡片跟随进度，不再误报依赖损坏。
- 运行环境卡片文案与进度更清晰，完成后不再显示多余按钮；配置完成后详情保持展开。
- 运行环境失败时保留安装详情与错误码，失败提示不再建议设置环境变量。
- 运行环境就绪后，访问凭据仍会高亮提醒。
- 首屏产品名去掉 FT 前缀；工作台卡删掉英文眉题与只读检查说明。
- 欢迎页视觉与入口提示细化，配置入口与运行环境状态一致。
- 安装提示说明可以离开本页使用其他功能，并按是否已配 Key 区分说明。

### Components

- `@dsh-ft/dsh-fft-settings`：0.7.4 → 0.8.0
- `@dsh-ft/dsh-fft-paper-trading`：0.12.0 → 0.12.2
- `@dsh-ft/dsh-fft-gallery`：0.1.5（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `@ftshare-lab/dsh-kline`：0.6.11（不变）

## [1.3.2] - 2026-12-09

文档与申请入口的 FtShare 链接改到新官网首页；画廊的收录规则改为逐条判定，一条条目不合格不再连累整个仓库。模拟盘与底座的对应 patch（0.12.1 / 0.4.8 / 0.7.4）随依赖下界解析安装。

### Changed

- README 的「免费申请地址」与画廊示例里的接口文档链接改到 `https://ftai.chat/` 新地址，渠道参数不变。
- 画廊收录规则：条目摘要上限放宽到 500 字符（详情 20000），单条超限或格式错误只跳过该条，同仓库其他条目照常收录。

## [1.3.1] - 2026-12-08

本版把 1.3.0（当时发布失败、从未上 npm）一起补上：金融模式恢复宿主标准组合里的时间上下文与定时任务工具。自包含安装包内联的模拟盘升到 0.12.0、FTShare 底座升到 0.4.7、画廊升到 0.1.5，依赖下限同步抬到本次实际内联的版本。

### Changed

- 内联的 `@dsh-ft/dsh-fft-paper-trading` 由 0.9.0 升到 0.12.0：场内基金（ETF / LOF / 封闭式 / REITs）可交易、分红入现金与空闲资金计息、标的名称目录与涨跌停区间、下单卡与提示重做，以及账户面板与顶栏数据一致性修复。
- 内联的 `@dsh-ft/dsh-fft-ftshare` 由 0.4.4 升到 0.4.7：判定不再丢掉标量数组与空容器里的数字与嵌套字段，结果被截断时提示改为指向官方 Python SDK。
- 内联的 `@dsh-ft/dsh-fft-gallery` 由 0.1.3 升到 0.1.5：右侧栏标签由「金融组件画廊」缩短为「画廊」；0.1.5 本身只是文档与组件目录重发。
- 依赖下限抬高到本次内联的版本：模拟盘 `>=0.12.0`、FTShare `>=0.4.7`、画廊 `>=0.1.5`；设置页 `>=0.7.3`、出图 `>=0.2.0`、K 线 `>=0.6.11` 维持不变。

### Components

- `@dsh-ft/dsh-fft-paper-trading`：0.9.0 → 0.12.0
- `@dsh-ft/dsh-fft-ftshare`：0.4.4 → 0.4.7
- `@dsh-ft/dsh-fft-gallery`：0.1.3 → 0.1.5
- `@dsh-ft/dsh-fft-settings`：0.7.3（不变）
- `@dsh-ft/dsh-fft-plot`：0.2.0（不变）
- `@ftshare-lab/dsh-kline`：0.6.11（不变）

## [1.3.0] - 2026-12-07

金融模式补上宿主标准组合里的时间上下文与提醒工具：模型知道当前时间，并能在会话里创建、查看定时任务。

### Added

- 金融模式的 preset 补回 `@deepseek-ai/dsh-time-context` 与 `@deepseek-ai/dsh-tool-schedule`。前者把当前时间与时区交给模型；后者贡献 `schedule_create` / `schedule_list` / `schedule_edit` / `schedule_view`（具体工具名由宿主版本决定），提醒到期后投递回创建它的会话。
- 这两行在 `engines.dsh` 下限 0.2.1-rc.2 的 `standard` 组合里已存在，宿主版本下限不变。

### Changed

- 预设漂移守卫不再把 `time-context` / `tool-schedule` 记为「有意省略」：金融模式的组合与基线 `standard` 对齐到同一表面，偏离只剩 persona 身份与金融专用行。
- npm 包描述与中英文介绍统一为「170+ 免费 FTShare 数据接口、无需 API Key」，安装页与插件市场卡片口径一致。
- README 在功能截图后增加微信群二维码，并说明二维码定时更新。

## [1.2.1] - 2026-11-27

模拟盘依赖下限提到 0.9.0：1.2.0 发布时 0.9.0 尚未上架，本版把 FTShare 品牌入口与品牌写法统一带进安装。

### Changed

- `@dsh-ft/dsh-fft-paper-trading` 下限 0.8.1 → 0.9.0：模拟交易页新增页头 FTShare 品牌入口（悬停亮起渐变并切换口号，未配置 Key 时显示「申请 FtShare Key」），数据源状态移到页头同排，界面、README、市场条目与文案统一写作 FtShare。
- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.2.1`。

### Components

- `@dsh-ft/dsh-fft-paper-trading` 下限 0.8.1 → 0.9.0

## [1.2.0] - 2026-11-27

组合包迁到仓库根：仓库本身就是可安装的产品包，宿主与插件市场按仓库根识别，`dsh plugin add github:…#tag` 不再需要子目录。运行代码与两条产物的文件集合都不变。

### Added

- 仓库根声明 `dsh.bundle`，按仓库根发现的插件市场（如 dsh.so）可直接把本仓识别为可安装的 bundle。

### Changed

- 聚合包从 `packages/dsh-fft-bundle` 迁到仓根，`packages/` 只保留随它一起分发的并列组件；npm 产物只有 README（包页与仓库首屏合为同一页）与 `repository.directory` 变化。
- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.2.0`。

### Components

- `@dsh-ft/dsh-fft-paper-trading` 下限 0.7.2 → 0.8.1
- `@dsh-ft/dsh-fft-gallery` 0.1.4 → 0.1.5（README 与截图文档）

## [1.1.1] - 2026-11-23

组合包把共享底座的下限提到 `settings >=0.7.3` / `ftshare >=0.4.4`：网关请求开始携带 dsh 渠道归因参数（MCP 会话与设置页 Key 探针），网关访问日志可以按渠道统计 dsh 的流量与用户。

### Changed

- 共享底座下限提升到 `@dsh-ft/dsh-fft-settings >=0.7.3` 与 `@dsh-ft/dsh-fft-ftshare >=0.4.4`，安装时会取到带渠道归因的版本。
- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.1.1`。

### Components

- `@dsh-ft/dsh-fft-settings` 下限 0.7.1 → 0.7.3
- `@dsh-ft/dsh-fft-ftshare` 下限 0.4.2 → 0.4.4

## [1.1.0] - 2026-11-23

组合包内置「金融组件画廊」：右侧栏引导页里的一个入口，用来发现并收藏第三方网页应用与插件组件，也能收藏自己的网址与本机 HTML 页面。

### Added

- 右侧栏新增「金融组件画廊」入口。首次从引导页的胶囊打开，之后按会话记住标签页；发现页以瀑布流浏览通过仓库清单接入的网页应用与插件，收藏页分「组件收藏」（卡片）与「个人收藏」（网址与本地页面合并列表，可添加、编辑、删除）。
- 个人收藏里的网址在侧栏浏览器打开；本地 HTML 页面用宿主的文档预览打开，沙箱渲染，同目录相对 js/css 由宿主打包。
- 组合包新增依赖 `@dsh-ft/dsh-fft-gallery >=0.1.3`；目录与收藏状态由该包的宿主半提供，远端目录不可达时回落随包内建目录。

### Changed

- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.1.0`。

### Components

- `@dsh-ft/dsh-fft-gallery` 0.1.3（新增依赖，此前组合包不含画廊）。

## [1.0.5] - 2026-11-17

金融模式默认在对话内出图，只有明确要求在 K 线图上画图时才调用 K 线绘图；README 首图换成四类出图示例。出图能力来自 `plot` 0.2.0 的新图型。

### Changed

- 金融模式要图时默认对话内出图，只有明确要求在 K 线图上画图才用 K 线；不再先问用户，也不再把图开在右侧栏。
- README 首图改为 1×4 四类图展示（走势、热力图、瀑布图、产业链），并更新模拟交易说明。
- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.0.5`。

### Note

- 出图能力随 `@dsh-ft/dsh-fft-plot` 0.2.0 提供；bundle 的依赖下界同步前移到 `>=0.2.0`。

## [1.0.4] - 2026-11-16

包页 README 的申请 Key 入口改为 FTShare 落地页，并补齐 UTM 归因；运行代码不变。

### Changed

- `packages/dsh-fft-bundle/README.md` 的「免费申请地址」由登录后的 `/me/profile?tab=api-key`
  （只带 `utm_source`）改为 `https://ftai.chat/?utm_source=dsh-fft&utm_medium=AI&utm_campaign=dsh`
- 仓库内两个未发布插件的 `#path:` 依赖边随本版前移到 `v1.0.4`

### Note

- 纯文档与依赖锚点改动：不新增依赖、不改运行代码，公开 npm 侧安装行为与 API 不变。

## [1.0.3] - 2026-11-14

组合包不再只是组合：新增「金融工作台」自检卡，在「金融终端」设置页直接显示依赖包版本与挂载点状态。

### Added

- 组合包自身成为一行插件：宿主半提供 `GET /api/ft-workbench` 只读状态——各 registry 依赖的已装版本与声明下界、根 Loader 全局行的挂载状态、金融模式预设的注册表诊断；浏览器半在「金融终端」页贡献一张卡（依赖包 / 挂载点两列 + 复制诊断），order 15，位于数据源状态之后、运行日志之前。
- 卡内标题取各依赖自己发布的 locale 元数据（如「FT 设置」「FTShare 数据」「模拟交易」）；绘图包在 0.1.1 之前回落同名文案「FT 绘图」。
- 浏览器半与依赖表随 `lib/` 发布；依赖表在构建期从 `package.json` 生成（`link:` 检出无法解析自身包名）。

### Note

- 只读：不联网、不读取密钥、不写配置；数据源状态仍由 API Key 卡负责，账本状态仍在模拟盘面板。

## [1.0.2] - 2026-11-13

依赖声明改成下界，组件可以独立发版；模拟盘换成不内联 K 线的新版，安装体积随之变小。

### Changed

- 五个已发布组件（settings / ftshare / plot / paper-trading / kline）由精确版本改为**下界** `>=`：
  组件发新版本后不再需要 bundle 跟版才能被装上
- 模拟盘跟到 `0.7.2`：它的产物不再内联 K 线，安装时由 registry 解析（单独安装从约 1 MB 降到约 0.4 MB）

## [1.0.1] - 2026-11-13

K 线改由上游 `0.6.11` 提供，FT 定制构建退场；本次只更新装配与依赖，用户可感知的界面与功能不变。

### Changed

- `DSH Kline` 由 FT 定制的 `v0.6.10-ft.1` 改为上游 `0.6.11`：浮动 K、首启弹窗与模拟盘 K 线槽位改由上游的可选宿主契约实现，不再需要 fork 构建
- 模拟盘面板的 K 线通过上游宿主契约填充；kline 改为从 registry 安装的 `0.6.11`，不再内联进产物

## [1.0.0] - 2026-11-13

金融工作台第一次以公共包的形式发布：一个 npm 包把整座工作台装起来，不再依赖私有插件，也不需要 ssh。

### Added

- 公开分发：`@dsh-ft/finance-all-in-one` 可作为普通 npm 包一键安装，K 线随包携带
- 金融模式新增出图技能：取数结果可以渲染成内联 SVG，图随回答一起显示
- 新增 `@dsh-ft/dsh-fft-plot` 组件

### Changed

- 装配方式改为「同一个包、两份清单」：公共产物只声明公共行，内部专用行由另一份清单承载，公共产物里一行都不含
- 公共产物把 kline 内联进包并裁掉截图与构建输入，产物 556 KB
- FTShare 数据面升级到 `0.4.2`（随包目录刷新），设置页升级到 `0.7.0`
- 模拟盘升级到 `0.7.0`
- 公开仓库迁到 `FTShare-Lab/dsh-plugin-fft-bundle`

### Removed

- 移除投研舱与因子入库技能

## [0.9.3] - 2026-11-06

### Changed

- K 线升级到 `v0.6.7-ft.1`，首次安装时依赖准备不再占用宿主重连次数
- 无 Key 时可查看港股与美股日 K，行情来源在图表中标注
- 模拟盘内联的 K 线同步升级，发布清单里的 K 线依赖改为下界声明

### Components

- `@dsh-ft/dsh-fft-paper-trading`：`v0.6.2` → `v0.6.3`
- `DSH Kline`：`v0.6.4-ft.1` → `v0.6.7-ft.1`

## [0.9.2] - 2026-11-06

### Fixed

- 修复 DSH 0.2.2 下金融模式加载失败、新会话回退标准模式的问题

### Changed

- 兼容 DSH 0.2.1 与 0.2.2

### Components

- `@dsh-ft/dsh-fft-paper-trading`：`v0.6.1` → `v0.6.2`

## [0.9.1] - 2026-11-05

### Added

- 新增 `ftshare_status`，可查最近失败聚合与目录漂移
- 股票模拟账户初始资金改为 100 万元，重置时可自行指定初始资金

### Changed

- FTShare 失败提示改显上游原文，不再翻译或猜测原因
- 设置与 FTShare 底座改由独立仓库发版，本仓按 npm 精确版本带入
- K 线升级到 `v0.6.4-ft.1`，图表可挂进宿主面板
- 盘后、午休与集合竞价时段的市价单照常受理，排队到下一交易时段开盘成交

### Fixed

- 空结果必须有证据，形状不符不再显示成「没有数据」
- 设置页检测不再把可用的 Key 误报为请求受限

### Components

- `@dsh-ft/dsh-fft-settings`：`v0.5.0` → `v0.5.1`
- `@dsh-ft/dsh-fft-ftshare`：`v0.3.0` → `v0.4.0`
- `@dsh-ft/dsh-fft-paper-trading`：`v0.6.0` → `v0.6.2`
- `DSH Kline`：`v0.4.0-ft.2` → `v0.6.4-ft.1`

## [0.9.0] - 2026-10-28

### Added

- 设置与 FTShare 底座可从 npm 单独安装

### Changed

- 共享插件包名迁移到 `@dsh-ft` 命名空间
- 设置页改名为「金融终端」，访问凭据卡标注当前的 FTShare 数据源
- 插件页显示中文名称与一句话简介
- 模拟盘在插件管理里显示「模拟交易」名称与图标
- 模拟盘 Agent 工具改用 `paper_stock_*` / `paper_futures_*` 命名
- 模拟盘新增账本快照与恢复，旧账本不再要求重置
- K 线改挂宿主右侧栏，浮动入口与首次引导不再出现
- 宿主下限提高到 DSH 0.2.1-alpha.1（不再支持 0.2.0）

### Fixed

- 行情额度用尽不再被误判成「套餐未开通」
- 上游真停机不再显示成「额度用尽」

### Components

- `@dsh-ft/dsh-fft-settings`：`v0.4.5` → `v0.5.0`，改为可从 npm 单独安装
- `@dsh-ft/dsh-fft-ftshare`：`v0.2.0` → `v0.3.0`，改为可从 npm 单独安装
- `@dsh-ft/dsh-fft-paper-trading`：`v0.3.2` → `v0.6.0`，工具改用 `paper_*` 命名，新增账本快照与恢复
- `DSH Kline`：`v0.4.0-ft.1` → `v0.4.0-ft.2`

## [0.8.0] - 2026-10-23

### Added

- 安装 bundle 即带股票与期货模拟盘

### Changed

- 交易橙进共享品牌层，行情/交易界面可复用
- 设置页的卡片圆角与控件尺寸改为与宿主一致
- 投研舱报告卡改用宿主圆角与悬停描边
- 检查需求表时按固定四条补齐台账

### Components

- `@ft/dsh-fft-paper-trading`：新增 `v0.3.2`，含股票与期货模拟盘、注资/提款面板
- `@ft/dsh-fft-settings`：`v0.4.4` → `v0.4.5`
- `@ft/dsh-fft-research-cockpit`：`v0.2.4` → `v0.2.5`
- `DSH Kline`：`v0.4.0` → `v0.4.0-ft.1`，模拟盘内嵌完整 K 线，K 线可作为画布面板

## [0.7.2] - 2026-10-20

### Changed

- 同一份插件可同时在 DSH 0.2.0 与 0.2.1 上使用

## [0.7.1] - 2026-10-20

### Fixed

- 修复 DSH 0.2.1 下金融模式会话一开口就失败的问题

## [0.7.0] - 2026-10-19

### Added

- 新增 FTShare 数据底座，子插件可共享

### Changed

- 面板可经 /api/ftshare-data 与宿主同名地取数，四态与升级入口原样过桥
- 金融模式下 kline 的 FTShare 工具不再下发给模型，改用 ftshare_* 取数
- 投研舱取数改走 FTShare 底座，报告的「无权限」与「没有数据」不再混同
- 投研舱不再请求上游不存在的风险暴露（Beta）接口

### Components

- `@ft/dsh-fft-ftshare`：`v0.1.0` → `v0.2.0`
- `@ft/dsh-fft-research-cockpit`：`v0.2.3` → `v0.2.4`
- `DSH Kline`：`v0.3.5` → `v0.4.0`，新增 22 个绘图与图表上下文工具，可用自然语言画水平线、趋势线/通道和矩形框

## [0.6.2] - 2026-10-15

### Changed

- 非凸设置卡片跟随 DSH 的黑夜/白天主题

### Fixed

- 修复部分安装方式下 K 线工具无法启动的问题

### Components

- `@ft/dsh-fft-settings`：`v0.4.3` → `v0.4.4`

## [0.6.1] - 2026-10-15

### Added

- 新增 tarball 安装方式，下载发布文件后在插件管理器贴路径即可

### Components

- `@ft/dsh-fft-settings`：`v0.4.2` → `v0.4.3`，默认预设的说明与产物一致
- `@ft/dsh-fft-research-cockpit`：`v0.2.2` → `v0.2.3`，包文档改为自述本包内容

## [0.6.0] - 2026-10-14

### Added

- 新增 FTShare 公用底座，金融模式下多出十个体检/研报/公告类直连接口

### Changed

- 金融模式下标的情报、市场脉搏与板块详情直接给出明细，不再只报条数
- 接口无权访问时说清是「当前套餐没开通」，不再显示成「没有数据」

### Components

- `@ft/dsh-fft-ftshare`：新增 `v0.1.0`

## [0.5.5] - 2026-10-14

### Added

- 新增「金融模式」：独享 FT 提示词、行情与投研工具、因子技能，并成为默认模式
- 「金融模式」的预设说明附带示例问题，便于上手
- 新增飞书需求表操作 skill

### Changed

- 安装后默认模式自动切到「金融模式」一次
- 模型未配凭据时，报告直接提示去模型设置页配置或换模型

### Fixed

- 金融模式下报告卡片、「报告」视图与侧栏恢复加载
- 单独安装投研舱时工具栏与浏览器半同时可用
- 报告改用模型设置页选定的模型，不再跑在插件默认模型上

### Removed

- 插件配置里去掉两个已失效的字段（outputDir、saveToWorkspace）

### Components

- `@ft/dsh-fft-research-cockpit`：`v0.2.1` → `v0.2.2`
- `@ft/dsh-fft-settings`：`v0.4.1` → `v0.4.2`
- `DSH Kline`：`v0.3.5` → `v0.3.5-ft.1`，K 线取数改用 FTShare 设置页的 Key，换 Key 不用重启

## [0.5.3] - 2026-10-13

### Changed

- 会话默认带上非凸金融助手的身份、能力入口清单与数据纪律
- FTShare 凭据未配置时，回复会说明行情可能来自免费兜底数据源
- 投研报告工具统一改为 cockpit_ 前缀命名
- 运行日志卡片的说明文字精简，来源与记录为空时显示「暂无」

### Fixed

- 设置卡片读取失败时说明真实原因（含需重启 DSH），字段显示「读取失败」不再一直「读取中」

### Components

- `@ft/dsh-fft-settings`：`v0.4.0` → `v0.4.1`
- `@ft/dsh-fft-research-cockpit`：`v0.2.0` → `v0.2.1`

## [0.5.2] - 2026-10-13

### Changed

- 关闭 peer 自动安装后，首次安装解析的依赖从 542 个降至 155 个

### Fixed

- 各 FT 子插件与组合包安装时来自同一提交，不再落后于组合包

## [0.5.1] - 2026-10-13

### Added

- 设置页新增「运行日志」卡片，可预览并导出 FT 插件运行日志
- 运行日志卡片支持导出诊断包（.zip），含完整日志与来源文件
- 设置页可显示其他 FT 插件自行添加的设置卡片

### Changed

- 运行日志覆盖 FT 投研舱的接口调用失败与降级记录
- API Key 探测与保存失败会写入运行日志，便于排查

### Components

- `@ft/dsh-fft-settings`：`v0.2.0` → `v0.4.0`，新增第三方设置卡片接缝与运行日志采集、导出

## [0.5.0] - 2026-10-12

### Added

- 组合包 `@ft/dsh-fft-bundle` 首次发布：一条安装命令部署全套 FT 插件
- 适配 Deepseek Harness 0.2.0 桌面版
- 适配 `dsh-fft-research-cockpit`：提供 8 类投研报告与组合推荐，可在会话内打开阅读视图
- 适配 `dsh-fft-factor-intake-standard`: 本地策略分析功能
- 适配 `FTShare-lab/dsh_kline`: 侧边栏显示 k 线
- 适配 `dsh-fft-settings` 设置页：集中管理接口凭据

### Components

- `@ft/dsh-fft-bundle`：`v0.5.0`
- `@ft/dsh-fft-settings`：`v0.2.0`
- `@ft/dsh-fft-research-cockpit`：`v0.2.0`
- `@ft/dsh-fft-factor-intake-standard`：`v0.1.0`
- `DSH Kline`：`v0.3.5`，随组合包安装 K 线工作台、侧边栏与 MCP 服务

[1.0.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.0.0...v1.0.1
[0.9.3]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.7.2...v0.8.0
[0.7.2]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.6.2...v0.7.0
[0.6.2]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.6.1...v0.6.2
[0.6.1]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.6.0...v0.6.1
[0.6.0]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.5.5...v0.6.0
[0.5.5]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.5.4...v0.5.5
[0.5.3]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/gigaflw/dsh-fft-bundle/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/gigaflw/dsh-fft-bundle/tree/v0.5.0
[1.0.5]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.0.4...v1.0.5
[1.1.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.0.5...v1.1.0
[1.1.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.1.0...v1.1.1
[1.2.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.1.1...v1.2.0
[1.2.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.2.0...v1.2.1
[1.3.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.3.0...v1.3.1
[1.3.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.2.1...v1.3.0
[1.3.2]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.3.1...v1.3.2
[1.4.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.3.2...v1.4.0
[1.5.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.4.1...v1.5.0
[1.5.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.5.0...v1.5.1
[1.5.2]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.5.1...v1.5.2
[1.5.3]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.5.2...v1.5.3
[1.5.4]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.5.3...v1.5.4
[1.6.0]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.5.4...v1.6.0
[1.6.1]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.6.0...v1.6.1
[1.6.2]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.6.1...v1.6.2
[1.6.3]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.6.2...v1.6.3
[1.6.4]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.6.3...v1.6.4
[1.6.5]: https://github.com/FTShare-Lab/dsh-plugin-fft-bundle/compare/v1.6.4...v1.6.5
