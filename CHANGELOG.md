# 📝 Changelog

> 本项目的所有显著变更都会记录在此。版本遵循 [SemVer 2.0](https://semver.org/)。
> 格式基于 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

---

## [Unreleased]

### Added（v0.2 β — Tauri Companion shell）

- **`packages/companion/`** — Tauri 2.x cross-platform shell（intranet-only，无登录）
  - 5 端代码共享：Windows / macOS / Linux / Android / iOS（同一份 React + Vite 前端）
  - Rust 后端（`src-tauri/`）：`tauri-plugin-deep-link` 处理 `agentwatch://pair?p=...` URL
  - 9 个 IPC command：`generate_peer_id` / `generate_x25519_keypair` / `generate_ed25519_keypair` / `store_secret` / `load_secret` / `delete_secret` / `wipe_all` / `relay_rpc_ping`
  - Keystore 写到 `app_data_dir()/keystore.json`（v0.3 升级 OS keyring）
  - 前端 React 19 + Vite，3 屏：Pair / Home / Approval
  - `tauri-plugin-deep-link` 自动注册 `agentwatch://` scheme
  - Android / iOS / Windows / macOS 完整 icon set 自动生成（`cargo tauri icon`）
- **Tauri 工具链**（老板机器本机已装好）：
  - Rust 1.98.0 stable + GNU 工具链（用 w64devkit 的 GCC）
  - tauri-cli 2.11.4
  - 占位图标生成器（`scripts/gen-source-icon.cjs`）
- monorepo 根 `pnpm companion` 一键起 Tauri dev
- `pnpm-workspace.yaml` 加 `companion/src-tauri` 注释（cargo 管，不归 pnpm 管）

### Notes

- **Crypto 占位**：`x25519_pub_from_seed` 和 `ed25519_keypair_from_seed` 在 `commands.rs` 返回零（v0.3 接 `x25519-dalek` + `ed25519-dalek`）
- **Android SDK 还没装**（需要 ~1.5h + ~10GB），`tauri android dev` 留给 v0.3；目前只跑桌面端
- **iOS** 需要 macOS，Windows 上不能构建 iOS
- **FCM / APNs 推送**：v0.2 β 还是 Web Push（PWA），native 推送 v0.3

---

## [Unreleased]

### Added（v0.2 β — 真实后端实现）

- **daemon 真实实现**：
  - crypto-engine：X25519 / Ed25519 / ChaCha20-Poly1305 AEAD / HKDF / blake3 全部基于 @noble 真实现（RFC §4）
  - hook-server：POST /permission 支持 **Claude Code + opencode 双协议**（RFC §5.1），POST /simulate 开发助手
  - opencode adapter：真实安装 `~/.opencode/plugins/agentwatch.ts` 审批插件（`tool.execute.before` 拦截），discover 扫描会话目录（RFC §8.4）
  - CLI：`start` / `stop` 真实实现（PID 文件 + SIGTERM 优雅退出）
- **relay 真实实现**：
  - `relay/src/server.ts` 自托管 Node 服务（HTTP + wss，端口 8787）
  - wss 注册握手 + 实时帧转发（`{v, from, to, ts, blob, nonce}`，RFC §6.2）
  - 离线缓存（10 min TTL）+ 重连 drain 补发
  - 32 个 vitest 用例全绿
- **PWA 真实实现**：
  - Web Crypto（ECDH P-256 + AES-GCM + HKDF）/ 原生 WebSocket 重连 / IndexedDB 持久化
  - Pair 流程真实可用（QR 扫描 + SAS 校验 + 密钥落盘）
  - `public/sw.js` 手写 Service Worker：push 通知 + Allow/Deny 动作按钮（RFC §6.3）
  - vite-plugin-pwa（injectManifest 策略）
- 根 `start-all.ps1` 一键启动脚本 + `package.json` start:* scripts + concurrently

### Changed

- 版本标记：`0.1.0-alpha` → `0.2.0-beta`（daemon / relay / pwa / adapter-sdk 各包）
- vite.config.ts 启用 VitePWA（injectManifest + 手写 sw.js，零 workbox 依赖）
- 全 monorepo vitest 通过（relay 32 / daemon 22 + 14 todo）

### Notes

- **opencode 已优先完成**（老板机器装有 opencode-ai@1.18.23）：真实审批插件 + daemon hook 集成
- **Claude Code 适配器推迟到 v0.3**（老板机器未装 Claude Code CLI，协议接口已定义）
- 完整 Companion roundtrip（PWA 审批 → relay → daemon → agent）在 v0.3 实现；v0.2 β 采用 auto-allow + 开发助手
- Cloudflare Workers 部署仍为占位（v0.3 + Durable Objects）

---

## 版本说明

- **v0.1 α** — 内部 alpha，不承诺 API 稳定
- **v0.2 β** — 公测，开始稳定 API
- **v1.0** — GA，承诺 API/协议稳定
- **v1.x** — 增量
- **v2.0** — 重大架构变更（IDE 插件等）

详见 [PRD §9 路线图](./docs/product/agentwatch-prd.md#9-路线图)。
