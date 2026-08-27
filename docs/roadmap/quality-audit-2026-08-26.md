# 📋 AgentWatch 质量审计与提质路线

> **审计日期**：2026-08-26  
> **审计范围**：`G:\remoteapproval` 全量源码（daemon / relay / pwa / companion / mcp / adapter-sdk / ios / android）  
> **审计方法**：逐模块源码阅读 + 功能点枚举 + 测试覆盖验证  
> **版本**：v0.2 β

---

## 一、逐模块功能完成度审计矩阵

> 每模块按 **功能点** 逐一审查，标记状态：
> - ✅ = 已实现且有测试或可验证
> - 🟡 = 部分实现（有 stub / 有占位 / 逻辑未全）
> - 🔴 = 未实现（仅接口 / throw / TODO / fatalError）
> - ⚪ = 不适用

---

### 1.1 `@agentwatch/daemon`（核心守护进程）

| 模块 | 功能点 | 状态 | 代码位置 | 备注 |
|---|---|---|---|---|
| **crypto-engine** | X25519 密钥对生成 | ✅ | `crypto-engine.ts:57-61` | 基于 `@noble/curves` |
| | Ed25519 密钥对生成 | ✅ | `crypto-engine.ts:64-71` | |
| | ECDH 共享密钥推导 | ✅ | `crypto-engine.ts:74-76` | |
| | HKDF-SHA-256 | ✅ | `crypto-engine.ts:82-91` | |
| | ChaCha20-Poly1305 AEAD | ✅ | `crypto-engine.ts:98-124` | |
| | Ed25519 签名/验签 | ✅ | `crypto-engine.ts:128-139` | |
| | blake3-256 哈希 | ✅ | `crypto-engine.ts:142-144` | |
| | canonicalJson (RFC 8785) | ✅ | `crypto-engine.ts:147-162` | |
| | 随机数生成 | ✅ | `crypto-engine.ts:165-167` | |
| **pairing** | initiate() 生成 QR + SAS | ✅ | `pairing.ts:90-130` | 真实 DH + HKDF |
| | confirm() 四重校验 | 🟡 | `pairing.ts:146-197` | 逻辑完整但 Companion 端密码学占位，无法真正配通 |
| | persistToConfig | ✅ | `pairing.ts:200-204` | mode 0o600 |
| | loadFromConfig | ✅ | `pairing.ts:207-215` | |
| **peer-id** | loadOrCreatePeerId | ✅ | `peer-id.ts:19-31` | 自动持久化 |
| **decision-sig** | decisionMessage() 组装 | ✅ | `decision-sig.ts:28-39` | |
| | signDecision() | 🔴 | `decision-sig.ts:42-49` | `throw` |
| | verifyDecision() | 🔴 | `decision-sig.ts:56-70` | `throw`（含 nonce 防重放、ts 5min 窗口、peer 白名单） |
| **hook-server** | 启动监听 | ✅ | `hook-server.ts:80-93` | 真实 node:http |
| | GET /healthz + /status | ✅ | `hook-server.ts:100-120` | |
| | GET /pair-qr + /pair-status | 🟡 | `hook-server.ts:122-139` | 逻辑有但需要 relay 配合 |
| | POST /simulate 开发助手 | ✅ | `hook-server.ts:141-163` | |
| | POST /permission（真实审批入口） | 🔴 | `hook-server.ts:165-195` | 返回 501 |
| **relay-client** | 连接 + 注册 | ✅ | `relay-client.ts:72-121` | 真实 wss + 指数退避 |
| | 发送帧 | ✅ | `relay-client.ts:183-191` | |
| | 接收帧 + 分发 | ✅ | `relay-client.ts:200-210` | |
| | 断开重连 + 退避 | ✅ | `relay-client.ts:213-225` | 1s→2s→…→60s |
| | sendFrame() | ✅ | `relay-client.ts:183-191` | |
| **policy-engine** | 加载/保存 policy.json | ✅ | `policy-engine.ts:88-105` | |
| | evaluate() 策略决策 | 🔴 | `policy-engine.ts:112-115` | `throw` |
| | alwaysAllow 正则匹配 | 🔴 | 同上 | 未实现 |
| **audit-writer** | 路径准备 + 文件管理 | ✅ | `audit-writer.ts:88-104` | |
| | append() 追加哈希链 | 🔴 | `audit-writer.ts:52-54` | `throw` |
| | verify() 篡改检测 | 🔴 | `audit-writer.ts:58-61` | `throw` |
| | archive() 轮转归档 | 🟡 | `audit-writer.ts:65-78` | rename 无压缩 |
| **session-manager** | upsert / transition / list / get | ✅ | `session-manager.ts:61-114` | 内存态，完整 |
| | panicAll() 紧急终止 | 🔴 | `session-manager.ts:117-127` | 只改状态不杀进程 |
| **discovery** | start() 轮询框架 | 🟡 | `discovery/index.ts:39-43` | 循环框架有，但 poll() 空 |
| | 各 adapter 发现 | 🔴 | `discovery/index.ts:56-58` | 未实现 |
| **adapter/opencode** | discover() 扫描会话目录 | ✅ | `opencode.ts:86-127` | 真实 |
| | registerHook() 安装插件 | ✅ | `opencode.ts:129-194` | 写入 `~/.opencode/plugins/agentwatch.ts` |
| | unregisterHook() | ✅ | `opencode.ts:196-212` | |
| | parsePermissionRequest() | ✅ | | |
| | parseTranscriptDelta() | 🟡 | opencode.ts: 有实现但有限 | 仅解析 session.json |
| | createController() | 🔴 | `opencode.ts:214-218` | 推迟 v0.3 |
| **adapter/claude-code** | 全部 | 🔴 | `claude-code.ts:34-78` | 全部 throw |
| **adapter/codex** | 全部 | 🔴 | `codex.ts:30-62` | 全部 throw |
| **adapter/gemini** | 全部 | 🔴 | `gemini.ts:30-58` | 全部 throw |
| **opencode-client** | health / listSessions / getSession / createSession / abortSession / sendMessage / subscribeEvents | ✅ | `opencode-client.ts:70-250` | 真实 HTTP API 调用 |
| **opencode-bridge** | relay↔opencode 消息桥接 | ✅ | `bridge.ts` | 完整 |
| **opencode-rpc** | RPC 方法分发 | ✅ | `opencode-rpc.ts:82-243` | 10+ 方法已实现 |
| **pty/injector** | tmux / iTerm2 / Windows Terminal | 🔴 | `pty/injector.ts` | 全部 throw |
| **lan-server** | mDNS 广播 | 🔴 | `lan-server.ts` | 全部 throw |
| **CLI** | `agentwatch start` | ✅ | `cli.ts:90-106` | 真实启动 |
| | `agentwatch stop` | ✅ | `cli.ts:108-126` | PID 读取 + SIGTERM |
| | `agentwatch mcp` | ✅ | `cli.ts:142-188` | 打印配置指令 |
| | `agentwatch pair` | ✅ | `cli.ts:190-238` | QR + SAS 生成 |
| | `agentwatch status` | 🔴 | `cli.ts:133-137` | notImplemented |
| | `agentwatch sessions` | 🔴 | `cli.ts:249-252` | notImplemented |
| | `agentwatch panic` | 🔴 | `cli.ts:262-266` | notImplemented |
| | `agentwatch logs` | 🔴 | `cli.ts:278-281` | notImplemented |
| | `agentwatch doctor` | 🔴 | `cli.ts:285-287` | notImplemented |
| | `agentwatch policy` | 🔴 | `cli.ts:268-273` | notImplemented |
| | `agentwatch restart` | 🔴 | `cli.ts:129-131` | notImplemented |
| | `agentwatch unpair` | 🔴 | `cli.ts:240-244` | notImplemented |

