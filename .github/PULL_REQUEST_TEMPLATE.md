# AgentWatch Pull Request

> 📘 在开 PR 前请先阅读 [CONTRIBUTING.md](../CONTRIBUTING.md) 与 [DEVELOPMENT.md](../DEVELOPMENT.md)。
> v0.1 α 阶段可能尚未强制 Review 流程，但请尽量自检。

---

## 📝 变更说明

<!-- 用 1-3 句话说明这个 PR 做了什么、为什么。 -->



## 🔗 关联 Issue / RFC

<!-- 关联的 GitHub Issue 编号、RFC 章节、Discussion 链接。 -->

- Fixes #___
- Related to #___
- RFC 001 §___

## 📦 变更类型 Checklist

请勾选所有适用的项：

- [ ] 🐛 Bug 修复（非破坏性，修复 issue）
- [ ] ✨ 新功能（非破坏性，添加能力）
- [ ] 💥 Breaking Change（破坏性变更，需要迁移指南）
- [ ] 📝 文档变更（仅 docs/）
- [ ] 🎨 代码风格 / 重构（不影响功能）
- [ ] ⚡ 性能优化
- [ ] 🧪 测试补充 / 修复
- [ ] 🔧 构建 / CI / 依赖变更
- [ ] 🔐 安全相关

## 🧪 测试 Checklist

- [ ] 单元测试已更新 / 通过（`pnpm -r test`）
- [ ] E2E 测试已更新 / 通过（若适用，见 RFC §10.2）
- [ ] 三平台 CI 全绿（macOS / Ubuntu / Windows）
- [ ] 手动测试步骤（如下）：

  ```
  1. ...
  2. ...
  3. ...
  ```

## 🖼 截图 / 录屏（如适用）

<!-- UI 变更必须附前后对比；终端 / CLI 变更可附 asciinema 或文本快照。 -->

| Before | After |
| ------ | ----- |
|        |       |

## 📋 影响范围 Checklist

- [ ] 涉及加密 / 协议 → RFC §10.3 加密审计范围，需额外评审
- [ ] 涉及 Hook 协议 → 跨 Coding Agent 兼容性已确认
- [ ] 涉及 Relay 协议 → 兼容性策略见 RFC §11.2
- [ ] 涉及权限策略 → `policy/` 已同步更新
- [ ] 涉及审计日志 → 哈希链格式未破坏

## ⚠️ 部署注意事项

<!-- 是否需要新的 Secret / 环境变量 / 数据库迁移 / 文档更新。 -->



## ✅ 自查清单

- [ ] 我已阅读 [CONTRIBUTING.md](../CONTRIBUTING.md)
- [ ] 我的 commit 符合 Conventional Commits（`feat:` / `fix:` / `chore:` / ...）
- [ ] 我没有在 commit 中留下调试代码 / `console.log` / TODO
- [ ] 我没有提交密钥 / Token / 个人数据
- [ ] 我已更新相关文档（如有需要）

---

> 💡 **Reviewer 提示**：v0.1 α 阶段由 [@peitsan](https://github.com/peitsan) 单人 review。
> 敏感路径（crypto / iOS / Android）的 CODEOWNERS 会在 v1.0 加入更多 owner。
