# 📝 Changelog

> 本项目的所有显著变更都会记录在此。版本遵循 [SemVer 2.0](https://semver.org/)。
> 格式基于 [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)。

---

## [Unreleased]

### Added（v0.1 α 初始脚手架）

- 项目仓库初始化（README / LICENSE / CONTRIBUTING / SECURITY / CHANGELOG / DEVELOPMENT）
- 文档归档：PRD / MRD / RFC 001
- `packages/daemon` Node 22 + TypeScript 骨架（含 CLI 入口、AgentAdapter 抽象、4 个 Coding Agent 适配器占位）
- `packages/pwa` React 19 + Vite 骨架（含 5 个 page 占位）
- `packages/ios` Swift + SwiftUI 包结构（Xcode 描述符）
- `packages/android` Kotlin + Compose 包结构（Gradle 描述符）
- `packages/adapter-sdk` `@agentwatch/agent-adapter-sdk` 公共接口
- `relay` Cloudflare Workers 骨架 + Docker Compose
- `docs/security/` 密码学协议 spec 占位
- `.github/workflows/`：ci.yml（三平台 matrix）+ e2e.yml（Playwright）+ release.yml
- `.github/ISSUE_TEMPLATE/`：bug / feature / security
- `.github/PULL_REQUEST_TEMPLATE.md` + `CODEOWNERS`
- 经典 SDLC 开发流程文档（DEVELOPMENT.md）

### Notes

- 这是 v0.1 α 的**首次提交**，全部为脚手架占位
- 下一里程碑：v0.1 α → 真正能跑 Claude Code + iOS 配对（见 [RFC 001 §9 路线图](./docs/product/agentwatch-rfc-001.md#9-性能与可靠性)）

---

## 版本说明

- **v0.1 α** — 内部 alpha，不承诺 API 稳定
- **v0.2 β** — 公测，开始稳定 API
- **v1.0** — GA，承诺 API/协议稳定
- **v1.x** — 增量
- **v2.0** — 重大架构变更（IDE 插件等）

详见 [PRD §9 路线图](./docs/product/agentwatch-prd.md#9-路线图)。
