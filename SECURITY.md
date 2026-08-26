# 🔐 Security Policy

> **AgentWatch 是个安全敏感的远程控制系统**——你的机器上跑的 Coding Agent 可能涉及代码、密钥、生产数据。读这一页。

---

## 📢 支持的版本

| 版本 | 支持状态 | 说明 |
|------|----------|------|
| `main` 分支 | ✅ | 持续支持 |
| 最新 release tag | ✅ | 安全修复 backport |
| 早于最新 1 个 minor | ⚠️ 仅 critical fix | |
| 更早版本 | ❌ | 强烈建议升级 |

---

## 🐛 漏洞披露

**请不要在公开 Issue / PR / Discussion 中报告安全漏洞。**

### 私密报告方式

> v0.1 α 期间尚未正式开通 security@ 邮箱；在此之前请通过 GitHub **私密报告**功能：

1. 打开 https://github.com/peitsan/agentwatch/security/advisories/new
2. 选 "Report a vulnerability"
3. 填漏洞详情

### 响应承诺

| 阶段 | 时间 |
|------|------|
| 初次确认 | ≤ 72 小时 |
| 评估严重程度 | ≤ 7 天 |
| 发布修复（CVE 严重） | ≤ 30 天 |
| 发布修复（其他） | ≤ 90 天 |
| 公开披露 | 修复发布后 90 天内 |

---

## 🚨 严重程度分级

基于 [CVSS 3.1](https://www.first.org/cvss/calculator/3.1)：

| 等级 | 示例 |
|------|------|
| **Critical (9.0-10.0)** | 远程代码执行绕过 E2E、密钥泄露 |
| **High (7.0-8.9)** | 审批决策伪造、Audit log 篡改 |
| **Medium (4.0-6.9)** | Panic 失败、密钥未加密落盘 |
| **Low (0.1-3.9)** | 信息泄露（不涉密钥） |

---

## 🛡️ 安全模型（v1 目标）

完整版见 [RFC 001 §13.2](./docs/product/agentwatch-rfc-001.md#132-安全风险与缓解)。

### 核心保证

1. **中继不可读会话内容** — 全部载荷 E2E 加密（X25519 ECDH + ChaCha20-Poly1305）
2. **配对防 MITM** — 6 位 SAS 用户可视比对
3. **决策不可伪造** — Ed25519 签名 + nonce 防重放
4. **审计不可篡改** — append-only JSONL + SHA-256 哈希链
5. **私钥落盘加密** — macOS Keychain / Windows DPAPI / Linux libsecret

### 已知威胁 + 缓解

| 威胁 | 缓解 |
|------|------|
| 中继被攻破 | E2E，中继只看到 peer ID |
| Companion 设备失窃 | `agentwatch unpair --all` 立即吊销 |
| Hook 协议被绕过 | `agentwatch verify` 审计 |
| 私钥泄露（机器被入侵） | 短期 subkey，影响范围仅 session 内 |
| 重放攻击 | 48 小时 nonce LRU |

---

## 🔍 安全审计

| 阶段 | 计划 | 预算 |
|------|------|------|
| v0.1 α | 内部 review | — |
| v1.0 GA | 第三方密码学审计（Cure53 / Trail of Bits / NCC Group） | $30k-80k |
| v1.x 之后 | 年度审计 | $30k-50k/年 |

披露问题：**目标 0 高危 / 0 中危**才允许发布 v1.0。

---

## 🏆 Bug Bounty

v1.0 GA 时启动。当前**无 bounty 计划**——但报告者会进 [CREDITS.md](./CREDITS.md) 并获得致谢。

---

## 📋 安全相关文件

- [RFC 001 §4 安全协议](./docs/product/agentwatch-rfc-001.md#4-安全协议密码学层)
- [RFC 001 §13 风险与权衡](./docs/product/agentwatch-rfc-001.md#13-风险与权衡)
- [PRD §7 安全模型](./docs/product/agentwatch-prd.md#7-风险与边界)

---

> 任何疑问：开 [Security Advisory](https://github.com/peitsan/agentwatch/security/advisories/new)。
