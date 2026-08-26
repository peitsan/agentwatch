# RFC 002: 会话监听与持久化基线 — "CLI 多 Agent 终端聚合"产品定位修正

> **状态** Draft
> **作者** AgentWatch 团队
> **日期** 2026-08-27
> **配套** [RFC 001](./agentwatch-rfc-001.md) · [PRD](./agentwatch-prd.md) · [MRD](./agentwatch-mrd.md)
> **触发背景** 与 [LiteyukiStudio/agent](https://github.com/LiteyukiStudio/agent)（Liteyuki Flow）的对比研究

---

## 1. 摘要

RFC 001 把 AgentWatch 定义为"Coding Agent 远程审批工具"。经过与 Liteyuki Flow 的实现对比研究,我们修正产品定位:

> **AgentWatch 不是"远程审批工具",而是"面向 CLI 多类 Agent 终端的聚合版向日葵"。**

- **快捷审批只是基础功能**(入口能力),不是产品终点。
- 产品核心是**会话监听(session monitoring)**:用户能随时看到、随时接入远端任何一台机器上正在运行的所有 Coding Agent 会话。
- 后续将加入**快捷会话接入(session attach)**,逐步取代"SSH 连到机器 → 敲 `opencode` → `/session` 切换 → 配置模型"的整套手动流程。

本文档沉淀三项从 Liteyuki Flow 借鉴的关键能力,作为 v0.3 起的工程基线:

1. **会话日志持久化(Transcript Persistence)** — 会话实时输出落盘,断线/刷新不丢。
2. **WSS 消息持久化(Message Durability)** — 双向消息带序可靠投递,离线不丢,重连补拉。
3. **网络变化识别(Network Transition Detection)** — 在线/离线/切换链路的状态机与感知。

并给出**手机端会话监听模型**:配对后自动拉取"正在执行 + 未过期 1 天"的所有会话,实时订阅其状态与输出。

---

## 2. 背景:为什么修正定位

### 2.1 对比研究结论(与 Liteyuki Flow)

| 维度 | Liteyuki Flow | AgentWatch(v0.2) |
|---|---|---|
| 自身是否 Agent | ✅ 是(ADK 多智能体,猫娘"轻雪") | ❌ 否(不含 LLM) |
| 服务对象 | 用户的自然语言运维需求 | 已有 Coding Agent 的会话 |
| 连接方向 | Local Agent **反向连** Server | Coding Agent → Daemon(Hook) |
| 审批通道 | Web 端明文 WS | Companion 加密 E2E |
| 会话持久化 | ✅ SQLAlchemy + 每 5s flush | ❌ 仅审计日志 |
| 网络感知 | ✅ WS 状态机 + ping/pong | ⚠️ 仅计划 wss 重连 |
| 多用户 | ✅ 完整 | ❌ v0.2 单用户 |

**结论**:Liteyuki 在"会话持久化"和"网络感知"上已经跑通,而 AgentWatch 目前的强项(加密、审批、审计)正好缺这两块。手机端"看会话"是高频诉求(PRD 场景 S2/S3),必须补上。

### 2.2 定位转变:审批 → 会话聚合

旧定位把"审批"当作全部;新定位把它降级为**会话聚合的一个动作**:

```
            ┌─────────────────────────────────────────────┐
            │           AgentWatch (向日葵式)              │
            │                                             │
            │   ┌─────────────┐  ┌──────────────────────┐  │
            │   │ 会话监听     │  │ 会话接入 (v2)        │  │
            │   │ (核心, v0.3) │  │ (后续)               │  │
            │   └──────┬──────┘  └──────────┬───────────┘  │
            │          │                    │              │
            │   ┌──────┴────────────────────┴───────────┐  │
            │   │        快捷审批 (基础能力, 已有)        │  │
            │   └───────────────────────────────────────┘  │
            └─────────────────────────────────────────────┘
```

- **会话监听** = 手机上看到"有 3 台机器的 5 个 Agent 会话在跑,分别做什么、进展如何"。
- **会话接入** = 手机直接接管某个会话的输入,像向日葵连上那台电脑。
- **快捷审批** = 会话在跑的过程中遇到危险操作时,顺手点一下授权。它是能力之一,不是产品本体。

### 2.3 对现有架构的影响

| RFC 001 组件 | 变化 |
|---|---|
| Daemon | 增加 **SessionStore**(持久化) + **NetStatus**(网络感知) |
| Relay | 从"纯转发"升级为支持 **会话目录** 与 **离线消息队列**(仍不解密) |
| Companion | 从"审批 UI"升级为"**会话浏览器 + 审批**" |
| 协议 | 扩展 `session_snapshot` / `session_delta` / `session_subscribe` 等类型 |

---

## 3. 借鉴能力 A:会话日志持久化(Transcript Persistence)

### 3.1 借鉴来源(Liteyuki Flow)

Liteyuki 的 `server/services/chat.py` 有成熟做法:

- **预创建消息记录**:流开始前先写入一条 `role=assistant, status=generating` 的空记录,中途刷新不丢。
- **后台任务 + 队列**:LLM 生成跑在独立后台 task,SSE generator 从 `asyncio.Queue` 读;前端断开**不 cancel 后台任务**,结果照常落库。
- **定期 flush**:每 5 秒把累积内容写入 DB(`content` / `thinking` / `tool_calls` / `parts` 分字段)。
- **流结束收尾**:最终 flush + 更新 `status=done` + 更新会话摘要。

### 3.2 AgentWatch 落地方案

AgentWatch 的 transcript 来自 Coding Agent 的 JSONL(observer 模式 tail),而非自己生成,因此存储设计不同:

#### 3.2.1 存储选择:JSONL 增量 + SQLite 索引

| 层 | 技术 | 理由 |
|---|---|---|
| **原始转录** | `~/.agentwatch/sessions/<id>/transcript.jsonl`(append-only) | 保留完整原始事件,跨平台、易审计 |
| **检索索引** | SQLite(`~/.agentwatch/index.db`,内置 `node:sqlite`) | 按 session/时间/类型/风险检索,替代全量扫描 |
| **会话元数据** | SQLite `sessions` 表 | 状态机字段 + 时间戳 + 摘要 |

> 借鉴点:Liteyuki 用 DB 直接存消息;AgentWatch 用 **JSONL 存原始 + SQLite 建索引**——原始事件不可变便于审计,索引层快查。两者都保证"断线不丢"。

#### 3.2.2 会话表 Schema(SQLite)

```sql
CREATE TABLE sessions (
  id            TEXT PRIMARY KEY,          -- session uuid
  agent         TEXT NOT NULL,             -- claude-code | codex | gemini-cli | opencode
  machine_id    TEXT NOT NULL,             -- 运行所在 daemon
  title         TEXT,                      -- 自动标题(借鉴 Liteyuki)
  status        TEXT NOT NULL,             -- running | paused | ended | expired
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL,
  last_event_at INTEGER,                   -- 最近一次 transcript 事件时间
  last_seq      INTEGER DEFAULT 0,         -- 已落盘的 transcript 序列号
  summary       TEXT                       -- 前 N 条关键事件摘要(供列表预览)
);
```

#### 3.2.3 写入路径

```
Coding Agent JSONL ──tail──▶ observer ──解析──▶ transcript.jsonl (append)
                                    │
                                    └──▶ 每 2s 批量更新 SQLite:
                                          - last_event_at / last_seq / status
                                          - 摘要缓存
```

- **增量写入**:observer 每收到新事件,`append` 一行到 JSONL,并维护内存中的 `last_seq`。
- **批量 flush**:每 2 秒(或攒满 100 条)把 `last_seq/last_event_at/summary` 写一次 SQLite,避免高频 DB 写。
- **崩溃恢复**:重启后从 SQLite 读 `last_seq`,从 JSONL 对应偏移继续 tail,不重复不丢失。

#### 3.2.4 事件模型(TranscriptEvent)

```typescript
interface TranscriptEvent {
  seq: number;              // 单调递增,全局有序
  ts: number;               // 事件发生时间
  kind: 'tool_start' | 'tool_end' | 'text' | 'thinking'
      | 'approval_request' | 'approval_response' | 'user_input'
      | 'system' | 'error' | 'status_change';
  agent?: string;           // 子 agent 名(多 agent 时)
  payload: unknown;         // 各 kind 自有结构
}
```

> `seq` 是关键:它是断线补拉、增量同步、UI 去重的基础(见 §4.2)。

---

## 4. 借鉴能力 B:WSS 消息持久化(Message Durability)

### 4.1 借鉴来源(Liteyuki Flow)

Liteyuki 的 `local_agent/src/connection.ts`:

- **WS 状态机**:`disconnected / connecting / connected / error`,断线自动 3s 重连。
- **应用层心跳**:每 10s `ping`,服务端回 `pong`;同时 WS 层 `ws.ping()` 保活。
- **pending 确认**:审批请求用 `pendingConfirms: Map<request_id, {resolve, timer}>`,120s 超时自动拒绝。

### 4.2 AgentWatch 增强:双向可靠投递

Liteyuki 的持久化是**单向**(Local Agent → Server 的执行结果)。AgentWatch 需要**双向**(审批决策、会话接入输入都要可靠送达),因此引入 **outbox / inbox + seq 同步**:

#### 4.2.1 每方向一个带序消息流

| 方向 | 生产者 | 消费者 | 存储 |
|---|---|---|---|
| Daemon → Companion | 会话事件、审批请求、输出流 | 手机端展示/审批 | daemon outbox + relay 离线队列 |
| Companion → Daemon | 审批决策、会话输入、Panic | 决策验证、PTY 注入 | companion outbox(IndexedDB) |

#### 4.2.2 可靠投递协议

```
发送方                                  接收方
   │ 1. 本地 outbox 追加 msg{seq, type, ...}   │
   │ 2. 建 wss 发送(带 seq)                    │
   │ 3. 收到 ack{seq} → 从 outbox 移除         │
   │ 4. 未 ack / 断线 → 保留在 outbox          │
   │                                          │
   │ 重连后:                                   │
   │ 5. 发送 sync{from_seq}                   │
   │ ◀────── 接收方回 [ {seq>=from_seq}... ]  │
```

- **daemon outbox**:`~/.agentwatch/sessions/<id>/outbox.jsonl`(append-only,带 ack 标记)。
- **companion outbox**:IndexedDB `outbox` store(带离线重放)。
- **幂等**:接收方按 `seq` 去重,重复投递只应用一次。
- **网络断开不丢**:离线期间消息留在 outbox,重连后按 `from_seq` 补拉(借鉴 Liteyuki 的"前端断开后台任务照跑"思路)。

#### 4.2.3 Relay 的离线缓存升级

RFC 001 §6 规定 Relay 离线缓存 10 分钟。v0.3 起扩展为**会话目录 + 带序离线队列**:

| Relay 能力 | 说明 |
|---|---|
| **路由表** | peer_id → 连接(已有) |
| **离线消息队列** | 每个 offline companion 保留最近 N 条带序 blob(默认 100 条 / 24h) |
| **会话目录(元数据)** | 每台 daemon 上报 `{machine_id, sessions:[{id,status,last_event_at}]}` 的**脱敏摘要**,Relay 不存内容,只存状态摘要,用于手机端"快照列表" |

> 关键:Relay 仍然**不解密 blob**。会话目录只含状态摘要(不敏感),供 Companion 离线/冷启动时快速渲染列表;详细内容走 E2E 拉取。

---

## 5. 借鉴能力 C:网络变化识别(Network Transition Detection)

### 5.1 为什么需要

手机端核心体验是"实时看会话"。而手机网络极不稳定:WiFi↔蜂窝切换、锁屏、进电梯、省电模式杀后台。若把"连接断开"当普通错误处理,会频繁假断线、漏事件、体验差。

### 5.2 借鉴来源 + AgentWatch 增强

| Liteyuki(基线) | AgentWatch(增强) |
|---|---|
| WS 状态机 + 3s 固定重连 | **指数退避**重连(1s/2s/4s/.../60s 上限) + 抖动 |
| 每 10s 应用层 ping/pong | 分层探测:WS 层 + 应用层 + 心跳超时判定 |
| 无网络类型感知 | **网络类型/切换事件**识别(WiFi↔蜂窝、可达性变化) |
| 无前后台感知 | **前后台切换**感知(锁屏重连、退后台挂起) |

#### 5.2.1 连接状态机

```
        ┌────────────┐  触发   ┌──────────────┐
        │  connected  │ ──────▶│  verifying    │  疑似断线,先探测
        └─────────────┘        └──────────────┘
             ▲                       │
             │ 恢复                   │ 确认断开
             │                       ▼
        ┌─────────────┐        ┌──────────────┐
        │  reconnecting│◀──────│  disconnected │
        └─────────────┘        └──────────────┘
```

- **connected**:正常收发。
- **verifying**:收到异常或心跳超时 → 进入"验证"态,尝试 ping,不立刻报错(避免误报)。
- **disconnected**:确认断开,记录时间点 + 原因(网络切换/超时/被杀)。
- **reconnecting**:指数退避重连,成功后 `sync` 补拉。

#### 5.2.2 三层心跳探测

| 层 | 机制 | 阈值 |
|---|---|---|
| **WS 层** | `ws.ping()`,等 pong | 2 次未 pong → verifying |
| **应用层** | 自定义 `ping/pong` 消息(带 seq) | 3 次未回 → disconnected |
| **可达性** | `navigator.onLine`(PWA) + 网络类型事件 | 离线即停连,在线再重连 |

#### 5.2.3 事件上报到 UI

```
onNetStatus(status: {
  phase: 'connected' | 'verifying' | 'disconnected' | 'reconnecting';
  lastChangeTs: number;
  reason?: 'wifi' | 'cellular' | 'offline' | 'timeout' | 'killed';
  backoffMs?: number;
})
```

UI 顶部状态点随之变色(绿/黄/红),并显示当前是"WiFi / 蜂窝 / 离线"。手机端据此决定:是否立即重连、是否暂停/恢复事件流、是否提示用户。

---

## 6. 手机端会话监听模型(Session Monitoring)

### 6.1 核心业务模型:会话监听优先

手机端不是"审批优先",而是**会话监听优先**。审批只是会话中的一个动作。首屏是一个"会话列表",而非"待审批列表"。

### 6.2 配对后的自动会话拉取

> **需求原文**:手机端配对后会自动拉取正在服务器上正在执行 + 未过期 1 天的所有会话。

#### 6.2.1 拉取规则

| 规则 | 值 |
|---|---|
| 拉取时机 | 配对完成瞬间 + 每次重连成功 + 手动刷新 |
| 范围 | 该 daemon 上**所有**会话 |
| 过滤(服务端) | `status='running' OR (status='ended' AND updated_at >= now-1d)` |
| 排序 | `running` 优先,其余按 `updated_at` 倒序 |
| 上限 | 单次最多 200 个会话(防首屏过重) |

#### 6.2.2 快照接口(经 Relay,解密后)

```
Companion ──▶ GET session_snapshot (经 relay 路由到 daemon)
Daemon    ──▶ 返回:
{
  "machine": { "id": "...", "name": "Tom's MacBook", "os": "darwin" },
  "sessions": [
    {
      "id": "...", "agent": "opencode", "status": "running",
      "title": "fix login bug", "created_at": ..., "last_event_at": ...,
      "pending_approvals": 2,
      "last_summary": "正在跑 pnpm test..."
    }
  ]
}
```

> 解密在 Companion 本地完成;快照经 E2E 加密传输,Relay 只看得到脱敏目录。

#### 6.2.3 会话状态机

```
          ┌────────┐
          │ running│ ◀── 正在执行(核心可监听态)
          └───┬────┘
              │ PTY 失联 / 用户 takeover
              ▼
          ┌────────┐
          │ paused │ ◀── 挂起,等接管
          └───┬────┘
              │ 恢复
              ▼
          ┌────────┐   1 天无更新   ┌──────────┐
          │ ended  │ ─────────────▶│ expired   │  (从列表剔除)
          └────────┘               └──────────┘
```

- **running**:实时订阅其输出流。
- **paused**:显示"等待接管",可一键 Take Over。
- **ended**:近 1 天内可回看完整转录 + 审批历史。
- **expired**:超过 1 天未更新,从活跃列表剔除,但原始 JSONL 仍在本地(可归档查询)。

### 6.3 会话订阅(实时增量)

#### 6.3.1 订阅协议

```
Companion ──▶ { type: 'session_subscribe', session_id, from_seq }   (订阅)
Daemon    ──▶ { type: 'session_delta', session_id, events: [{seq,...}], new_status }
Companion ──▶ { type: 'session_unsubscribe', session_id }           (退订)
```

- **首次订阅**:`from_seq` 传 0 或上次已知 `last_seq`,daemon 补发该 seq 之后的事件(全量回放或增量)。
- **增量推送**:运行中事件实时 `session_delta` 推送,自带 `seq`,Companion 按 `seq` 去重、追加。
- **断线重连**:重连后重新 `session_subscribe`,`from_seq = 本地已收最大 seq`,无缝续传。
- **权限**:只允许订阅本 daemon 下、未过期的会话(与快照同一过滤规则)。

#### 6.3.2 列表实时刷新

- 首屏靠 **快照**(冷启动,秒开)。
- 之后靠 **增量订阅**:每会话一条 `session_delta`,更新 `last_event_at` / `status` / `last_summary`。
- 顶部状态点 = §5 的网络状态;会话卡片角标 = 待审批数。

### 6.4 手机端信息架构(修订 PRD §6.1)

```
Home
├── 顶部:网络状态点(WiFi/蜂窝/离线) + 活跃会话数 + Panic
├── 主 Tab
│   ├── Sessions (会话, 首屏)      ← 新增,核心
│   │   ├── 运行中会话平铺(卡片:agent/标题/摘要/待审批角标)
│   │   ├── 近 1 天已结束会话(灰显,可回看)
│   │   └── 点进 Session 详情
│   ├── Approvals (审批)            ← 从首屏降级为 Tab
│   │   └── 待审批卡片堆(按风险排序)
│   └── History (历史)              ← 保留
└── 详情页
    ├── Session 详情
    │   ├── 实时输出流(xterm.js 渲染)
    │   ├── 输入框(会话接入, v2 起)
    │   ├── 快捷审批(遇到危险操作时)
    │   └── Take Over / 终止
    └── 审批详情(命令预览/影响/风险/Allow/Deny/Always Allow)
```

---

## 7. 后续:快捷会话接入(Session Attach, v2 方向)

### 7.1 目标:取代 SSH 手动流程

现状(用户要手动做的):

```
SSH user@host            → 连上机器
cd /path/to/project      → 进目录
opencode                 → 启动 Agent
/session                 → 切换/新建会话
(配置模型/参数)          → 手动配置
```

**AgentWatch 目标**:手机(或任意 Companion)直接呈现该机器上已有的会话列表 → 点一下"接入" → 立刻进入该会话的输入/输出交互,**无需 SSH、无需敲 `/session`、无需重新配置模型**。像向日葵"远程桌面连上去就用",这里是"远程会话连上去就用"。

### 7.2 实现要点

| 能力 | 依赖 | 说明 |
|---|---|---|
| **会话接入** | Observer → Controller 模式(RFC 001 §5.2) | Companion 输入经 daemon → PTY 注入到目标会话 |
| **会话切换** | `/session` 语义映射 | daemon 把"接入指令"翻译为对应 agent 的 session 切换命令 |
| **模型配置** | 适配层注入 | daemon 持有目标 agent 的配置句柄,接管其模型/参数设置 |
| **鉴权** | E2E 配对(RFC 001 §4) | 接入前校验 Companion 决策签名 + 会话归属 |

> v0.3 先做**只读监听 + 审批**;v2 放开**写入接入**。接入是高权限动作,需额外二次确认(借鉴 Liteyuki 的 sudo 密码审批,但走 E2E)。

---

## 8. 协议扩展(WSS 消息类型)

在 RFC 001 §4.4 的消息类型基础上新增:

| type | 方向 | 说明 |
|---|---|---|
| `session_snapshot` | D→C | 会话列表快照(§6.2.2) |
| `session_subscribe` | C→D | 订阅某会话增量 |
| `session_unsubscribe` | C→D | 退订 |
| `session_delta` | D→C | 会话增量事件(带 seq) |
| `net_status` | D→C / C→D | 网络状态变化上报 |
| `msg_ack` | 双向 | 可靠投递确认 |
| `msg_sync` | 双向 | 断线补拉请求 |
| `session_attach` | C→D | 会话接入请求(v2) |

所有消息仍走 RFC 001 的加密载荷格式(`v/type/session_id/nonce/ts/payload`),`payload` 内新增上述字段。

---

## 9. 工程实施路线

| 阶段 | 范围 | 借鉴能力 |
|---|---|---|
| **v0.3** | SessionStore(SQLite + JSONL)、transcript 增量持久化、outbox 可靠投递、net_status 状态机、快照 + 订阅协议 | A + B + C 全部落地 |
| **v0.4** | Companion 会话列表 UI(取代审批首屏)、Relay 会话目录 + 离线队列 | A/B 端到端打通 |
| **v1.0** | 自托管 Relay 全功能、多端同步、会话回看归档 | 生产就绪 |
| **v2.0** | 会话接入(取代 SSH)、`/session` 切换、模型配置托管 | 向日葵式聚合终端完成 |

---

## 10. 开放问题

| 编号 | 问题 | 决策时机 |
|---|---|---|
| N-1 | 会话快照经 Relay 的脱敏目录是否满足隐私?内容仍 E2E,但状态摘要泄露"在跑什么" | v0.3 前 |
| N-2 | outbox 保留期:本地 JSONL / IndexedDB 各保留多久(建议 7 天) | v0.3 前 |
| N-3 | 会话订阅的并发上限:一台 daemon 最多支持多少同时订阅(建议 50) | v0.4 |
| N-4 | 网络状态识别的误判率:如何权衡"假断线"与"延迟感知" | v0.3 实测 |
| N-5 | 会话接入的二次确认:是否需要像 sudo 一样的密码门槛 | v2.0 |

---

> 文档结束。任何修改请提交 PR 到 `docs/product/agentwatch-rfc-002.md`,重大变更需在 RFC 001/002 中先讨论。
