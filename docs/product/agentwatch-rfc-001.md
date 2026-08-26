# RFC 001: AgentWatch 架构设计

> **状态** Draft
> **作者** AgentWatch 团队
> **日期** 2026-08-26
> **配套** [PRD](../prd.md) · [MRD](../mrd.md)
> **评审人** 待定

---

## 1. 摘要

本文档定义 AgentWatch v1 的系统架构,包括:

- Daemon / Companion / Relay 三大组件的职责边界
- E2E 加密协议细节(借鉴 agent-pocket-daemon)
- Coding Agent Hook 适配层(借鉴 claude-control)
- PWA / iOS / Android 三端客户端架构
- 自托管 Relay 的部署形态

读者:核心工程师、安全审计方、合作 Coding Agent 厂商的工程对接人。

---

## 2. 设计目标与非目标

### 2.1 目标

| 编号 | 目标                                                          | 度量                                              |
| ---- | ------------------------------------------------------------- | ------------------------------------------------- |
| G-1  | 中继服务器 **不可读** 会话内容                                 | 第三方安全审计通过,无 P0/P1 密码学问题            |
| G-2  | 一次审批往返延迟 P95 < 800 ms(托管) / 1.5 s(自托管)          | 性能基线测试通过                                  |
| G-3  | Daemon 跨 macOS / Windows / Linux 三平台一致                   | CI 三平台绿                                       |
| G-4  | 同一会话可在终端 ↔ Companion 无缝切换                        | Handoff E2E 测试通过                              |
| G-5  | Hook 适配层可被第三方 Agent 厂商复用                          | 提供独立 npm 包 `@agentwatch/agent-adapter-sdk`   |
| G-6  | 自托管 Relay 一行 `docker compose up` 起                      | Quickstart < 10 分钟                              |
| G-7  | Panic 指令 3 秒内终止所有 Agent 进程                          | E2E 测试通过                                      |
| G-8  | 审计日志不可篡改(append-only + 哈希链)                       | 篡改检测 E2E 测试通过                              |

### 2.2 非目标(明确不做)

- ❌ **链上/区块链审计**:增加成本无明显收益,改用本地哈希链
- ❌ **实时音视频/屏幕镜像**:与 PTY 注入功能正交,留给 v2
- ❌ **agent 的 CoT 深度同步**:只同步最终事件,不展示推理过程
- ❌ **Web 终端(完整 TUI)**:v1 只在 PWA 提供文本输入,v2 再做 xterm.js
- ❌ **IDE 插件**:VS Code/JetBrains 集成明确推迟到 v2

---

## 3. 总体架构

### 3.1 组件拓扑

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                              用户机器 (Host)                                 │
│                                                                              │
│  ┌──────────────────┐  hook  ┌──────────────────┐                            │
│  │  Coding Agent    │◀──────▶│   AgentWatch     │                            │
│  │  (Claude/Codex/  │  PTY   │     Daemon       │                            │
│  │  Gemini/opencode)│  注入  │                  │                            │
│  └──────────────────┘        └──────┬───────────┘                            │
│                                      │                                       │
└──────────────────────────────────────┼───────────────────────────────────────┘
                                       │
                            wss / tcp (E2E encrypted)
                                       │
        ┌──────────────────────────────┼──────────────────────────────┐
        │                              │                              │
        ▼                              ▼                              ▼
┌──────────────────┐         ┌──────────────────┐         ┌──────────────────┐
│  Cloud Relay     │         │  Self-host Relay │         │  LAN Direct      │
│  (managed SaaS)  │         │  (Docker Compose)│         │  (Bonjour)       │
│  - 寻址          │         │  - 同上          │         │  - 跳过中继      │
│  - 转发加密载荷  │         │  - 企业自管      │         │  - 同 WiFi 时    │
│  - 推送唤醒      │         │                  │         │                  │
└──────────────────┘         └──────────────────┘         └──────────────────┘
        │                              │                              │
        └──────────────────────────────┼──────────────────────────────┘
                                       │ wss
                                       ▼
                          ┌───────────────────────┐
                          │   Companion Client    │
                          │  ┌──────┐ ┌──────┐    │
                          │  │ iOS  │ │  PWA │    │
                          │  └──────┘ └──────┘    │
                          │  ┌──────────┐         │
                          │  │ Android  │         │
                          │  └──────────┘         │
                          └───────────────────────┘
                                       ▲
                                       │ push (APNs/FCM/Web Push)
                                       │
                          ┌───────────────────────┐
                          │  Push Notification    │
                          │  Provider             │
                          └───────────────────────┘
