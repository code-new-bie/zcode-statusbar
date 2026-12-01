# ZCode Statusbar 0.9.2 验收记录

记录日期：2026-12-01。测试基线：[e25254c](https://github.com/code-new-bie/zcode-statusbar/commit/e25254cacc15c348546acac4713641160acaa3cc)。本次记录和 CI 矩阵调整不改变插件运行代码或版本。

## 自动化证据

[GitHub Actions 46588413781](https://github.com/code-new-bie/zcode-statusbar/actions/runs/46588413781)：四组测试分别 45/45 通过、0 失败、0 跳过；package job 成功；publish-candidate job 跳过（未手动触发）。

| OS | Node | Tests | 50k fixture: light / detail (ms) |
|---|---|---:|---:|
| Windows | 22.13.0 | 45/45 | 44.8 / 215.0 |
| Windows | 22.x | 45/45 | 41.5 / 257.3 |
| Ubuntu | 22.13.0 | 45/45 | 73.9 / 337.8 |
| Ubuntu | 22.x | 45/45 | 76.3 / 320.9 |

[安装包及 SHA256SUMS artifact](https://github.com/code-new-bie/zcode-statusbar/actions/runs/46588413781/artifacts/15457518913)。以上是合成数据上的 CI 测量，不是实际客户端性能 SLA。后续矩阵增加 Node 24.9.0，结果待新的 CI。

## 用户提供的实机证据

用户在 Windows 上运行 `node .\plugins\zcode-native-meter\cli.mjs --verify`，报告插件 0.9.2、Node 24.9.0、database.state=compatible、missing=[]、9 个 optional 字段全部为 true：sessionTree、model、provider、cache、reasoning、tps、ttft、mainTurn、toolUsage。

输出 asar.state=not-checked；Node 内置 SQLite 发出 ExperimentalWarning，未报告数据库检测错误。这仅为用户提供的 CLI 结构检查证据，不认证宿主运行时、数据精度或此前的 ASAR 状态。未记录真实路径、账号、凭据、会话内容或数据库行。

## 实机门禁状态

| 检查 | 状态 | 证据 |
|---|---|---|
| CLI 能力和数据库必需字段 | PASS | 用户提供的 0.9.2 --verify 输出 |
| 可选字段存在性 | PASS | 9/9 |
| 安装前后 ASAR 哈希一致 | NOT TESTED | 尚无基准与对比哈希 |
| 0.9.2 客户端安装、升级及配置保留 | NOT TESTED | 尚无本版本实际宿主证据 |
| 原生上下文、生成速度、缓存和子会话对比 | NOT TESTED | 字段存在不代表统计值准确 |
| 多会话、多周期、主题及手动刷新 | NOT TESTED | 待实际操作 |
| 归档与删除后保留 | NOT TESTED | CI 模拟已通过；仅使用测试会话 |
| 独立套餐额度 | NOT TESTED | 有专用测试 Key 时检查；否则记录未测试 |
| 30 分钟实际运行 | NOT TESTED | 待观察 |
| 禁用/卸载与升级回归 | NOT TESTED | 待验证 |
| 公开发布许可确认 | PENDING | 未指定开源许可证 |

账号套餐自动读取仍不在稳定版范围内。不使用 ASAR 补丁、UI Automation 或私有登录凭据。

## 结论与下一步

保持 0.9.2 候选版，不宣称 1.0.0 已通过真实客户端验收。按 [WINDOWS-VERIFICATION.md](WINDOWS-VERIFICATION.md) 完成剩余测试。候选版发行可在全矩阵 CI 通过后由仓库维护者手动触发；尚未建立 GitHub Release。正式发行另需验收及发布许可确认。
