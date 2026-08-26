# AgentWatch iOS

> v0.1 α 脚手架 — 详细设计见 [`docs/product/agentwatch-rfc-001.md` §7.2](../../docs/product/agentwatch-rfc-001.md)

iOS Companion App，承袭 agent-pocket 的 iOS 实现思路（CryptoKit + APNs + Background URLSession），为 AgentWatch 增加多 agent session 与 self-host Relay 扫码配置能力。

## 状态

- 版本：v0.1 α（scaffold only）
- 平台：iOS 17+
- 语言：Swift 5.10+（strict concurrency, async/await, `@Observable`）
- 真实加密 / 联机逻辑：留待后续版本实现，本仓库仅占位

## 包结构

```
packages/ios/
├── Package.swift                  # Swift Package（共享代码 AgentWatchKit）
├── project.yml                    # XcodeGen 配置
└── AgentWatch/
    ├── App/                       # @main、APNs、Info.plist
    ├── Features/                  # Pairing / Home / Session / Approval
    ├── Core/                      # Crypto / Networking / Storage / Push
    ├── Shared/                    # 跨端共享类型（MessageEnvelope 等）
    └── Resources/                 # Assets / Localizable
```

## 关键设计

| 主题 | 选型 | 理由 |
| ---- | ---- | ---- |
| 密码学 | CryptoKit（Curve25519 / ChaChaPoly / Ed25519） | 系统原生，免 libsignal |
| 状态管理 | `@Observable`（iOS 17+ Observation framework） | 比 ObservableObject 更细粒度 |
| 网络 | `URLSessionWebSocketTask` | 替代第三方 WebSocket 库 |
| 凭据存储 | Security framework / Keychain | 私钥落 Secure Enclave 友好的 keychain class |
| 推送 | APNs（`remote-notification` background mode） | RFC §6.1 描述的 wake 路径 |

## 构建

```bash
# 1. 安装 XcodeGen（首次）
brew install xcodegen

# 2. 生成 Xcode 工程
cd packages/ios
xcodegen generate

# 3. 在 Xcode 中打开
open AgentWatch.xcodeproj
# 或命令行：
#   xcodebuild -project AgentWatch.xcodeproj -scheme AgentWatch \
#              -destination 'platform=iOS Simulator,name=iPhone 15' build
```

> 本目录 **不** 提交 `AgentWatch.xcodeproj` 与 `*.xcworkspace`，由 XcodeGen 现生成。
> CI 注入真实 `DEVELOPMENT_TEAM` / `aps-environment` 后再做 device 签名。

## 与 RFC 的对应

- §6 协议：见 `AgentWatch/Shared/MessageEnvelope.swift`
- §7.1 PWA 跨端：iOS 走 CryptoKit 替代 Web Crypto；语义保持一致
- §7.2 iOS：本文档落点
- §8 Hook 协议：App 端只消费，不直接接 hook

## 已知留空

- 所有 `fatalError("not implemented in v0.1 α")` 函数体
- 真实 APNs `.p8` token 注入
- Adaptive icon 实际图片
- Localizable 仅 5 个 key