```

### 3.2 组件职责

| 组件            | 运行位置       | 关键职责                                                            | 不负责                              |
| --------------- | -------------- | ------------------------------------------------------------------- | ----------------------------------- |
| **Coding Agent** | 用户机器       | 实际执行编码任务,通过 hook 把权限请求发给 daemon                   | 不知道 companion 存在              |
| **Daemon**      | 用户机器       | 发现 session,拦截 hook,PTY 注入,决策签名验证,审计落盘            | 推送通知(交给中继)                |
| **Cloud Relay** | 云端           | peer ID 寻址,加密载荷转发,push 唤醒,在线状态                      | 解密载荷,持久化业务数据            |
| **Self-host Relay** | 企业内网     | 同 Cloud Relay,可加企业 SSO                                       | —                                   |
| **Companion**   | 手机/平板/浏览器 | 推送接收,审批交互,会话列表,消息发送                              | 触发 Hook(那是 Daemon 责任)       |

### 3.3 数据流:典型审批

```
1. Coding Agent 触发 PreToolUse
        │
        ▼ (HTTP POST 到 daemon 127.0.0.1:random-port/permission)
2. Daemon 拦截,挂起 Claude
        │
        ▼ (构造 {request_id, session_id, tool, args, risk, fingerprint})
3. Daemon 用 session key ChaCha20-Poly1305 加密
        │
        ▼ (wss send to relay: {to: <companion-peer-id>, blob})
4. Relay 查 peer ID,转发到对应 companion 的长连接
        │
        ▼ (companion 收到,decrypt,展示)
5. 用户点 Allow
        │
        ▼ (companion 用 signing key Ed25519 签 {decision: ALLOW, nonce, ts})
6. 加密回传 daemon
        │
        ▼ (daemon 验签 + 检查 nonce + 查 risk policy)
7. 返回 Claude 决策 → Claude 继续
        │
        ▼ (daemon 写 audit.jsonl 追加一行)
```

---

## 4. 安全协议(密码学层)

### 4.1 协议总览

继承自 [agent-pocket-daemon](https://github.com/928PJY/agent-pocket-daemon) 的成熟方案,**只在两处增强**:

1. **审计日志哈希链**:每条审计记录 `hash = SHA256(prev_hash || entry_json)`,防篡改
2. **会话短密钥**:每次新 session 派生 `subkey = HKDF(master_key, session_id)`,而非整对 daemon-companion 用一个长期 key

### 4.2 密钥体系

| 密钥                | 算法      | 用途                                       | 生命周期             | 存储                          |
| ------------------- | --------- | ------------------------------------------ | -------------------- | ----------------------------- |
| **daemon 静态 X25519 私钥** | X25519   | 与每台 companion 配对 ECDH                | 与设备绑定,可手动轮换 | OS keychain / DPAPI / libsecret |
| **companion 静态 X25519 私钥** | X25519 | 与 daemon 配对 ECDH                       | 同上                  | 同上                          |
| **daemon 静态 Ed25519 私钥** | Ed25519  | 对每条决策签名                            | 同上                  | 同上                          |
| **companion 静态 Ed25519 私钥** | Ed25519 | 对每条决策签名                            | 同上                  | 同上                          |
| **session key (派生)** | ChaCha20 | 加密所有 session 载荷                     | session 结束 / 1 小时 | 内存(从不落盘)              |
| **relay auth token** | random 32B | 鉴权 daemon ↔ relay 之间的 mTLS 外层    | 1 小时(刷新)         | 内存                          |

### 4.3 配对流程(借鉴 1Password CLI + agent-pocket)

```
   Daemon                              Companion
     │                                    │
     │  1. POST /pair/initiate            │
     │     {device_name, pubkey_x25519,   │
     │      pubkey_ed25519, os_info}      │
     │ ──────────────────────────────────▶│
     │ ◀──────────────────────────────────│
     │  2. {pair_id, jwt,                    │
     │     companion_challenge: random32B} │
     │                                    │
     │  3. daemon 屏幕显示 QR:             │
     │     relay_url + pair_id + jwt +     │
     │     pubkey_x25519 + pubkey_ed25519  │
     │                                    │
     │              [用户扫 QR]             │
     │                                    │
     │  4. companion 计算:                  │
     │     shared_secret = ECDH(             │
     │       daemon_pub, companion_priv)    │
     │     hkdf_key = HKDF(shared_secret,    │
     │       "agentwatch-pair-v1",          │
     │       32)                            │
     │     sig = Ed25519_sign(              │
     │       companion_priv,                │
     │       daemon_challenge)              │
     │                                    │
     │  5. companion 显示 SAS:              │
     │     "347281" (前 6 位 hkdf_key       │
     │      base10 取 6 位)                 │
     │                                    │
     │  6. 用户对比 daemon 屏幕上的 SAS      │
     │                                    │
     │  7. 一致 → daemon POST /pair/confirm │
     │     {pair_id, sig_of_companion_      │
     │      challenge, my_sas_displays_ok}  │
     │ ──────────────────────────────────▶│
     │                                    │
     │  8. 双方持久化:                       │
     │     ~/.agentwatch/config.json       │
     │     { peer_id, peer_pub_x25519,      │
     │       peer_pub_ed25519 }             │