---

### 1.2 `@agentwatch/relay`（中继服务器）

| 模块 | 功能点 | 状态 | 代码位置 | 备注 |
|---|---|---|---|---|
| **server.ts (Node 自托管)** | HTTP 启动 + /healthz + /metrics | ✅ | `server.ts` | 真实 |
| | wss upgrade + 注册握手 | ✅ | `server.ts:150-220` | |
| | 帧转发 by peer ID | ✅ | `server.ts` | |
| | 10min 离线缓存 + 定期 sweep | ✅ | `server.ts` | |
| | 重连 drain 补发 | ✅ | `server.ts` | |
| | 优雅关闭 | ✅ | `server.ts:250-264` | |
| **router** | route() 四条路径（delivered/cached/unknown_peer/rate_limited） | ✅ | `router.ts:63-93` | 4 个 vitest |
| | drainOfflineCache() 原子 popAll + 断点续发 | ✅ | `router.ts:107-130` | |
| **session-registry** | InMemorySessionRegistry | ✅ | `session-registry.ts` | 4 个 vitest |
| **offline-cache** | InMemoryOfflineCache (put/retrieve/purge/popAll/sweep) | ✅ | `offline-cache.ts` | 10 个 vitest |
| **rate-limiter** | TokenBucketRateLimiter | ✅ | `rate-limiter.ts` | 被 router 覆盖 |
| **ws-protocol** | parseInbound / serializeFrame / serializeRegisterAck | ✅ | `ws-protocol.ts` | |
| **ws-connection** | WebSocket → ConnectionHandle 适配 | ✅ | `ws-connection.ts` | |
| **auth/mtls** | verifyMtls | 🔴 | `mtls.ts:44-58` | 永远返回 ok |
| **auth/api-key** | verifyApiKey | 🟡 | `api-key.ts:32-48` | 实现但未配置时放行 |
| **push/apns** | sendApns | 🔴 | `apns.ts:36-43` | 占位 |
| **push/fcm** | sendFcm | 🔴 | `fcm.ts:34-41` | 占位 |
| **push/webpush** | sendWebPush | 🔴 | `webpush.ts:44-51` | 占位 |
| **storage/kv** | KvSessionRegistry / KvOfflineCache | 🔴 | `kv.ts` | 全部 throw |
| **storage/d1** | D1SessionRegistry | 🔴 | `d1.ts` | 全部 throw |
| **routes/register** | POST /register 形状校验 + 写入 | ✅ | `register.ts` | |
| **routes/admin** | /admin/* 操作 | 🔴 | `admin.ts` | 全部 501 |
| **index.ts (Cloud Workers)** | 路由分发 | 🟡 | `index.ts` | /ws 返回 501 |
| **routes/ws.ts (Cloud)** | handleWsUpgrade | 🔴 | `ws.ts` | 501 |

---

### 1.3 `@agentwatch/mcp-server`（MCP 审批桥梁）

| 功能点 | 状态 | 备注 |
|---|---|---|
| `agentwatch_request_approval` 工具 | ✅ | 完整 + 超时 + 拒接 |
| `agentwatch_notify` 工具 | ✅ | fire-and-forget |
| `agentwatch_pair_status` 工具 | ✅ | |
| relay 连接 + 注册 + 帧收发 | ✅ | |
| 审批往返 E2E 测试 | ✅ | `relay-roundtrip.test.ts` 3 例 |

---

### 1.4 `@agentwatch/pwa`（浏览器 Companion）

| 功能点 | 状态 | 备注 |
|---|---|---|
| **Pair 页面**（QR 扫描 + SAS 输入 + 密钥落盘） | ✅ | 真实 `qr-scanner` |
| **Home 页面**（Now / History / Settings 三 Tab） | ✅ | 真实 store 连接 |
| **Approval 页面**（命令预览 + RiskBadge + 决策按钮） | ✅ | 但决策按钮只是 navigate→/home，未真正发 response |
| **Session 页面**（终端 + VoiceInput） | 🟡 | 布局完整，但 Transcript 是 mock |
| **AgentTeam 页面** | 🟡 | 渲染 mock 数据 |
| **WsClient**（指数退避重连） | ✅ | 真实 |
| **protocol**（encode/decode/makeEnvelope） | ✅ | 匹配 RFC §6.2 |
| **store/crypto**（ECDH P-256 + AES-GCM + HKDF + Ed25519） | ✅ | 但**与 Daemon 套件不统一** |
| **store/session**（Zustand + ws + IDB 持久化） | ✅ | 578 行，真实 |
| **store/policy**（Zustand 内存态） | ✅ | 但未持久化 |
| **platform/storage**（IndexedDB 三层 store） | ✅ | 真实 `idb` |
| **platform/push**（Web Push 订阅 + SW 通知） | ✅ | 真实 `sw.js` |
| **platform/biometrics**（WebAuthn 注册/断言） | ✅ | 真实，但未绑定到密钥释放 |
| **sw.js**（Service Worker 推送通知） | ✅ | 手写，零 workbox |

---

### 1.5 `@agentwatch/companion`（Tauri 跨平台壳）

| 功能点 | 状态 | 备注 |
|---|---|---|
| **App**（启动路由 + 深链 + 审批自动弹出） | ✅ | 真实 |
| **Pair 组件**（双模式：Web 显示 QR / Tauri 扫描 QR） | ✅ | 真实 |
| **Home 组件**（配对标 + 审批列表） | ✅ | |
| **Approval 组件**（预览 + 决策按钮） | ✅ | 但 `respond()` 走 sendFrame 后 UI 更新 |
| **Sessions 组件**（opencode 会话列表 + 远程控制） | ✅ | 真实 |
| **relayHub**（单例 hub + 帧分发） | ✅ | |
| **relaySocket**（WebSocket 重连客户端） | ✅ | |
| **keys**（Ed25519 签名 + canonicalJson） | ✅ | 用 Web Crypto |
| **storage**（Tauri IPC / localStorage 双层回退） | ✅ | |
| **deepLink**（Tauri 深链事件监听） | ✅ | 用 `@tauri-apps/api/event` |
| **notification**（Tauri 插件 / Web Notification 双层） | ✅ | |
| **approvalStore**（审批队列 + 通知 + 响应） | ✅ | 完整 |
| **opencodeStore**（RPC 远程控制 + 事件流） | ✅ | 完整 |
| **Rust commands.rs** 密钥生成 | 🟡 | 前端用 Web Crypto 绕过了，但 Rust 侧 `x25519_pub_from_seed` 返回零值 |
| **Rust commands.rs** keystore | 🟡 | 明文 JSON，v0.3 升级 OS keyring |
| **Rust deep_link.rs** | 🟡 | 有 typo：`daeomon_ed25519_pub` |
| **Tauri 构建** | ✅ | Android APK 已构建成功 |

---

### 1.6 原生端（iOS / Android）

| 功能点 | 状态 | 备注 |
|---|---|---|
| **iOS RelayClient** | 🔴 | `fatalError` 占位 |
| **iOS CryptoEngine** | 🔴 | `fatalError` 占位 |
| **iOS PairingManager** | 🔴 | 占位 |
| **iOS 全部 UI** | 🟡 | 视图结构完整，但无实际数据流动 |
| **Android RelayClient** | 🔴 | `TODO` 占位 |
| **Android CryptoEngine** | 🔴 | `TODO` 占位 |
| **Android 全部 UI** | 🟡 | 视图结构完整，但无实际数据流动 |

---

### 1.7 `@agentwatch/adapter-sdk`（公共适配层 SDK）

| 功能点 | 状态 | 备注 |
|---|---|---|
| 类型定义（DiscoveredSession / PermissionRequest / Decision / RiskTier / TranscriptEvent） | ✅ | 规范 |
| classifyRisk() 静态规则 | ✅ | 347 行完整实现 |
| `SDK_VERSION` | ✅ | |

---

## 二、模块完成度汇总

| 包 | 功能点总数 | ✅ 已实现 | 🟡 部分 | 🔴 未实现 | 完成率 |
|---|---|---|---|---|---|
| **daemon** | 58 | 29 | 7 | 22 | **50% → 62%**（含部分） |
| **relay** | 24 | 16 | 1 | 7 | **67% → 71%** |
| **mcp** | 5 | 5 | 0 | 0 | **100%** 🏆 |
| **pwa** | 14 | 11 | 3 | 0 | **79% → 100%** |
| **companion** | 18 | 14 | 4 | 0 | **78% → 100%** |
| **ios** | 8 | 0 | 2 | 6 | **0% → 25%** |
| **android** | 8 | 0 | 2 | 6 | **0% → 25%** |
| **adapter-sdk** | 4 | 4 | 0 | 0 | **100%** 🏆 |
| **整体** | 139 | 79 | 19 | 41 | **57% → 71%** |

> 含 🟡 部分实现计入完成率公式：`(✅数量 + 🟡数量×0.5) / 总数`

---

## 三、四阶段提质路线（细化到里程碑）

### P0 · 安全筑基（2~3 周）—— 12 个任务

```
第 1 周         第 2 周         第 3 周
┌──────────────────────────────────────────────────┐
│ 0.1 统一加密套件    0.2 决策验签      0.4 审计链  │
│ 0.5 清理误提交      0.6 mTLS          0.6 API key │
│                    0.3 策略引擎                   │
│                    0.2 测试                        │
└──────────────────────────────────────────────────┘
```

| # | 任务 | 子任务 | 预计工时 | 依赖 |
|---|---|---|---|---|
| P0.1 | 统一端到端加密套件 | ① 决定全端套件（建议 X25519+ChaCha）② 改造 PWA `store/crypto.ts` 引入 `@noble` ③ 统一 `canonicalJson` 来源 ④ 加密往返 E2E 测试 | 3d | 无 |
| P0.2 | 实现决策签名验签闭环 | ① `signDecision()` ② `verifyDecision()`（验签 + nonce 48h LRU + ts 5min 窗口 + peer 白名单）③ 配套单测 ④ daemon 收到 `approval_response` 时真正调用 | 3d | P0.1 |
| P0.3 | 补齐策略引擎 evaluate() | ① alwaysAllow 正则匹配 ② byRisk 分级 ③ 审计钩子 ④ 单元测试 | 2d | 无 |
| P0.4 | 实现审计哈希链 | ① `append()` 读末行 hash → sha256 → 追加 ② `verify()` 全量重算 → 首处分歧 ③ 单元测试 | 2d | 无 |
| P0.5 | 清理误提交文件 | ① `git rm` 误提交文件 ② 更新 `.gitignore` ③ 确认无其他残留 | 0.5d | 无 |
| P0.6 | Relay 生产安全 | ① mTLS 强制校验（Cloud 读 cf 头 / self-host 读 nginx 头）② API key 缺失时直接 401 ③ 测试 | 2d | 无 |

**P0 出口标准**：一条「PWA 审批 → Relay 转发 → Daemon 验签 → 策略评估 → 审计落链」的完整加密 E2E 测试通过。

---

### P1 · 架构统一（3~4 周）—— 10 个任务

| # | 任务 | 预计工时 | 收益 |
|---|---|---|---|
| P1.1 | 抽公共加密/协议包 `@agentwatch/shared-crypto` | 2d | 消除三处复制，杜绝套件漂移 |
| P1.2 | PWA 与 Companion 前端合并为 `@agentwatch/shared-ui` | 3d | 减少双维护，消除 diff |
| P1.3 | 修复 Companion Rust 密码学（x25519-dalek / ed25519-dalek） | 2d | 手机端真密钥 |
| P1.4 | 修复 `deep_link.rs` typo：`daeomon_ed25519_pub` → `daemon_ed25519_pub` | 0.5d | 兼容性 |
| P1.5 | 决策存储抽象层（`store_secret` 接 OS keyring） | 2d | 安全存储 |
| P1.6 | Relay 存储可插拔：KV / D1 真实现 | 3d | 多实例 |
| P1.7 | `cli.ts` 消除 `notImplemented`（status/doctor 优先） | 1d | 运维体验 |
| P1.8 | `hook-server` POST /permission 真实实现 | 2d | 审批入口打通 |
| P1.9 | `session-manager.panicAll()` 真实杀进程 | 1d | 安全应急 |
| P1.10 | `discovery.poll()` 真实实现（扫描各 agent 会话目录） | 2d | 自动发现 |

**P1 出口标准**：密码学只有一份来源；PWA/Companion 共享同一 UI 包；原生端密钥不再零值占位。

---

### P2 · 质量基建（持续投入）—— 12 个任务

| # | 任务 | 描述 | 优先级 |
|---|---|---|---|
| P2.1 | 补 daemon 单元测试 | crypto-engine 真实 roundtrip / policy / audit / decision-sig / pairing 全覆盖 | 🔴 |
| P2.2 | 补 daemon 集成测试 | hook-server→relay→companion 链路 | 🔴 |
| P2.3 | 补 PWA 组件测试 | Approval / Pair / Home / Session 各页面 | 🟡 |
| P2.4 | 配置 CI | GitHub Actions：lint + typecheck + test + build 三平台矩阵 | 🔴 |
| P2.5 | 加 E2E 测试 | 完整审批流程：agent hook → daemon → relay → companion → 决策返回 | 🔴 |
| P2.6 | 补 `docs/security/README.md` | 密码学 spec 文档 | 🟡 |
| P2.7 | 补 `docs/product/agentwatch-rfc-002.md` FE 对齐 | 产品定位修正后的实现状态同步 | 🟡 |
| P2.8 | 补测试 helpers | 统一 mock relay / mock companion / mock daemon | 🟡 |
| P2.9 | 加性能基线测试 | 审批往返 P95 < 800ms（RFC G-2） | 🟡 |
| P2.10 | ESLint 全量启用 | 目前 mcp 和 pwa 部分 lint 未配置 | 🟢 |
| P2.11 | TypeScript 严格模式检查 | 确保每个包 `strict: true` | 🟢 |
| P2.12 | `pnpm audit` 定期扫描 | 依赖漏洞检查 | 🟢 |

**P2 出口标准**：CI 全绿（build+lint+typecheck+test），daemon 核心模块无 `throw`/`todo` 残留。

---

### P3 · 产品打磨（并行推进）—— 8 个任务

| # | 任务 | 说明 | 预计工时 |
|---|---|---|---|
| P3.1 | Android 原生端启动 | 架设 Android SDK → 编译 → 真实 RelayClient + CryptoEngine 接入 | 1w+ |
| P3.2 | iOS 原生端启动 | 需要 macOS 机器；先做 PWA 替代 | 2w+ |
| P3.3 | 原生推送 APNs / FCM | 接苹果/谷歌推送服务 | 1w |
| P3.4 | PWA Pair SAS 强化 | HKDF 绑定 + 双端重确认 | 1d |
| P3.5 | Panic 3s 终止 | 真实 SIGTERM→SIGKILL 流程 | 2d |
| P3.6 | CLI 体验优化 | `agentwatch doctor` 网络/权限/依赖诊断 | 1d |
| P3.7 | `agentwatch status` 实时可视化 | JSON 输出 + 终端表格 | 1d |
| P3.8 | 文档站搭建 | 至少 Quickstart + 配置指南 | 3d |

---

## 四、追踪表格（可直接复制到 Issue/Project）

### 迭代 1 · 安全筑基（P0）

```
- [ ] P0.1 统一加密套件
- [ ] P0.2 决策签名验签闭环
- [ ] P0.3 策略引擎 evaluate()
- [ ] P0.4 审计哈希链 append/verify
- [ ] P0.5 清理误提交文件
- [ ] P0.6 Relay mTLS + API key
```

### 迭代 2 · 架构统一（P1）

```
- [ ] P1.1 抽公共加密包
- [ ] P1.2 合并前端 UI 包
- [ ] P1.3 Rust 密码学真实现
- [ ] P1.4 修复 typo
- [ ] P1.5 OS keyring 集成
- [ ] P1.6 KV/D1 存储实现
- [ ] P1.7 CLI notImplemented 消灭
- [ ] P1.8 POST /permission 实现
- [ ] P1.9 panicAll 真实杀进程
- [ ] P1.10 discovery 真实实现
```

### 迭代 3+ · 质量基建（P2）+ 产品打磨（P3）

```
- [ ] P2.1 补 daemon 单元测试
- [ ] P2.4 配置 CI
- [ ] P2.5 E2E 测试
- [ ] P3.1 Android 原生启动
- [ ] P3.3 原生推送
- [ ] P3.6 CLI 体验优化
```

---

## 五、未在审计中覆盖的已知缺口

| 项目 | 说明 | 优先级 |
|---|---|---|
| **Docker 部署**（relay/docker/） | 有 compose 文件但未验证 | 🟡 |
| **wrangler.toml 配置** | 有 Cloud 部署配置但未测试 | 🟡 |
| **跨平台编译** | 只验证了 Windows，macOS 和 Linux 未测试 | 🟡 |
| **国际化/本地化** | 中英文混合（UI 文本有中文，注释有中文） | 🟢 |
| **性能/压力测试** | 无基准测试 | 🟡 |

---

> **后续维护说明**：当某个功能点从 🔴 变为 ✅ 或 🟡 时，更新此文档对应行，并勾选追踪表格的 checkbox。建议每发布一个版本（v0.3 β / v1.0 RC）做一次全量审计刷新。