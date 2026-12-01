# ZCode Statusbar

ZCode 原生底栏与用量监控插件，稳定候选版 v0.9.2。内部插件名 `zcode-native-meter`。

## 核心约束

- 不修改 app.asar，不注入客户端代码，不修改客户端数据库。
- 通过原生 composer.status 和扩展视图实现显示；SQLite readOnly + query_only。
- 不依赖第三方 npm 包，不上传对话数据。
- GLM 套餐查询仅在独立环境变量或插件配置明确提供地区和专用 Key 时启用；启动时等待宿主配置，禁止重定向。

## 功能

实时生成速度、TTFT、已完成请求的会话树输入/输出/思考 Token、缓存读取及命中率、子会话分项、按模型累计、当日全局累计、上下文占比估算、可选 GLM 套餐额度。缓存及思考不额外累加到输入输出总量；上下文不是客户端实时精确占用。子会话不等于正在运行的智能体。

## 安装（实验版）

目标 ZCode Desktop 3.18.2+，扩展 API 1.4，扩展运行时 Node.js 22.13+（node:sqlite）。实际宿主运行时及安装路径尚待 Windows 客户端验证。

在 ZCode 中尝试：

```text
/plugin marketplace add code-new-bie/zcode-statusbar
/plugin install zcode-native-meter@native-meter-local
```

重新打开会话，点击状态栏进入统计视图。如市场安装失败，请反馈插件日志和客户端版本。尚未发布正式 Release。

## 配置

默认数据库：用户目录 .zcode/cli/db/db.sqlite，可通过 ZCODE_USAGE_DB 环境变量覆盖。

可选文件：用户目录 .zcode/native-meter.json，例如（窗口大小仅示意，按实际模型填写）：

```json
{"contextWindows":{"your-model-id":128000}}
```

未配置窗口时显示未知。当前上下文用最近已完成主请求输入量估算。

GLM 额度：设置 ZCODE_METER_QUOTA_SITE 为 cn 或 global，设置 ZCODE_METER_CODING_KEY 为专用 Coding Plan Key，并重启宿主以继承环境变量。不要将 Key 写入仓库或日志。查询缓存 60 秒，接口异常时显示未知。

## v0.2.0

- 默认紧凑底栏（速度 + 缓存），设置中可切换速度、累计、上下文、5 小时额度模式。
- 数字简写保留最多两位小数，支持精确值；区分实时和上次速度。
- 独立全局周期统计（本地自然日、周一开始的自然周、自然月、累计），会话树统计始终为当前会话全量。
- 面板设置写入插件专用 native-meter.json，可配置当前模型窗口；不会写入 ZCode 数据库。模型窗口不猜测，额度 Key 不进入页面。
- 子会话显示短标题或从标题提取的角色，以及 ID 前缀；不是宿主确认的智能体身份。
- 设置保存、周期传参需要新版宿主真实测试；不支持时可使用已有 JSON 配置。
- 上下文仍为最近完成主请求的估算，不自动猜测模型最大窗口。

升级：在 ZCode 插件市场刷新 native-meter-local，然后更新/重装插件并重新打开会话。

## v0.3.0

- 用户实测 v0.2.0 可在 ZCode Desktop 4.0.0 加载、显示底栏及保存设置；v0.3.0 继续沿用已验证的原生扩展接口。
- 紧凑面板：四项核心指标、明细行、并排上下文/套餐卡片、折叠子会话、模型重复图表精简。
- 自动读取官方文档所述 ~/.zcode/v2/provider_config.json 中精确匹配 providerId + modelId 的 contextWindow；插件单独配置优先，无法匹配则未知。只读、仅输出窗口数值和来源，不读取登录凭证或返回完整供应商配置。
- 可通过 ZCODE_METER_PROVIDER_CONFIG 指定测试用配置路径。内置推荐配置若未写入文件仍可能未知；不猜测模型上限。
- 统计面板避免每次刷新重复查询会话树，周期切换丢弃过期响应；自然周期显示起始日。
- 套餐接口仍需独立 Key，尚未接入 ZCode 登录账号额度。
- 配置格式参考 https://zcode.z.ai/cn/docs/configuration 。

## v0.4.0