```

**关键属性**:
- 6 位 SAS 防 MITM(成功概率 1/10^6,但需主动攻击者同时控制中继 + QR 传递)
- 中继只看到 peer ID,看不到公钥/签名
- 重放防护:每条消息带 `nonce = blake3(session_id || counter)`,daemon 维护 LRU 拒绝重放

### 4.4 加密载荷格式

每条 wss 消息都是:

```json
{
  "v": 1,
  "type": "approval_request" | "approval_response" | "user_message" | "session_event" | "...",
  "session_id": "uuid-v4",
  "nonce": "blake3-256-bit",
  "ts": 1234567890,
  "payload": "<base64 ChaCha20-Poly1305 ciphertext of canonical_json({...})>"
}
```

- `v` 协议版本(目前 1,升级时双跑)
- `nonce` 全局单调,48 小时 LRU
- `payload` 用 subkey(从 session key 派生)加密,AAD 是 `v || type || session_id || nonce`

### 4.5 决策签名

```json
{
  "decision": "allow" | "deny" | "always_allow",
  "request_id": "uuid-v4",
  "nonce": "...",
  "ts": 1234567890,
  "device_id": "uuid-v4"
}
```

companion 用 Ed25519 私钥签 canonical_json(上面),daemon 验证后:
- 公钥来自配对时持久化的 `peer_pub_ed25519`
- 验签通过 + nonce 未用过 + ts 在 ±5 min 内 → 接受

### 4.6 审计哈希链

```python
# 概念示意
def append_audit(entry):
    prev_hash = read_last_hash()  # 启动时为 0x00 * 32
    body = canonical_json({
        "ts": now(),
        "session": entry.session_id,
        "type": entry.type,
        ...entry fields,
        "prev_hash": prev_hash,
    })
    hash = sha256(body)
    write_audit_line(body + {"hash": hash})
```

启动时从首条 rehash 校验,不一致 → 警告(但不阻塞,允许用户决定)。

---

## 5. Daemon 设计

### 5.1 进程模型

```
agentwatch (主进程)
├── cli 子进程(短命,start/stop/pair 等)
├── daemon 守护进程
│   ├── hook-server (HTTP, 127.0.0.1:random)
│   ├── discovery-worker (轮询 ~/.claude / ~/.codex)
│   ├── session-manager (一个 session 一个 state machine)
│   │   ├── observer (PTY 监看 + JSONL tail)
│   │   ├── controller (Agent SDK 持有)
│   │   └── injector (tmux / iTerm / Windows Terminal 注入)
│   ├── relay-client (wss, 单连接,多路复用)
│   ├── lan-server (可选,Bonjour 广播)
│   ├── policy-engine (本地策略 + Always Allow 匹配)
│   └── audit-writer (append-only JSONL + 哈希链)
├── 推送订阅(走中继,纯上行)
└── 优雅关闭协调器
```

**单进程多协程**:用 Node.js event loop + Node 22 worker_threads。Hook HTTP 用原生 `node:http`,无 Express 依赖。

### 5.2 Session 状态机

```
            ┌──────────┐
            │  发现     │  (discovery 找到 PID+JSONL)
            └────┬─────┘
                 ▼
            ┌──────────┐
            │ Observer │  (PTY 健康,JSONL 在 tail)
            └────┬─────┘
                 │ PTY 失联 / 用户主动 takeover
                 ▼
            ┌───────────┐
            │Controller │  (Daemon 持有 Agent SDK)
            └────┬──────┘
                 │ PTY 恢复 / 用户主动 handoff
                 ▼
            ┌──────────┐
            │ Observer │
            └──────────┘

   任意状态 ─── panic ───▶ Terminated(5 min lock)
```

### 5.3 Coding Agent 适配层

抽象为 `AgentAdapter` 接口,每个 Coding Agent 实现一份:

```typescript
interface AgentAdapter {
  readonly id: string  // 'claude-code' | 'codex' | 'gemini-cli' | 'opencode'
  readonly displayName: string
  
