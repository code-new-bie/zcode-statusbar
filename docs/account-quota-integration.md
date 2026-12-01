# ZCode 登录账号套餐额度：接入方案及阻塞

目标：ZCode 4.0.0 起，第三方原生状态栏复用当前账号/项目的官方额度；不修改 app.asar，不注入渲染器，不读取或导出 OAuth token / API Key，不重复登录。

## 已验证的上游事实（公开 main，2026-12-01）

1. [usageStatsService.ts](https://github.com/zai-org/ZCode/blob/main/packages/services/src/usage-stats/usageStatsService.ts) 的 getEntitlementSnapshot(request) 委托 BigModelUsageQuotaProvider.getSnapshotForRequest。
2. [bigmodelUsageQuotaProvider.ts](https://github.com/zai-org/ZCode/blob/main/packages/services/src/usage-stats/providers/bigmodelUsageQuotaProvider.ts) 处理账号授权、个人/团队/Start Plan、额度、MCP 与账号变更校验。
3. [codingPlanUsageSources.ts](https://github.com/zai-org/ZCode/blob/main/packages/ui/src/lib/codingPlanUsageSources.ts) 区分个人和团队项目来源，不能用 provider ID 单独确定团队额度。
4. [useUsageEntitlement.ts](https://github.com/zai-org/ZCode/blob/main/packages/ui/src/hooks/useUsageEntitlement.ts) 对账号 ID 和 authSessionSeq 进行缓存及在途请求隔离。
5. [usageEntitlementCache.ts](https://github.com/zai-org/ZCode/blob/main/packages/ui/src/lib/usageEntitlementCache.ts) 的 localStorage 缓存 TTL 为 10 分钟。扩展不能仅根据缓存时间或模型名判断当前账号，不采用 LevelDB 扫描。
6. [capabilities.ts](https://github.com/zai-org/ZCode/blob/main/packages/shared/src/extension-host/capabilities.ts) 是扩展能力唯一声明，目前不存在 entitlement/quota 查询能力。context.get 不返回额度。CLI usage/stats 属于本机应用统计，不等于账号套餐。

## 建议上游新增的最小能力（提案，非现有 API）

- `usage.getAccountQuota({sessionId})`：只读查询当前会话有效账号套餐。宿主解析当前账号、地区、团队项目与订阅类型；插件不能提交账号凭证、任意 URL 或账号 ID。
- `usage.onDidChangeAccountQuota(callback)`：当前账号/项目/套餐切换、额度更新、退出登录时通知插件重新读取。宿主负责 in-flight 合并及刷新节流。
- 返回最小投影：`state`（ready/unavailable/no-plan/signed-out）、不透明的 scopeRevision、providerId、planKind、sampledAt、limits（窗口标识、剩余额度百分比、重置时间、可选总量/剩余量）、stale。不得返回 OAuth/API Key、用户 ID、完整账号材料、HTTP 响应或账户隐私详情。
- 额度数值和周期映射沿用宿主 UsageQuotaSnapshot / UsageMcpQuotaSnapshot；不要把独立 TIME_LIMIT 和账号 MCP 汇总额度混为一类。Start Plan 与团队套餐分别投影。
- 网关必须根据受信任的 workbench 会话作用域解析来源；使用现有 entitlement owner，不另建私有认证服务；账号切换或退出立即失效，旧异步结果不得覆盖新身份。
- 权限建议：明确声明只读额度访问并由宿主决定授权政策；无授权/旧宿主返回不可用。

## 客户端插件接入步骤

宿主正式发布该能力并确认真实 schema 后再编写适配器；不提前调用虚构的能力名称。account 模式仅显示原生来源，原生不可用时不回退到独立套餐。auto 的现有独立配置逻辑保持兼容，待真正的原生 API 可用后再调整优先级。

## 验收

- 已登录国内/国际个人套餐：与 ZCode 原生面板的额度及重置时间一致。
- 同 provider ID 的个人/团队、不同团队项目以及账号切换正确隔离；退出登录不显示旧数据。
- 429/网络错误显示状态和数据时间，不把旧额度当实时值。
- 旧宿主明确显示未支持；不请求独立接口、不读凭据文件。
- 不改变 app.asar 哈希，不新增注入、私有 IPC、客户端写入。

## 当前状态

v0.6.1 完成来源隔离、配置和诊断；**账号额度实际读取仍受宿主能力阻塞**。本文件供上游能力申请和后续开发，不表示上游已接受或发布接口。
