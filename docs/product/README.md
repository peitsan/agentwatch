# 📚 AgentWatch 产品文档

> 这里存放 AgentWatch 的**需求**、**市场**、**技术方案**三类核心文档。代码层面的设计决策见 [RFC 001 §16.3 文件结构](#)。

---

## 🗂️ 文档导航

| 文档 | 作用 | 读者 | 状态 |
|------|------|------|------|
| [PRD — 产品需求文档](./agentwatch-prd.md) | 场景 / 功能 / 验收 / 路线图 | PM / 工程 / 合作方 | Draft |
| [MRD — 市场与商业文档](./agentwatch-mrd.md) | TAM / 竞品 / 商业模式 / 风险 | 决策层 / 投资人 | Draft |
| [RFC 001 — 架构设计](./agentwatch-rfc-001.md) | 系统架构 / 协议 / 数据流 / 测试策略 | 工程师 / 安全审计 | Draft |
| [RFC 002 — 会话监听与持久化基线](./agentwatch-rfc-002.md) | 产品定位修正(向日葵式聚合终端) / 日志持久化 / WSS 可靠投递 / 网络变化识别 / 手机端会话监听模型 | 工程师 / 产品 | Draft |
| [质量审计与提质路线](../roadmap/quality-audit-2026-08-26.md) | 逐模块功能完成度矩阵 / 四阶段提质路线 / 迭代追踪 | 工程师 / PM / 安全审计 | ✅ 可追踪 |

---

## 📖 阅读顺序

**新人 30 分钟了解项目**：
1. [根 README](../../README.md) — 项目是什么、为什么
2. [PRD §1-3](./agentwatch-prd.md#1-文档目的与背景) — 背景、术语、用户场景
3. [RFC 001 §3](./agentwatch-rfc-001.md#3-总体架构) — 整体架构图

**想贡献代码**：
1. [DEVELOPMENT.md](../../DEVELOPMENT.md) — 经典 SDLC 流程
2. [RFC 001 §5](./agentwatch-rfc-001.md#5-daemon-设计) — Daemon 设计
3. [CONTRIBUTING.md](../../CONTRIBUTING.md) — 如何提 PR

**想了解商业决策**：
1. [MRD §2-3](./agentwatch-mrd.md#2-市场概览) — 市场 + 用户痛点
2. [MRD §6](./agentwatch-mrd.md#6-商业模式) — 定价 + 单位经济

**安全审计**：
1. [SECURITY.md](../../SECURITY.md) — 披露政策
2. [RFC 001 §4 + §13.2](./agentwatch-rfc-001.md#4-安全协议密码学层) — 密码学协议 + 风险缓解
3. [docs/security/](../security/) — 详细密码学 spec（v1 之前补全）

---

## 🔄 文档维护

| 文档 | 维护人 | 更新频率 | 评审要求 |
|------|--------|----------|----------|
| PRD | Owner / PM | 按需 | ≥ 1 产品 + 1 工程 |
| MRD | Owner | 每季度复核 | Owner 批准 |
| RFC | Tech Lead | 重大架构变更 | ≥ 2 工程师（含 1 资深） |

修改 → 直接 PR 到 `docs/product/`，**重大变更**需在 PR 描述中引用 Issue。

---

## ❓ 文档中遇到错误？

- 错别字 / 小修 → 直接 PR
- 内容错误 / 缺漏 → 提 Issue，标签 `documentation`
- 重大分歧 → 开 Discussion