  // 1. 发现运行中的 session
  discover(): AsyncIterable<DiscoveredSession>
  
  // 2. 注册 hook(写 ~/.claude/settings.json 等)
  registerHook(hookUrl: string): Promise<void>
  unregisterHook(): Promise<void>
  
  // 3. 解析 hook payload(各 agent 协议不同)
  parsePermissionRequest(hookBody: unknown): PermissionRequest | null
  formatPermissionResponse(req: PermissionRequest, decision: Decision): unknown
  
  // 4. Observer 模式:tail JSONL
  getTranscriptPath(sessionId: string): string
  parseTranscriptDelta(jsonl: string): Iterable<TranscriptEvent>
  
  // 5. Controller 模式:用 SDK 持有 session(可选,非所有 agent 都支持)
  createController?(opts: ControllerOpts): AsyncIterable<ControllerEvent>
  sendUserMessage?(msg: string): Promise<void>
}
```

**v1 适配器清单**:

| Agent       | 协议                            | Controller 支持 | 备注                                    |
| ----------- | ------------------------------- | --------------- | --------------------------------------- |
| Claude Code | hooks + Claude Agent SDK         | ✅               | 最完整,参考实现                         |
| Codex CLI   | hooks (0.125.0 部分字段缺)       | ❌(只 Observer) | 沿用 agent-pocket 已知限制              |
| Gemini CLI  | 内部 protocol(待研究)          | ❌               | v1 仅做 Observer + 手动配置             |
| opencode    | 当前仓库的 hook 扩展点           | ✅(优先)        | 深度集成:opencode 自己的 approval 层    |

### 5.4 PTY 注入

支持三种模式:

1. **tmux** (Linux/macOS,跨 shell):`tmux send-keys -t <session> "<text>" Enter`
2. **iTerm2** (macOS):AppleScript 调 iTerm API
3. **Windows Terminal** (Windows):P/Invoke + WT API

实现都在 `daemon/src/pty/injector/` 目录,每种一个策略类。

### 5.5 配置与状态文件

```
~/.agentwatch/
├── config.json              # 顶层配置(配对/网络/策略引用)
├── keys/
│   ├── daemon.x25519.priv   # OS keychain 加密存储
│   ├── daemon.ed25519.priv
│   └── peers/
│       └── <peer-id>.json   # 配对的公钥
├── policy.json              # 风险策略
├── audit/
│   ├── current.jsonl        # 追加中
│   └── archive-2026-08.jsonl.gz  # 滚动归档
├── lock                     # Panic 锁(到 5 min 内的 unix ts)
└── sessions/
    └── <session-id>/
        ├── meta.json
        ├── transcript.tail  # JSONL 镜像
        └── decisions.jsonl  # 该 session 的所有决策
```

**磁盘加密**:所有 `.priv` 文件用 OS keychain 提供的 key(AES-256-GCM)二次加密。即使设备被盗,无 OS 登录态无法解出私钥。

---

## 6. Relay 设计

### 6.1 模式

| 模式             | 部署方     | 鉴权             | 计费        | v1 支持 |
| ---------------- | ---------- | ---------------- | ----------- | ------- |
| **Cloud (managed)** | AgentWatch 公司 | mTLS + API key   | 推送 + 流量 | ✅       |
| **Self-host**    | 企业       | mTLS + 内部 SSO   | 一次性许可   | ✅       |
| **LAN (no relay)** | 无        | 局域网 mDNS       | 免费         | ✅       |

### 6.2 协议(wss)

每条 wss 消息是:

```json
{
  "v": 1,
  "from": "peer-id",
  "to": "peer-id",
  "ts": 1234567890,
  "blob": "<base64>"
}
```

Relay 职责:
- 鉴权:每个连接必须用预签发的 mTLS 证书
- 寻址:`to` 字段查 `route_table`,找到对应 wss 连接
- 转发:整 blob 透传,**不解密**
- 推送触发:若 `to` 对应连接离线,发送"唤醒"通知(内容只含 "you have a pending message",具体内容等客户端上线后拉取)
- 离线缓存:`blob` 在中继最多保留 10 分钟,然后丢弃

### 6.3 自托管

```yaml
# docker-compose.yml (片段)
services:
  relay:
    image: agentwatch/relay:1.0
    ports: ["443:443"]
    volumes:
      - ./certs:/etc/agentwatch/certs
      - ./data:/var/lib/agentwatch
    environment:
      - AW_RELAY_MODE=self-host
      - AW_RELAY_PUSH_PROVIDER=apns,webpush
      - AW_RELAY_SSO_URL=https://sso.example.com
