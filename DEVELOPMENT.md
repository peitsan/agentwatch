# 🛠️ AgentWatch 开发流程（经典 SDLC · 瀑布模型）

> 本项目采用 **经典 SDLC（Systems Development Life Cycle，瀑布模型）**，强调阶段清晰、文档驱动、评审把关。这与互联网敏捷文化有差异——但我们认为**安全敏感的远程控制系统**需要更严格的流程。

---

## 📊 阶段总览

```
  ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐    ┌──────────┐
  │  1.需求  │───▶│  2.设计  │───▶│  3.开发  │───▶│  4.测试  │───▶│  5.发布  │
  └──────────┘    └──────────┘    └──────────┘    └──────────┘    └──────────┘
       │               │               │               │               │
       ▼               ▼               ▼               ▼               ▼
   PRD/MRD         RFC/ADR         Git Branch      CI/E2E         Release Tag
   评审            评审            PR Review       报告           公告
```

每阶段有**进入条件**、**输出物**、**退出条件**。未达到退出条件不允许进入下一阶段。

---

## 阶段 1️⃣ 需求（Requirements）

**目标**：明确"做什么"和"不做什么"。

**输出物**：
- `docs/product/*-prd.md`（产品需求文档）
- `docs/product/*-mrd.md`（市场/商业文档，可选）

**流程**：
1. PM/Owner 起草初稿
2. **评审会议**（≥ 1 位产品 + 1 位工程 + 1 位安全）
3. 决议进入设计前必须列出所有"未决问题"

**退出条件**：
- [ ] 所有功能点用 P0/P1/P2 明确分级
- [ ] 验收标准可量化（不是"性能好"而是"P95 < 800ms"）
- [ ] 范围外（non-goals）显式列出
- [ ] 至少 1 位 reviewer 批准

**模板**：[`docs/product/agentwatch-prd.md`](./docs/product/agentwatch-prd.md)

---

## 阶段 2️⃣ 设计（Design）

**目标**：把"做什么"翻译成"怎么做"——协议、数据流、关键算法。

**输出物**：
- `docs/product/*-rfc-NNN.md`（技术方案）
- `docs/adr/NNNN-xxx.md`（架构决策记录，关键选择）
- `docs/security/crypto-spec.md`（密码学规范）

**流程**：
1. 工程师（Lead）起草 RFC
2. **#arch-review**（架构评审）：覆盖协议、数据流、性能、风险
3. 涉及密码学 → 同步评审安全顾问
4. 大型 RFC 必须有 **ADR 记录被否决的替代方案**

**退出条件**：
- [ ] 协议/数据流有图示
- [ ] 关键技术选型列出替代方案 + 否决理由
- [ ] 性能预算量化
- [ ] 安全风险 + 缓解措施明确
- [ ] 至少 2 位 reviewer 批准（含 1 位资深工程师）

**模板**：[`docs/product/agentwatch-rfc-001.md`](./docs/product/agentwatch-rfc-001.md)

---

## 阶段 3️⃣ 开发（Implementation）

**目标**：把 RFC 转成可运行的代码。

**分支策略**：GitHub Flow
```
main                  ← 受保护，仅通过 PR 合并
 └── feat/xxx         ← 功能分支
 └── fix/xxx          ← 修复分支
 └── docs/xxx         ← 文档分支
```

**工作流**：
1. 从 `main` 新建 `feat/issue-N-short-name` 分支
2. 开发 + **TDD 优先**（参考各包 `test/` 目录）
3. 每完成一个用户故事 → 一个 commit（Conventional Commits）
4. 推送 → CI 自动跑（lint / typecheck / test）
5. 提 PR → 填 PR 模板 → 等 review

**退出条件**：
- [ ] 所有任务完成（对照 RFC 中的功能点）
- [ ] 单测覆盖率：核心包 ≥ 80%、集成 ≥ 60%
- [ ] `pnpm -r lint typecheck test` 全绿
- [ ] PR 通过 review（≥ 1 位工程师批准）
- [ ] Squash merge 到 `main`

