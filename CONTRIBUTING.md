# 🤝 Contributing to AgentWatch

感谢你考虑为 AgentWatch 做贡献！本项目采用 **经典 SDLC（瀑布）开发流程**，详见 [DEVELOPMENT.md](./DEVELOPMENT.md)。

---

## 📜 行为准则

参与即表示你同意：

- 尊重所有贡献者，无论经验、性别、性取向、残疾、外貌、体型、种族、宗教
- 聚焦建设性反馈
- 把社区健康放在个人利益之上

违反 → 报告至 [security@agentwatch.dev](mailto:security@agentwatch.dev)（占位地址，v0.1 α 期间可能未启用）。

---

## 🛠️ 贡献方式

| 类型 | 说明 | 流程 |
|------|------|------|
| 🐛 Bug 报告 | 提 Issue（[bug 模板](../../issues/new?template=bug.md)） | 复现步骤 + 期望 + 实际 + 环境 |
| 💡 Feature 请求 | 提 Issue（[feature 模板](../../issues/new?template=feature.md)） | 痛点 + 方案 + 替代方案 |
| 🔐 安全漏洞 | **不要** 公开提 Issue！见 [SECURITY.md](./SECURITY.md) | 私密披露 |
| 📝 文档改进 | 直接 PR 到 `docs/` | 修错字、补充示例、翻译 |
| 🧪 测试补充 | PR 到 `test/` 目录 | 覆盖 RFC §10.2 关键 E2E 剧本 |
| 💻 代码贡献 | PR 到 `packages/` | 走标准 PR Review 流程 |
| 🔌 适配器 | 新 Coding Agent 集成 | 复用 `@agentwatch/agent-adapter-sdk` |

---

## 🌿 分支策略（GitHub Flow）

我们采用 **GitHub Flow**——简单清晰，对小团队 + 持续发布友好。

```
main        ── 始终可发布，受 branch protection 保护
 │
 └─ feature/xxx  ── 任何新功能 / 修复
 └─ fix/xxx      ── 紧急 hotfix
```

**规则**：
1. **`main` 禁止直推** — 必须通过 PR
2. **每个 PR 对应一个 Issue**（或显式说明）
3. **PR 通过 CI + 1 位 reviewer 批准**才合并
4. **合并后立即部署**（v0.1 α 后会接入 CI/CD）

---

## 📝 Commit 规范（Conventional Commits）

我们使用 [Conventional Commits](https://www.conventionalcommits.org/)，便于自动生成 CHANGELOG。

```
<type>(<scope>): <subject>

<body>

<footer>
```

| type | 用途 | 示例 |
|------|------|------|
| `feat` | 新功能 | `feat(daemon): add Claude Code adapter` |
| `fix` | Bug 修复 | `fix(crypto): reject expired nonces` |
| `docs` | 仅文档 | `docs(prd): clarify Panic flow` |
| `style` | 格式（不改逻辑） | `style(daemon): fix eslint warnings` |
| `refactor` | 重构（不修 bug 不加功能） | `refactor(sessions): extract state machine` |
| `perf` | 性能优化 | `perf(audit): batch fsync` |
| `test` | 加测试 | `test(policy): cover always-allow match` |
| `chore` | 工具/构建/杂项 | `chore: bump pnpm to 11` |
| `revert` | 回滚 | `revert: feat(xxx)` |

**Breaking Change** → 在 footer 加 `BREAKING CHANGE: <说明>`，并在 subject 用 `!` 标记。

---

## 🔀 PR 流程

1. **Fork → Clone**（或加 collaborator 后直接 clone）
2. **新建分支**：`git checkout -b feat/your-feature main`
3. **开发** + 写测试
4. **本地检查**：
   ```bash
   pnpm install
   pnpm -r lint
   pnpm -r typecheck
   pnpm -r test
   ```
5. **Commit**（遵循 Conventional Commits）
6. **Push** + 提 PR
7. **填 PR 模板**（自动加载）
8. **等 CI 全绿 + 1 位 reviewer 批准**
9. **Squash merge**（默认设置）

### PR Title 规范

PR title 必须遵循 Conventional Commits 格式（与 commit 合并时一致）。

### PR 检查清单（勾选完才能合并）

- [ ] 对应 Issue（写 `#123`）
- [ ] CI 全绿（lint / typecheck / test）
- [ ] 单元测试已加（覆盖率 ≥ 80% 核心 / 60% 集成）
- [ ] E2E 剧本（如果改了关键流程）
- [ ] 文档已更新（`docs/` 或 README）
- [ ] CHANGELOG 是否需要更新（feat / fix / BREAKING 才需要）
- [ ] 没有引入新依赖（或已在 PR 描述中说明）

---

## 🔐 安全贡献

**不要** 通过公开 Issue 讨论安全问题。请按 [SECURITY.md](./SECURITY.md) 流程私密披露。

---

## 🌍 本地化

- 主语言：**英文**（代码、commit、PR、文档）
- 中文：欢迎翻译到 `docs/i18n/zh-CN/`（v1 之后启动）

---

## ❓ 问题？

- 💬 GitHub Discussions（v0.2 β 之后启用）
- 📧 [dev@agentwatch.dev](mailto:dev@agentwatch.dev)（占位）

---

再次感谢你的贡献！🌟