```

`AW_RELAY_PUSH_PROVIDER` 默认不启用,只走 wss 长连接;企业自托管客户可加 APNs(需要 Apple 开发者账号)。

### 6.4 不做的事

- ❌ **不存储业务数据**:只存路由表 + 离线缓存(10 min)
- ❌ **不解析 blob**:纯字节转发
- ❌ **不提供 web dashboard**:那是 Companion/PWA 的事
- ❌ **不提供计费/订阅**:企业版走传统 sales,Cloud 版走 Stripe Webhook

---

## 7. Companion 客户端设计

### 7.1 PWA(React 19 + Vite + Zustand)

```
companion-pwa/
├── src/
│   ├── App.tsx
│   ├── pages/
│   │   ├── Pair.tsx          # 扫 QR + SAS 比对
│   │   ├── Home.tsx          # 三个 Tab:Now / History / Settings
│   │   ├── Session.tsx       # 实时输出 + 输入框
│   │   ├── Approval.tsx      # 审批详情(命令预览/影响/风险)
│   │   └── AgentTeam.tsx     # 多 agent 树
│   ├── store/
│   │   ├── session.ts        # Zustand + 加密 channel
│   │   ├── policy.ts         # 风险偏好
│   │   └── crypto.ts         # Web Crypto API
│   ├── ws/
│   │   ├── client.ts         # wss 客户端
│   │   └── protocol.ts       # 消息编解码
│   ├── ui/
│   │   ├── Terminal.tsx      # xterm.js 包装
│   │   ├── RiskBadge.tsx     # LOW/MED/HIGH/CRIT 颜色
│   │   ├── DiffView.tsx      # 文件变更预览
│   │   └── VoiceInput.tsx    # Web Speech API
│   └── platform/
│       ├── push.ts           # Web Push 订阅
│       ├── biometrics.ts     # WebAuthn
│       └── storage.ts        # IndexedDB(密钥)
```

**关键技术决策**:
- **密钥在 IndexedDB,加密键绑 WebAuthn 凭据**:即使设备失窃,无生物识别解不出
- **不依赖后端**:PWA 是纯静态文件,部署在任意 CDN 即可
- **Web Crypto API**:用浏览器原生 `crypto.subtle`,不引入第三方库

### 7.2 iOS App(Swift + SwiftUI)

继承 agent-pocket 的 iOS 实现,**只改两点**:
1. **多 agent 支持**:Tab 里多个 session
2. **Self-host Relay 配置 UI**:扫 QR 自动填入

技术栈:
- SwiftUI + Combine
- CryptoKit(用 Apple 原生,不必 libsignal)
- APNs(需 Apple Developer 账号)
- Background URLSession(wss 断线重连)

### 7.3 Android App(Kotlin + Compose)

v1.0 时实现,参考 iOS。

---

## 8. Hook 协议适配细节

### 8.1 Claude Code

```
~/.claude/settings.local.json
{
  "hooks": {
    "PreToolUse": [{
      "matcher": "Bash|Edit|Write|...",
      "hooks": [{
        "type": "http",
        "url": "http://127.0.0.1:34721/permission",
        "timeout": 120
      }]
    }]
  }
}
```

Daemon 启停时写入/清理此文件,端口为随机可用端口。

### 8.2 Codex

```
~/.codex/config.toml
[hooks.permission_request]
url = "http://127.0.0.1:34722/permission"
timeout = 120
```

Codex 0.125.0 的 `available_decisions` 字段缺失 → Daemon 检测不到时,Companion UI 只显示单次 Allow/Deny(无 Always Allow 按钮)。

### 8.3 Gemini CLI

研究中发现 Gemini CLI 的 hook 机制较新,接口不稳定。v1 采用"事后通知"策略:
- 不阻塞 Gemini
- 用 `PostToolUse` 推送通知
- v1 不做"拦截 → 阻止"语义,只做"看 + 紧急 kill"

### 8.4 opencode

opencode 本身有 approval 能力,AgentWatch 在 `packages/interaction/approval/` 层做 plug-in,**最深的集成**。详见 [packages/interaction/README.md](https://example.com)。

---

## 9. 性能与可靠性

### 9.1 性能预算

| 指标                              | 目标                              | 实现要点                                      |
| --------------------------------- | --------------------------------- | --------------------------------------------- |
| Daemon 内存(空闲)                | < 80 MB                           | 无重型框架,只用 node:http/WS + 几个 npm 包  |
| Daemon 内存(10 session)          | < 250 MB                          | transcript tail 增量,不存整份                 |
| 审批往返(本地 Relay)             | P50 300ms / P95 800ms            | wss 长连接 + 0-RTT + 内存缓存                |
| 审批往返(自托管 Relay,跨大洲)    | P50 600ms / P95 1.5s              | Cloudflare Workers 中继,边缘节点             |
| Hook 拦截到入队                   | < 50 ms                           | 单 async 函数,无 IO                          |
| 启动到完成配对                    | < 30 s                            | 预生成 QR + SAS 缓存                          |
| Push 抵达                         | < 5s(中继) / < 1.5s(APNs/FCM)    | APNs/FCM 直连优先,fallback 用 Web Push       |

### 9.2 可靠性设计

- **wss 自动重连**:指数退避,1s/2s/4s/8s/.../60s 上限
- **离线审批缓存**:Companion 端 IndexedDB 存未发决策,恢复后批量
- **审计落盘双写**:写文件 + 写 daemon 内存;daemon 异常退出时下次启动 rehash 校验
- **配对密钥轮换**:每 90 天提示用户轮换;提供 `agentwatch rotate-keys` 命令
- **优雅关闭**:SIGTERM 触发 5s 倒计时(等当前审批完成),然后退出
- **崩溃恢复**:session 状态每 5s 持久化一次,重启后从 checkpoint 恢复

### 9.3 监控

- Daemon 自身:`/healthz` 暴露存活与 session 数
- Cloud Relay:`/metrics` Prometheus 格式
- Companion:PWA 内置"诊断"页 + `agentwatch doctor` 命令

---

## 10. 测试策略

### 10.1 测试金字塔

```
                  ┌────────────────────┐
                  │   E2E (Playwright  │
                  │   + 真 Daemon + 真 │
                  │   Coding Agent)    │  ~10 个剧本
                  └────────┬───────────┘
                ┌───────────┴────────────┐
                │  集成 (Hook ↔ Daemon ↔  │
                │  Companion mock client) │  ~50 个用例
                └───────────┬────────────┘
        ┌───────────────────┴────────────────────┐
        │   单元 (crypto / state machine /        │
        │   policy / adapter / session manager)   │  ~300 个用例
        └─────────────────────────────────────────┘
