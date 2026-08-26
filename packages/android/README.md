# AgentWatch Android

> v0.1 α 脚手架 — 详细设计见 [`docs/product/agentwatch-rfc-001.md` §7.3](../../docs/product/agentwatch-rfc-001.md)

Android Companion App，使用 Kotlin 2.0 + Jetpack Compose + Material 3，承袭 iOS App 的多 agent session + self-host Relay 扫码配置能力。

## 状态

- 版本：v0.1 α（scaffold only）
- 平台：Android 14+（compileSdk 35，minSdk 29）
- 语言：Kotlin 2.0 + Compose 1.7
- 真实密码学 / 联机逻辑：留待后续版本实现，本仓库仅占位

## 包结构

```
packages/android/
├── settings.gradle.kts
├── build.gradle.kts                # root
├── gradle.properties
├── gradle/wrapper/                 # Gradle 8.10.2
├── app/
│   ├── build.gradle.kts
│   ├── proguard-rules.pro
│   └── src/main/
│       ├── AndroidManifest.xml
│       ├── kotlin/dev/agentwatch/app/
│       │   ├── AgentWatchApp.kt    # Application
│       │   ├── MainActivity.kt
│       │   ├── ui/                 # Compose screens + VMs
│       │   ├── core/               # crypto / networking / storage / push
│       │   └── shared/             # 跨端共享类型
│       └── res/                    # strings / themes / mipmap / xml
```

## 关键设计

| 主题 | 选型 | 理由 |
| ---- | ---- | ---- |
| 密码学 | Google Tink（X25519 / ChaCha20-Poly1305 / Ed25519） | Google 推荐、易审计 |
| 网络 | OkHttp + WebSocket | 与 daemon 端的 ws 库保持一致 |
| 凭据 | Android Keystore | 强硬件背书（StrongBox 可选） |
| 推送 | FCM | RFC §6.1 描述的 wake 路径 |
| DI | 留待 v0.2（Hilt 已在 dev 依赖占位） | v0.1 α 不引入 |
| UI | Material 3 + Compose 1.7 + 动态色（Android 12+） | 与 iOS 视觉对齐 |

## 构建

```bash
# 1. 准备 Gradle wrapper jar（首次）
cd packages/android
gradle wrapper --gradle-version 8.10.2

# 2. 编译
./gradlew :app:assembleDebug

# 3. 安装到设备
./gradlew :app:installDebug
```

> 本目录 **不** 提交 `build/` 与 `.gradle/`。`google-services.json` 需从 Firebase 控制台下载后放到 `app/`，否则 FCM 在运行时无法工作（v0.1 α 不会真正跑）。

## 与 RFC 的对应

- §6 协议：见 `shared/MessageEnvelope.kt`
- §7.3 Android：本文档落点
- §8 Hook 协议：App 端只消费

## 已知留空

- 所有 `TODO("not implemented in v0.1 α")` 函数体
- 真实 Firebase 项目 / `google-services.json`
- 各 mipmap-* 用 adaptive-icon vector 占位，未提供 PNG fallback（旧设备可能显示空白）
- ProGuard 规则仅基础集