- 状态栏自定义 1–3 个字段及顺序；默认保持速度 + 缓存。建议最多 2 项，实际宽度由宿主管理。
- 全局用量趋势：今日按小时、本周和本月按自然日、累计模式展示最近 30 天；累计总量仍为数据库全部已完成请求。可切换输入、输出、请求数，点击柱查看精确分桶数据。
- 当前会话及全局模型按 provider + model 分组，展示缓存率、有效请求的加权输出速度估算、平均 TTFT；子会话新增相同指标，保留独立统计。缺少时间或缓存字段显示未知。
- 根据 ZCode 官方 quota API 文档修正 API Key 鉴权（直接传 Key，不加 Bearer）及 5 小时、Weekly、MCP 窗口匹配；保留 CREDIT_LIMIT 兼容，仍需独立套餐 Key。
- 内置套餐模型窗口由服务端下发，尚无已验证公开扩展读取方式；保持只读本地配置及手动覆盖，未读取账号登录凭证。
- 不修改 app.asar，不新增客户端注入，不写 ZCode SQLite；新增图表只在面板快照查询时读取。

参考： https://github.com/zai-org/ZCode/blob/main/docs/coding-plan-quota-remaining-api.md

## v0.5.0

- 原生上下文：优先调用 ZCode 扩展 `context.get({sessionId})`，订阅 `context.onDidChange`。已完成请求使用 `providerContextTokens`（与原生圆环同口径），草稿或无服务商实测数据时标记估算。容量来自原生模型 metadata；无法读取时按本地配置/SQLite 回退。仅保留类别名和 token 总量，不返回类别条目名称或正文。
- 展示原生上下文构成（估算）、数据来源；压缩、模型切换等由原生变更事件触发更新。当前公开源码 main 已支持上述接口，ZCode 4.0.0 实机仍需验证；旧宿主或远程会话不可用时不报错。
- 套餐配置：ZCode 插件管理 → zcode-native-meter → 高级配置，quota_mode 选 cn 或 global，quota_key 填独立 Coding Plan API Key（原生 sensitive 字段）。environment 保留旧环境变量；disabled 显式关闭。通过 `settings.get` 读取本插件自己的配置，监听 `settings.onDidChange`，切换 Key/地区时立即清理旧缓存，防止过期请求覆盖新身份。Key 不进入面板、不写 native-meter.json、不读取账号 OAuth/登录凭证。
- 独立套餐额度并不必然等于当前 ZCode 登录账号套餐。公开扩展能力表未提供账号 entitlement/quota 查询接口，本版不调用私有 RPC。
- 流式 TPS 为估算，final 事件为宿主报告值；首字延迟优先使用 final 事件。

上游依据（公开源码 main）：https://github.com/zai-org/ZCode/blob/main/packages/shared/src/extension-host/capabilities.ts 、https://github.com/zai-org/ZCode/blob/main/packages/shared/src/zcode-protocol-v4/context-composition/contract.ts 、https://github.com/zai-org/ZCode/blob/main/docs/plugins/extension-host.md 。

## v0.6.0

- 监控面板新增套餐来源下拉框，使用宿主 `settings.update` 仅修改本插件的 quota_mode；旧宿主请在插件管理中填写文本。密钥仍只通过原生敏感字段输入。
- 默认 auto：识别已配置的独立环境变量（地区 + Key）；不会自动使用登录账号凭证，不猜测 Key 应发往哪个地区。已保存的旧 environment/cn/global/disabled 值保持兼容。
- 额度诊断区分未配置、401/403、429、5xx、超时、网络及响应格式错误；同身份刷新失败保留最后成功数据并标记过期，过期额度不显示在底栏。切换身份立即清空旧额度。
- 连接诊断显示数据库、原生上下文及原生设置能力状态，不返回凭据。
- 增加市场展示名、双语简介、分类及 HTTPS SVG 图标。安装标识保持 zcode-native-meter@native-meter-local，原配置不变。图标显示取决于宿主和网络；无网络时宿主使用默认图标。

## v0.7.1

- 移除未完成的登录账号额度模式及 Windows UI Automation 手动采集方案；不包含采集脚本、相关界面或后台任务。
- 登录账号额度暂不支持，待 ZCode 提供正式的只读扩展接口再实现。独立 Coding Plan Key 查询及原生上下文、用量监控保持不变。
- 旧 `quota_mode=account` 安全回退到 `disabled`，不会自动使用独立 Key 或环境变量。若要启用独立额度查询，请重新选择对应来源并保存。

## v0.8.0：稳定性与高级统计

