# @dsh-ft/dsh-fft-watchlist

用户自选插件：持久化分组与标的，提供右侧栏自选工作台、底部常驻条和版本化的宿主服务。

开发中。设计见仓库 `docs/specs/watchlist/design.md`。

## 依赖说明

当前包随 bundle 内联分发，不在本包 manifest 中声明对 `@dsh-ft/dsh-fft-ftshare` 和 `@dsh-ft/dsh-fft-settings` 的 `dependencies` 或 `peerDependencies`；它们由根 bundle 声明并全局挂载。运行时通过共享的 `ftshareData` 可选读取行情与搜索，缺少时自选基础功能仍可用。等本包独立发包时，再将这两个 registry 下界正式写为 `dependencies`。
