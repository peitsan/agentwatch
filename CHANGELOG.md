# 📝 Changelog

> 本项目的所有显著变更都会记录在此。版本遵循 [SemVer 2.0](https://semver.org/)。
> 格式基于 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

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
