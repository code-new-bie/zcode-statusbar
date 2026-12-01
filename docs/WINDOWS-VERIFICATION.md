# Windows 实机验收指南

适用：ZCode 4.0.0 与本仓库 0.9.2 候选版。先解压 CI 产出的市场 ZIP，在解压后的目录执行 PowerShell 命令。需要独立 Node.js 22.13.0+；这不是宿主运行时认证。

## 1. 核对安装包

在包含 zcode-statusbar-0.9.2.zip 与 SHA256SUMS 的目录：

```powershell
Get-FileHash .\zcode-statusbar-0.9.2.zip -Algorithm SHA256
Get-Content .\SHA256SUMS
```

手动比较两个 SHA-256；不一致时不要安装。安装仍使用 README 的 ZCode 插件市场命令。

## 2. 安装或更新前记录客户端哈希

将下方路径替换为实际 ZCode 安装目录内 resources/app.asar。保持客户端版本和安装路径相同，避免客户端自动升级干扰比较。

```powershell
$asar = 'C:\实际安装目录\resources\app.asar'
$baseline = (Get-FileHash -LiteralPath $asar -Algorithm SHA256).Hash
node .\plugins\zcode-native-meter\cli.mjs --verify --asar $asar
```

命令只读取数据库表结构和指定 ASAR 文件，输出版本、可用字段和哈希，不导出数据库行、不读取凭据、不创建归档、不联网。非默认数据库可附加 `--db "实际数据库路径"`。

## 3. 更新后重新核对

在同一个 PowerShell 会话内运行：

```powershell
node .\plugins\zcode-native-meter\cli.mjs --verify --asar $asar --expected-sha256 $baseline
$LASTEXITCODE
```

预期 database.state=compatible，asar.state=match，退出码 0。missing 列出不兼容字段，optional 显示可选能力；不支持的字段不等于必需字段缺失。asar.state=not-checked 表示没有指定 ASAR，不能用于证明文件不变。哈希一致只证明两次读取的 ASAR 内容相同，不证明所有宿主文件都未改变。若为 mismatch，停止验收，核对 ZCode 是否自行升级；不运行自动修复。

## 4. 完成实际插件测试

按 [RELEASE-CHECKLIST.md](RELEASE-CHECKLIST.md) 测试原生底栏、会话切换、压缩、子会话、主题、归档及至少 30 分钟使用。无专用套餐 Key 时保留关闭并标注未测试。不要删除真实会话，也不要上传用量明细或密钥。

验收记录建议仅包含：客户端版本、插件版本、哈希是否一致、schema 状态、上述各项 pass/fail/not-tested 以及不含敏感内容的错误描述。

## 候选发行

GitHub Actions → CI → Run workflow（main）→ 勾选 publish_candidate。全部矩阵测试和 ZIP 校验均成功后才发布 0.x GitHub prerelease。重复版本不覆盖已发布的 Release；新修复必须提升版本。该流程不发布 1.0.0 或其他正式版本。正式发布仍按验收清单决定。