```

### 10.2 关键 E2E 剧本

1. **配对 + SAS 校验失败**:QR 扫描后,人工改 SAS,连接断开
2. **正常审批**:Agent 触发,Companion Allow,Agent 继续
3. **拒绝审批**:Agent 触发,Companion Deny,Agent 取消
4. **Always Allow**:同 pattern 第二次自动放行
5. **Handoff 终端→Companion**:关闭终端,PWA 接管,输入不丢
6. **Handoff Companion→终端**:PWA 中断,terminal 重新打开,状态合并
7. **Panic**:3 秒内所有 Claude 进程被 kill
8. **网络中断恢复**:断网 5 分钟,Companion 缓存决策,恢复后批量回放
9. **Hook 协议升级**:Daemon v1.1 ↔ Companion v1.0 兼容
10. **审计篡改检测**:手动改 audit.jsonl,启动时告警

### 10.3 加密层独立审计

- 委托第三方密码学审计机构(Cure53 / Trail of Bits / NCC Group)
- 重点:`crypto/crypto-engine.ts` + 配对协议 + 决策签名验签
- 目标:披露问题 0 高危 / 0 中危才允许发布 v1.0

---

## 11. 部署与发布

### 11.1 发布通道

| 通道              | 受众      | 频率      | 兼容性策略                |
| ----------------- | --------- | --------- | ------------------------- |
| **latest**        | 所有人    | 每周二    | 强制 1 个大版本最新         |
| **stable**        | 保守用户  | 每月      | 落后 latest 1-2 个小版本   |
| **nightly**       | 早期采用者| 每晚      | main 分支自动构建          |
| **lts**           | 企业      | 每 6 月   | 支持 12 个月               |

### 11.2 版本与协议兼容性

- **Daemon ↔ Companion**:能力字符串协商(借鉴 agent-pocket 的 `peer_hello`),不强升
- **Daemon ↔ Relay**:协议版本头,小版本向前兼容
- **Daemon ↔ Coding Agent**:Hook 协议是 Coding Agent 定的,我们跟着升

### 11.3 发布检查清单(每次发版)

- [ ] 三平台 CI 全绿
- [ ] E2E 套件全过
- [ ] 单元覆盖率 ≥ 80%(核心) / 60%(其他)
- [ ] 性能基线测试无回归
- [ ] 安全扫描(SAST/依赖)无新增高危
- [ ] 变更日志 / 迁移指南(若有 breaking)
- [ ] 文档站更新

---

## 12. 演进与未来

### 12.1 v1.x 增量(基于用户反馈)

- 智能风险分级(根据命令历史/路径白名单)
- 跨 daemon 同步(同一用户多机器)
- 飞书/钉钉/Slack/Telegram 桥接
- 审批模板("读操作全部放行 30 分钟")

### 12.2 v2.0 路线

- IDE 插件(优先 VS Code)
- Web 完整终端(xterm.js + node-pty over wss)
- Marketplace(第三方 adapter / policy 插件)
- 录屏回放(高风险操作前 30s)
- 企业 SSO(SAML / OIDC)

### 12.3 长期(2027+)

- 端到端 ML 风险预测
- 跨用户代理协作(Lead 帮 IC 批)
- 自适应 Always Allow(根据过往决策)

---

## 13. 风险与权衡

### 13.1 关键技术决策与替代方案

| 决策                                | 替代方案                | 选择理由                                                | 风险                                  |
| ----------------------------------- | ----------------------- | ------------------------------------------------------- | ------------------------------------- |
| **Node.js + TypeScript 写 Daemon**  | Go / Rust / Python       | 已有 agent-pocket/claude-control 先例;npm 生态对 hook 集成友好 | 性能不如 Go/Rust,跨平台打包较慢      |
| **ChaCha20-Poly1305**                | AES-GCM                 | agent-pocket 已审计,实现简单,跨语言实现成熟             | 性能与 AES-GCM 相当                  |
| **Ed25519 签决策**                   | HMAC                    | 不可伪造,支持后续多 companion 验证来源                   | 私钥管理复杂                          |
| **NDJSON over wss**                 | gRPC-Web / MessagePack | 简单、易调试、agent-pocket 先例                          | 性能略逊,长消息分帧需自实现          |
| **单 daemon 进程**                  | 多进程 + IPC            | 简单,故障域小;多 session 共享状态机                    | 单点故障,但能 crash 恢复            |
| **自托管 Relay 用 Docker Compose** | Kubernetes only         | 90% 客户用 Compose 足够                                  | K8s 用户需自行适配 Helm              |
| **iOS 原生,不用 RN/Flutter**        | RN / Flutter            | 性能/包体/APNs 体验最好,已有先例                        | 招人难,Android 需独立团队            |

### 13.2 安全风险与缓解

| 风险                                | 缓解                                                                       |
| ----------------------------------- | -------------------------------------------------------------------------- |
| **私钥泄露(daemon 机器被入侵)**     | OS keychain 加密 + 短期 subkey,即使泄露也只影响 session 内                |
| **中继被攻破**                      | E2E 加密,中继只看到 peer ID;SAS 防 MITM                                  |
| **Companion 失窃**                  | 远端吊销(WebAuthn 凭据失效);biometric gate 启用                          |
| **Hook 协议被第三方 agent 篡改**    | Daemon 验签决策;不信任任何无签名的 agent SDK 输出                          |
| **第三方 npm 依赖投毒**             | `pnpm` 锁文件 + 自动化依赖审查 + 关键路径自实现(如 ChaCha20 不用外部包)   |
| **审计文件被删**                    | 双写到 daemon 内存 + 哈希链检测;真要删,需要 root + 同时改 hash            |

### 13.3 性能与可靠性权衡

- **单 wss 长连接 vs 多连接**:选单连接,简单;但崩溃时所有 session 一起断线 → 加自动重连
- **JSONL append-only vs SQLite**:选 JSONL,简单 + 跨平台 + 易分析;大场景下归档到 Parquet
- **同步等待审批 vs 异步队列**:选同步,Hook 协议就是同步;Daemon 阻塞 2 分钟(用户可配)
- **全量 transcript 同步 vs 增量 diff**:选增量;每 200ms flush 一次 diff

---

## 14. 替代架构(被否决的方案)

### 14.1 方案 A:无 Relay,纯 P2P

Companion ↔ Daemon 用 WebRTC 直连,中继只做 STUN。

**否决理由**:
- 90% 用户在 NAT 后,需要 TURN,延迟劣化
- 多端同时在线时 P2P 拓扑复杂
- 中继仍需做鉴权 + 推送唤醒,功能没省
- 移动网络切换时 WebRTC 重连慢

### 14.2 方案 B:云原生"代理执行"

Agent 不在用户机器跑,而是 AgentWatch 提供云端 VM 跑。

**否决理由**:
- 与 Coding Agent 本地化原则冲突
- 代码上传云端是巨大的合规风险(金融/医疗客户)
- 云 VM 算力贵,跑 agent 不经济
- 失去"无缝 handoff"的核心卖点

### 14.3 方案 C:全 Rust 重写

**否决理由**:
- 工程成本 3x
- Hook 集成需要 Node.js(很多 Coding Agent 的 hook callback 是 Node 脚本)
- 已有先例(agent-pocket)是 Node,跨团队协作更顺

### 14.4 方案 D:中继强制自托管

**否决理由**:
- 90% 早期用户不会自托管
- 自托管走 Docker Compose,云托管走 SaaS,两者并存最优

---

## 15. 开放问题(待 RFC 后续讨论)

| 编号 | 问题                                                                       | 决策时机          |
| ---- | -------------------------------------------------------------------------- | ----------------- |
| O-1  | Web Push 推送内容是否解密后再显示(rich notification)                       | 隐私 vs 体验权衡  |
| O-2  | Agent 多语言/多框架时,Coding Agent 厂商合作模式(技术联盟 vs 商业分成)        | 商业谈判时         |
| O-3  | Always Allow 跨 session 是否启用(目前禁用)                                 | v1.1 决定         |
| O-4  | 企业版是否提供"按角色审批"功能(A 不能批 B 的 HIGH 操作)                   | 企业版 GA 时       |
| O-5  | 录屏回放是否引入,法律风险(尤其欧盟 GDPR)                                  | 法务 review 后     |
| O-6  | 是否做"白盒"模式(把 Companion 完整开源 + 接受社区贡献)                    | 融资后讨论         |

---

## 16. 附录

### 16.1 参考资料

- [agent-pocket-daemon ARCHITECTURE](https://github.com/928PJY/agent-pocket-daemon/blob/main/ARCHITECTURE.md)
- [claude-control README](https://github.com/Unlucko/claude-control)
- [1Password Secret Service API](https://developer.1password.com/docs/cli/secret-service-tutorial)
- [RFC 8628 — OAuth 2.0 Device Authorization Grant](https://oauth.net/2/device-flow/)
- [Web Crypto API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Crypto_API)
- [ChaCha20-Poly1305 AEAD](https://datatracker.ietf.org/doc/html/rfc8439)

### 16.2 术语表

- **NDJSON**: Newline-Delimited JSON,每行一条 JSON 对象
- **AAD**: Additional Authenticated Data,AEAD 的关联认证数据
- **SAS**: Short Authentication String,密码学配对的"短验证码"
- **HKDF**: HMAC-based Key Derivation Function,从一个 key 派生多个 subkey
- **E2E**: End-to-End,端到端加密

### 16.3 文件结构(开发约定)

```
agentwatch/
├── packages/
│   ├── daemon/                # Node 22 + TS
│   │   ├── src/
│   │   │   ├── cli.ts
│   │   │   ├── index.ts        # daemon main loop
│   │   │   ├── adapter/        # AgentAdapter 实现
│   │   │   │   ├── claude-code.ts
│   │   │   │   ├── codex.ts
│   │   │   │   ├── gemini.ts
│   │   │   │   └── opencode.ts
│   │   │   ├── crypto/
│   │   │   │   ├── crypto-engine.ts
│   │   │   │   ├── pairing.ts
│   │   │   │   └── decision-sig.ts
│   │   │   ├── discovery/
│   │   │   ├── hooks/
│   │   │   │   └── hook-server.ts
│   │   │   ├── sessions/
│   │   │   │   └── session-manager.ts
│   │   │   ├── pty/
│   │   │   ├── relay/
│   │   │   ├── lan/
│   │   │   ├── policy/
│   │   │   ├── audit/
│   │   │   └── shared/         # 与 iOS/Android 共享的协议
│   │   ├── test/
│   │   └── package.json
│   ├── pwa/                   # React 19 + Vite
│   ├── ios/                   # Swift + SwiftUI
│   ├── android/               # Kotlin + Compose
│   └── adapter-sdk/           # @agentwatch/agent-adapter-sdk
├── relay/                     # 独立 repo,Cloudflare Workers
├── docs/
│   ├── product/               # PRD / MRD / RFC
│   └── security/              # 密码学 spec
└── .github/workflows/         # CI:三平台 + E2E
```

---

> 文档结束。任何修改请提交 PR 到 `docs/product/agentwatch-rfc-001.md`,**架构级变更需在 #arch-review 中先讨论**。
