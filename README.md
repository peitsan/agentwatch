# AgentWatch 🛰️

> **Coding Agent 的远程副驾** — 离开工位也能审批、接手、追溯 AI 编程代理的关键操作。

[![Status: v0.1 α (Draft)](https://img.shields.io/badge/status-v0.1%20α-draft-yellow)](./docs/product/agentwatch-rfc-001.md)
[![License: Apache 2.0](https://img.shields.io/badge/license-Apache%202.0-blue)](./LICENSE)
[![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen.svg)](./CONTRIBUTING.md)
[![Security: 3rd-party audited](https://img.shields.io/badge/security-3rd%20party%20audit%20planned-orange)](./SECURITY.md)

AgentWatch 是一个**跨平台 + 端到端加密**的 Coding Agent 远程控制套件：

- 🖥️ **Daemon** — 跑在你机器上的轻量守护进程，Hook 进 Claude Code / Codex / Gemini CLI / opencode
- ☁️ **Relay** — 公网中继（托管或自托管），只转发加密 blob，看不到你的内容
- 📱 **Companion** — iOS / Android / PWA 客户端，审批、接手、查看实时输出
- 🔐 **E2E 加密** — X25519 ECDH + ChaCha20-Poly1305 + Ed25519 签名，参考 [agent-pocket-daemon](https://github.com/928PJY/agent-pocket-daemon)
- 📜 **审计哈希链** — 不可篡改的 append-only 审计日志

---

## ✨ 核心场景

> 下午 3 点在咖啡厅，手机弹出通知 → 看到 Claude Code 想跑 `rm -rf node_modules && pnpm install` → 看了命令预览 + 风险等级 → 点 **Allow** → 3 秒后收到"已执行完成"推送。

- 🏃 **场景 S1** 离开工位时收到审批推送（每天 5-20 次）
- 📲 **场景 S2** 临时用手机接手任务（每周 1-3 次）
- 🪟 **场景 S3** 多任务平铺视图
- 👥 **场景 S4** 团队统一审批 + Dashboard
- 🚨 **场景 S5** 出错时紧急 Panic（3 秒内 kill 所有 agent）

---

## 🚀 快速开始（10 分钟）

> ⚠️ **v0.1 α 仍处于脚手架阶段** — 以下 Quickstart 跑通后会逐步发布。当前提交内容是 RFC 001 描述的工程骨架与初始设计。

### 先决条件

- Node.js ≥ 22
- pnpm ≥ 10
- 至少一个 Coding Agent：[Claude Code](https://docs.anthropic.com/en/docs/claude-code) / [Codex CLI](https://github.com/openai/codex) / [Gemini CLI](https://github.com/google-gemini/gemini-cli) / [opencode](https://opencode.ai)

### 安装

```bash
# 待发布；v0.1 α 期间从源码构建
pnpm install
pnpm --filter @agentwatch/daemon build
pnpm --filter @agentwatch/daemon start
```

### 配对手机

```bash
agentwatch start
# 终端显示 QR + 6 位 SAS
# 手机 Companion App 扫码 → 比对 SAS → 完成
```

完整文档：[Quickstart](./docs/product/README.md)（待补）

---

## 📚 文档

| 文档 | 用途 | 状态 |
|------|------|------|
| [PRD](./docs/product/agentwatch-prd.md) | 产品需求（场景 / 功能 / 验收） | Draft |
| [MRD](./docs/product/agentwatch-mrd.md) | 市场规模 / 商业可行性 | Draft |
| [RFC 001](./docs/product/agentwatch-rfc-001.md) | 系统架构 / 协议 / 数据流 | Draft |
| [RFC 002](./docs/product/agentwatch-rfc-002.md) | 会话监听与持久化基线(产品定位修正 / 日志持久化 / WSS 可靠投递 / 网络变化识别) | Draft |
| [DEVELOPMENT](./DEVELOPMENT.md) | 经典 SDLC 开发流程 | ✅ |
| [CONTRIBUTING](./CONTRIBUTING.md) | 如何参与贡献 | ✅ |
| [SECURITY](./SECURITY.md) | 漏洞披露 / 安全模型 | ✅ |
| [CHANGELOG](./CHANGELOG.md) | 版本变更记录 | ✅ |

---

## 🏗️ 架构

```
   Coding Agent                    Companion (iOS / Android / PWA)
   (Claude/Codex/                          ▲
    Gemini/opencode)                       │ wss (E2E encrypted)
        │                                   │
        │ hook (HTTP)                       │
        ▼                                   │
   ┌─────────┐    wss (E2E)    ┌──────────────────┐
   │ Daemon  │ ◀─────────────▶ │ Relay            │
   │ (host)  │                 │ (cloud | self)   │
   └─────────┘                 └──────────────────┘
        │                              │
        ▼                              ▼
   ~/.agentwatch/                  push (APNs/FCM/Web)
   ├── keys/    ←  OS keychain 加密
   ├── audit/   ←  哈希链 append-only
   └── policy/  ←  Always Allow 策略
```

详见 [RFC 001 §3](./docs/product/agentwatch-rfc-001.md#3-总体架构)。

---

## 🗓️ 路线图

| 阶段       | 时间     | 目标                                                                       |
| ---------- | -------- | -------------------------------------------------------------------------- |
| **v0.1 α** | 当前     | Daemon 核心 + Mac + Claude Code + E2E 中继 + iOS TestFlight（**脚手架阶段**） |
| **v0.2 β** | M2-M4    | Windows / Linux Daemon + opencode 适配 + PWA + Android TestFlight         |
| **v1.0**   | M4-M6    | 全平台 + 4 个 agent + 文档站 + 自托管 Relay + 团队 Dashboard               |
| **v1.1**   | M6-M8    | Codex / Gemini 完整支持 + IM 桥接 + 智能风险分级                            |
| **v2.0**   | M8-M12   | IDE 插件 + Marketplace + 录屏回放 + 企业 SSO                                |

---

## 🤝 参与

- 📝 改文档：直接 PR 到 `docs/product/`
- 🐛 提 Bug：用 [Bug Report 模板](../../issues/new?template=bug.md)
- 💡 提 Feature：用 [Feature Request 模板](../../issues/new?template=feature.md)
- 🔐 安全问题：见 [SECURITY.md](./SECURITY.md)，**不要**公开提 Issue

详见 [CONTRIBUTING.md](./CONTRIBUTING.md)。

---

## 📄 许可证

[Apache License 2.0](./LICENSE) — 可商用，专利授权，需保留版权。

---

## 🙏 致谢

- [agent-pocket-daemon](https://github.com/928PJY/agent-pocket-daemon) — E2E 加密中继
- [claude-control](https://github.com/Unlucko/claude-control) — PWA + 真实 PTY
- [1Password CLI](https://developer.1password.com/docs/cli/) — 设备配对
- [Tailscale SSH](https://tailscale.com/kb/1193/acl-ssh/) — 设备认证