- 底栏使用轻量查询，不读取全局、模型分组及子会话明细；详情 10 秒刷新/缓存，手动刷新绕过缓存。SQLite 查询使用一致性只读事务。缓存字段缺失、负数或超过输入量时显示未知，不当作零。
- 最近 30 次已完成模型请求、所选周期单会话消耗排行（前 20，父子不重复归集）、当前会话树已结束工具调用统计（前 50，区分完成、错误、取消）。缺少 tool_usage 表时明确显示不可用。
- 独立归档默认关闭且不会自动创建。勾选确认后手动同步，使用源 model_usage.id 主键去重；同源路径重复同步更新原记录，源会话删除后已归档记录保留。仅保留数字、模型/供应商和哈希化标识，不保存标题、提示词、凭据、原始 payload。归档与实时累计分开，不能相加。
- 归档为按需全量核对（幂等 upsert），不是自动增量备份；删除前未同步的请求无法恢复。不同源数据库路径会分开归档，复制/迁移数据库可能重复计算；当前不自动合并。文件 ~/.zcode/native-meter/archive.sqlite，可在插件停用时手动删除以清除已保留数据。
- 面板归档在工作线程运行；宿主如不支持 worker_threads，可在仓库目录使用 CLI：

```text
node plugins/zcode-native-meter/cli.mjs --archive sync --confirm-local-retention
node plugins/zcode-native-meter/cli.mjs --archive summary
node plugins/zcode-native-meter/cli.mjs --archive export
```

最后一条输出 JSON Lines 到 stdout，可自行重定向至本地文件（不要公开用量数据）。登录账号额度仍未接入，不使用 UI Automation。
- 官方表字段依据：https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/packages/adapters/src/storage/session-store/schema.baseline.sql 。真实 4.0.0 安装验证仍为发布门禁。

## v0.9.0：稳定候选版

- 原生上下文和配置读取增加 3 秒等待上限；超时回退 SQLite，不让页面无限等待。上下文请求合并并节流，切换会话丢弃旧结果；宿主未提供生成事件时保留历史速度。
- 归档工作线程改为按需加载，避免可选能力影响插件启动。归档文件使用独占创建及受限 Unix 权限，归档摘要缓存 30 秒；手动刷新绕过缓存。
- CI 测试 Windows/Linux × Node 22.13.0/22 最新版；通过后构建可下载的插件市场 ZIP、SHA256SUMS。
- 这是发布候选版本，不等同于 ZCode Desktop 4.0.0 实机认证。正式 1.0.0 的发布条件见 [发布验收清单](docs/RELEASE-CHECKLIST.md)。
- 登录账号额度、费用估算、自动增量归档、远程统计、中英文界面等不作为当前稳定核心的已完成功能；不提供无效占位入口。

## v0.9.1：候选版回归修复

- 详情查询按会话实例及周期合并；切换、关闭后重新打开同一会话或生成完成时，不让旧查询结果覆盖底栏。周期缓存在本机自然周期变化时失效。
- 底栏并发刷新期间收到完成事件，补做一次刷新；设置变更使旧详情失效。
- 额度缓存超过 120 秒即标记过期；过期值保留在详情并明确说明，底栏不展示。
- 面板桥接调用增加等待上限（普通 15 秒、归档 130 秒），超时恢复按钮；不声称能取消宿主已开始的操作。刷新失败清除旧面板快照，防止精确数字开关重新渲染旧数据。
- 增加竞态、周期边界、过期保护回归测试。正式 1.0.0 仍需实机验收。

## v0.9.2：发布验收工具

- 宿主配置未返回时不发送独立套餐查询；旧宿主没有配置接口时保留明确配置的环境变量兼容。
- 初始可见会话请求晚于会话变化事件返回时，忽略过期列表。
- 新增只读本地验收命令（不读取请求行、不调用网络、不创建文件）。`--verify` 检查 SQLite 必需字段/可选能力和可选 app.asar SHA-256；CLI Node 版本不等同于宿主运行时。详细命令见 [实机验收指南](docs/WINDOWS-VERIFICATION.md)。
- CI 增加手动发布候选版的开关；仅 main 分支且全部测试、打包通过后可以发布 0.x 预发行版。默认不发布，正式 1.0.0 仍需实机门禁。

## 测试

```sh
npm test
node plugins/zcode-native-meter/cli.mjs <session-id>
```

模拟测试覆盖只读哈希、会话树隔离、缓存计数、缺失字段、额度解析与网络限制、原生宿主调用。CI 在 Windows/Linux 执行测试。真实客户端 API、数据库版本以及额度真实返回仍待验收。

Windows 验收：安装前后使用 Get-FileHash 对实际客户端 resources/app.asar 计算 SHA256，确认一致；验证发送消息、切换会话、启动子任务、点击底栏打开视图、额度禁用及启用。若数据库 schema 不兼容，提供表结构（不要提供对话内容或密钥）。

## 参考

- https://github.com/zai-org/zcode-plugins/blob/main/UI_PLUGIN.md
- https://github.com/shy3130/zcode-tps-monitor

这是独立实现的实验版；请勿将模拟测试当作真实客户端兼容性认证。
