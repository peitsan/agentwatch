# 🔐 AgentWatch 安全规范

> 本目录存放密码学与安全相关的**详细技术规范**。摘要见 [RFC 001 §4](../../docs/product/agentwatch-rfc-001.md#4-安全协议密码学层) 和 [RFC 001 §13.2](../../docs/product/agentwatch-rfc-001.md#132-安全风险与缓解)。

---

## 📂 文件清单

| 文件 | 内容 | 状态 |
|------|------|------|
| [README.md](./README.md) | 本导航 | ✅ |
| `crypto-spec.md` | 密码学协议详细 spec | 🔜 v0.2 β 补全 |
| `pairing-protocol.md` | 设备配对协议（含 SAS 派生算法） | 🔜 v0.2 β 补全 |
| `audit-chain.md` | 审计哈希链的精确格式 | 🔜 v0.2 β 补全 |
| `threat-model.md` | STRIDE 威胁建模 | 🔜 v1.0 前完成 |

---

## 🛡️ 当前安全机制（v0.1 α 占位）

| 机制 | 算法 | 引用 |
|------|------|------|
| 密钥交换 | X25519 ECDH | [RFC 001 §4.2](../../docs/product/agentwatch-rfc-001.md#42-密钥体系) |
| 载荷加密 | ChaCha20-Poly1305 AEAD | [RFC 001 §4.4](../../docs/product/agentwatch-rfc-001.md#44-加密载荷格式) |
| 决策签名 | Ed25519 | [RFC 001 §4.5](../../docs/product/agentwatch-rfc-001.md#45-决策签名) |
| 密钥派生 | HKDF-SHA256 | [RFC 001 §4.2](../../docs/product/agentwatch-rfc-001.md#42-密钥体系) |
| 审计链 | SHA-256 哈希链 | [RFC 001 §4.6](../../docs/product/agentwatch-rfc-001.md#46-审计哈希链) |
| 私钥存储 | OS Keychain (macOS) / DPAPI (Windows) / libsecret (Linux) | [RFC 001 §5.5](../../docs/product/agentwatch-rfc-001.md#55-配置与状态文件) |

---

## 🔍 第三方审计计划

| 阶段 | 计划 | 备注 |
|------|------|------|
| v0.1 α | 内部 review | 当前阶段 |
| v0.2 β | 邀请 1 位独立安全研究员做预审 | 目标：修 critical/high |
| v1.0 GA | 委托 Cure53 / Trail of Bits / NCC Group 之一 | 预算 $30k-80k，**目标 0 高危 / 0 中危**才发版 |

---

## 📋 报告安全问题

**不要**通过公开 Issue 报告。详见 [SECURITY.md](../../SECURITY.md)。

---

> 安全无小事。每个 PR 都应思考："我引入的代码会被恶意利用吗？"