**PR 规范**：[`CONTRIBUTING.md`](./CONTRIBUTING.md#-pr-流程)

---

## 阶段 4️⃣ 测试（Verification）

**目标**：证明系统**真的**满足 RFC + PRD 的要求。

**测试金字塔**：
```
         ┌────────────────┐
         │  E2E (10剧本)  │  Playwright + 真 Daemon + 真 Agent
         └────────┬───────┘
        ┌─────────┴──────────┐
        │  集成 (50用例)     │  Hook ↔ Daemon ↔ Companion mock
        └─────────┬──────────┘
  ┌────────────────┴───────────────┐
  │  单元 (300+用例)              │  crypto / state machine / policy
  └────────────────────────────────┘
```

**关键 E2E 剧本**（详见 [RFC 001 §10.2](./docs/product/agentwatch-rfc-001.md#102-关键-e2e-剧本)）：
1. 配对 + SAS 校验失败
2. 正常审批 / 拒绝审批
3. Always Allow 二次自动放行
4. Handoff 双向
5. Panic 3 秒终止
6. 网络中断恢复
7. 审计篡改检测

**退出条件**：
- [ ] E2E 10/10 通过
- [ ] 集成 50/50 通过
- [ ] 单测覆盖率达标
- [ ] 性能基线测试无回归（对照 RFC §9.1 预算）
- [ ] 安全扫描（SAST/依赖）无新增高危
- [ ] 第三方密码学审计（如 v1.0 GA）：0 高危 / 0 中危

---

## 阶段 5️⃣ 发布（Release）

**目标**：让用户能用上，并跟踪问题。

**发布通道**：

| 通道 | 受众 | 频率 | 兼容性 |
|------|------|------|--------|
| `nightly` | 早期采用者 | 每晚 | main 自动构建 |
| `latest` | 所有人 | 每周二 | 强制 1 个大版本最新 |
| `stable` | 保守用户 | 每月 | 落后 latest 1-2 个 minor |
| `lts` | 企业 | 每 6 月 | 支持 12 个月 |

**发布前检查清单**：
- [ ] 三平台 CI 全绿（macOS / Windows / Linux）
- [ ] E2E 套件全过
- [ ] 性能基线无回归
- [ ] SAST + 依赖扫描无新增高危
- [ ] CHANGELOG 更新
- [ ] 文档站同步
- [ ] 内部试运行 ≥ 1 周

**发布后**：
1. GitHub Release（自动从 CHANGELOG 生成）
2. 发布到 npm（`@agentwatch/daemon` 等）
3. 通知渠道：GitHub Discussions、Twitter、Discord
4. **7 天监控期**：密切关注 issue / crash report

---

## 🔄 阶段间的反馈回路

虽然整体走瀑布，但允许**短回路**：

- 阶段 3 中发现设计缺陷 → 立即回阶段 2，更新 RFC + ADR
- 阶段 4 中发现需求歧义 → 立即回阶段 1，更新 PRD
- 阶段 5 中发现严重问题 → 立即回阶段 3，修 hotfix 分支

**禁止**的：跳过阶段（例如开发完直接发布而不测）。

---

## 👥 角色与责任

| 角色 | 责任 |
|------|------|
| **Owner / PM** | 阶段 1（PRD/MRD）、发布决策 |
| **Tech Lead** | 阶段 2（RFC/ADR）、阶段 3（架构 review） |
| **工程师** | 阶段 3（实现）、阶段 4（测试） |
| **QA** | 阶段 4（独立验证） |
| **安全顾问** | 阶段 2/4 密码学评审 |
| **DevOps** | 阶段 3/5（CI/CD、发布管道） |

---

## 📅 Sprint 节奏

虽然不是 Scrum，但我们采用**双周节奏**：

| 周次 | 活动 |
|------|------|
| 第 1 周周一 | Sprint 计划（对齐本期目标） |
| 第 1-2 周 | 开发 + Daily async standup（Slack/Discussions） |
| 第 2 周周五 | Sprint 评审 + 回顾 |
| 持续 | 紧急 issue 走 hotfix 分支 |

---

## 🛡️ 安全流程（横切）

每个阶段都有安全检查：

| 阶段 | 安全检查 |
|------|----------|
| 需求 | 威胁建模（STRIDE） |
| 设计 | 协议 + 密码学评审 |
| 开发 | SAST + 依赖扫描（CI 自动） |
| 测试 | 渗透测试 + 模糊测试 |
| 发布 | 第三方密码学审计（GA 时） |

---

## 📚 模板与工具

| 阶段 | 模板 | 工具 |
|------|------|------|
| 1 需求 | [`docs/templates/prd.md`](./docs/templates/prd.md)（待补） | Notion / Markdown |
| 2 设计 | [`docs/templates/rfc.md`](./docs/templates/rfc.md)（待补） | Markdown + Mermaid |
| 2 设计 | [`docs/templates/adr.md`](./docs/templates/adr.md)（待补） | Markdown |
| 3 开发 | [`CONTRIBUTING.md`](./CONTRIBUTING.md) | GitHub Flow |
| 4 测试 | RFC §10.2 剧本 | Playwright + Vitest |
| 5 发布 | [`CHANGELOG.md`](./CHANGELOG.md) | release-please |

---

> 这套流程参考了：
> - 经典瀑布（Royce 1970）的阶段化思想
> - 安全开发生命周期（SDL）的横切安全检查
> - 1Password / Tailscale 等安全敏感项目的"小瀑布 + 短回路"实践
