# AgentWatch — 产品需求文档（PRD）

> **代号** AgentWatch
> **版本** v0.1 (Draft)
> **撰写日期** 2026-08-26
> **目标读者** 研发、产品、运营、合作方
> **状态** 待评审

---

## 1. 文档目的与背景

### 1.1 文档目的

本文档定义 **AgentWatch** 这款产品的功能范围、用户场景、核心流程、边界条件与非目标,作为后续设计、研发、测试、运营的统一参考。所有功能开发需以本文档为准,变更需走 RFC 流程。

### 1.2 背景

2024 年起,以 Claude Code、Codex、Gemini CLI 为代表的"终端原生 AI 编程代理"(以下简称 **Coding Agent**)迅速普及。这类工具被开发者描述为"坐在 IDE 里的新同事":能读仓库、改代码、跑命令、提交 PR,但每次执行敏感动作(写文件、跑测试、删资源、外发请求)都需要在终端里按一下确认。

这套"每动一下就要看一眼"的交互模式,在以下场景失效:

- **离开工位**:外出、通勤、午休时,代理在跑长任务,开发者无法即时确认
- **多端并行**:开发者同时开 3-5 个 agent 任务,无法实时盯所有终端
- **风险盲区**:代理在 IDE 集成里自动执行,开发者根本没意识到有 prompt
- **多设备**:希望用手机/平板远端接手或监控,而不是必须回终端

2026 年 4 月,GitHub 调研发现:

- **agent-pocket-daemon**(928PJY,Mac+iOS)首次完整跑通"daemon 中继 + 手机审批"路径,但**只支持 Mac+Claude Code+iOS**
- **claude-control**(Unlucko,PWA)用 PWA + 真实 PTY 实现了"任意设备打开浏览器即可远端控制",但**无审批加密,无状态保护**

两个项目各有 50% 的解,合在一起就是 AgentWatch 的形态。

### 1.3 立项依据

| 维度         | 现状痛点                                        | AgentWatch 承诺                                  |
| ------------ | ----------------------------------------------- | ------------------------------------------------ |
| **场景**     | 终端必须实时盯                                   | 离开工位也能收审批、接手任务                       |
| **设备**     | 仅 Mac 桌面终端                                  | 手机/PWA/平板全端                                 |
| **多任务**   | 多个 agent 切窗口,容易漏审批                     | 通知中心聚合,平铺视图                            |
| **平台**     | agent-pocket 只支持 Mac;claude-control 仅 Claude | Windows / Linux / macOS;Claude / Codex / Gemini / opencode |
| **安全**     | agent-pocket E2E 强但难自部署;claude-control Bearer token 弱 | 保留 E2E,同时支持自部署 + 托管                   |
| **审计**     | 终端里按 y 完事,事后查不到                       | 全量审批日志,可追溯、可回放                      |

---

## 2. 名词定义

| 术语           | 定义                                                                       |
| -------------- | -------------------------------------------------------------------------- |
| **Coding Agent** | 终端原生的 AI 编程代理,本文以 Claude Code / Codex / Gemini CLI / opencode 为代表 |
| **Daemon**     | 用户机器上常驻的轻量进程,负责发现 Agent、转发事件、托管审批               |
| **Companion**  | 手机/平板端应用,负责推送通知、审批交互、消息回传                           |
| **Relay**      | 公网中继服务,负责 Companion ↔ Daemon 的寻址与转发,不解密载荷               |
| **Hook**       | Coding Agent 内置的回调机制(如 Claude Code 的 `PreToolUse`、`PermissionRequest`) |
| **审批请求 (Approval Request)** | Agent 触发的"我要执行 X,需要授权"消息                       |
| **Risk Tier** | LOW / MEDIUM / HIGH / CRITICAL 四级风险等级,影响 UI 强调与默认值          |
| **Always Allow** | 同一 session 内对同 pattern 永久放行,落到本地策略文件                      |
| **Panic**      | 一键终止所有 Agent 进程 + 断开所有 session 的紧急指令                      |
| **Handoff**    | 终端 ↔ 手机的会话状态无缝切换(Observer 模式 ↔ Controller 模式)            |

---

## 3. 用户与场景

### 3.1 目标用户

| 用户画像                | 占比(估) | 核心痛点                                    |
| ----------------------- | -------- | ------------------------------------------- |
| **独立开发者 (Indie)**  | 50%      | 多任务并行,常外出,想手机接手               |
| **团队 Lead / 架构师**  | 20%      | 审批下属机器上的 Agent 任务,需要审计       |
| **DevOps / SRE**        | 15%      | 跨多台机器批量管理 Agent,需要中心化         |
| **安全 / 合规**         | 10%      | 需要"谁在何时批了什么"的完整记录            |
| **Agent 二次开发者**    | 5%       | 自行实现 agent,需要可复用的远程控制 SDK      |

### 3.2 核心场景

#### 场景 S1: 外出时收到审批推送

> 开发者正在地铁上,Mac 上的 Claude Code 准备 `rm -rf node_modules && pnpm install`。
> 手机弹出通知 → 点开 → 看到命令预览、风险等级、变更影响 → 点"允许" → Mac 继续执行,3 秒后手机收到"已执行完成"通知。

**频率**:每天 5-20 次(活跃用户)

#### 场景 S2: 临时换手机接手任务

> 开发者正在咖啡厅用手机 PWA 看 agent 输出,觉得某些细节需要追问。
> 在 PWA 输入框打字 → 消息加密上行 → Mac 终端的 Claude Code 看到这条新消息 → 继续推进。
> 回到工位,打开终端,继续操作,状态完全一致。

**频率**:每周 1-3 次

#### 场景 S3: 多任务平铺

> 开发者同时跑 4 个 agent 任务(前端、后端、文档、测试)。
> 终端里开 4 个 tab;手机里进入 AgentWatch → 看到 4 个 session 平铺 → 任一点开全屏看实时输出 → 不同 session 的审批独立处理。

**频率**:深度用户每天,普通用户每周

#### 场景 S4: 团队统一审批

> 公司内部 3 个工程师都在用 Coding Agent,Lead 想看到"谁在跑什么、哪些是高风险操作"。
> 部署一个公司自托管的 Relay → 所有人的 session 元数据(脱敏后)汇总到一个 dashboard → Lead 只能看到自己的 + 团队的"待审批 HIGH/CRITICAL"。

**频率**:每个工作日

#### 场景 S5: 出错时紧急止损

> 开发者意识到某个 agent 进入了循环,正在疯狂 push commit。
> 在手机点 Panic → 立刻杀掉所有 Claude/Codex 进程 + 断开所有 session + 锁住 5 分钟不能再启动。
> 回到工位查看审计日志,复盘。

**频率**:每月 0-1 次

### 3.3 反场景(明确不做)

- ❌ **Agent 的"思考过程"深度同步**:只同步审批/输出/输入,不展示完整的 chain-of-thought
- ❌ **IDE 插件控制**(VS Code 扩展、JetBrains 插件):v1 不做,只覆盖终端原生 agent
- ❌ **自动审批**:不做"我信任这台机器一小时"的模式(安全考虑)
- ❌ **跨用户代理协作**:不让 A 帮 B 批,A 只能管自己的
- ❌ **多语言模型/多 agent 框架的 Marketplace**:v1 只支持 4 个主流,后期开源插件机制

---

## 4. 产品功能范围

### 4.1 功能全景图

```
┌────────────────────────────────────────────────────────────────────────┐
│                            AgentWatch v1                              │
├────────────┬────────────┬────────────┬────────────┬──────────────────┤
│  Daemon    │  Relay     │ Companion  │  PWA       │  Self-host       │
│ (host)     │ (cloud)    │ (iOS+And)  │ (browser)  │  (enterprise)    │
├────────────┼────────────┼────────────┼────────────┼──────────────────┤
│ • 发现     │ • 寻址     │ • 推送     │ • 实时终端 │ • Docker Compose │
│ • Hook 集成│ • 转发     │ • 审批交互 │ • 多端登录 │ • Helm Chart     │
│ • PTY 注入 │ • 鉴权     │ • 历史     │ • 语音输入 │ • SSO 对接       │
│ • PTY 监看 │ • 离线缓存 │ • 设置     │ • 离线缓存 │ • 审计导出       │
│ • 状态同步 │ • 健康检查 │ • 多设备   │ • 安装到桌面 │ • 自定义策略   │
└────────────┴────────────┴────────────┴────────────┴──────────────────┘
```

### 4.2 功能列表(按 P0/P1/P2 划分)

#### P0 — 必做(MVP)

| 编号 | 功能                           | 描述                                                                       |
| ---- | ------------------------------ | -------------------------------------------------------------------------- |
| F-001 | Daemon 安装与启动              | `agentwatch start` / `--lan` / `--relay-url <url>` 三种模式                |
| F-002 | 多 Coding Agent 自动发现       | Claude Code / Codex / Gemini CLI / opencode 的 session 自动扫描             |
| F-003 | Hook 集成                      | 通过 Coding Agent 的 hook 拦截权限请求,转发给 Companion                    |
| F-004 | E2E 加密中继                   | X25519 ECDH + ChaCha20-Poly1305 + Ed25519 签名(继承自 agent-pocket)        |
| F-005 | Companion 配对                 | 二维码 + 6 位 SAS 验证码                                                    |
| F-006 | 一键审批(Allow / Deny)        | LOW 默认 Allow,MEDIUM 默认 Allow,HIGH 默认 Deny,CRITICAL 强制人工看详情    |
| F-007 | Always Allow                   | session 级,同 pattern 二次出现自动放行,落到 `~/.agentwatch/policy.json`    |
| F-008 | 终端 ↔ 手机 Handoff            | Observer / Controller 模式互转,状态实时同步                                |
| F-009 | Panic 紧急中断                 | `agentwatch panic` 或 Companion 长按 logo 3 秒                            |
| F-010 | iOS Companion App              | 推送 + 审批 + 历史 + 多 session 平铺                                       |
| F-011 | Web PWA Companion              | 浏览器端,无需安装,功能与 iOS 对齐(语音输入为加分项)                       |
| F-012 | 审计日志                       | 每条审批/动作/中断都记录,可按 session / 时间 / 类型检索,本地 + 同步       |
| F-013 | 跨平台 Daemon                  | macOS / Windows / Linux 至少各 1                                            |
| F-014 | 状态指示                       | Daemon 在终端写一行小图标,表示 Companion 已连接                            |

#### P1 — 重要(在 v1 周期内做)

| 编号 | 功能                          | 描述                                                                          |
| ---- | ----------------------------- | ----------------------------------------------------------------------------- |
| F-101 | Android Companion App         | 与 iOS 功能对齐                                                              |
| F-102 | 自托管 Relay                  | Docker Compose 一键起,文档 + 镜像仓库                                         |
| F-103 | 团队 Dashboard                | 团队 Leader 看团队脱敏后的待审批 + 风险趋势                                  |
| F-104 | 智能风险分级                  | 根据命令/文件路径/历史行为自动判 Risk Tier                                    |
| F-105 | 多设备同步                    | 同一账号可在多个 Companion 端登录,审批消息广播(去重)                        |
| F-106 | 远程开始任务                  | 在手机/浏览器起一个新 session(Controller 模式),无需 Mac 在身边               |
| F-107 | 飞书/钉钉/Telegram/Slack 桥接 | 对企业用户,通过 IM 收审批;同时保留 PWA                                      |
| F-108 | Tiling 多任务视图             | 继承自 claude-control,手机/平板同时看多个 session                            |
| F-109 | 计划审批(Plan Review)         | 看到 agent 给的整段计划,一键通过/打回,继承自 agent-pocket                   |
| F-110 | 离线模式                      | 网络断开时,Companion 缓存审批决策,恢复后批量回放                            |

#### P2 — 加分项(路线图)

| 编号 | 功能                       | 描述                                                                  |
| ---- | -------------------------- | --------------------------------------------------------------------- |
| F-201 | Voice input                | 浏览器/手机语音转文字,作为 prompt 输入                               |
| F-202 | 子 agent 可视化            | 多 agent 协作时显示层级树(继承自 agent-pocket)                       |
| F-203 | 审批模板                   | "对所有 Read 操作自动放行 30 分钟"等场景化快捷配置                  |
| F-204 | Webhook 通知               | 团队 Slack/Discord 收到"开发者 X 刚批准了 CRITICAL 操作"              |
| F-205 | 端到端录屏                 | 高风险操作前的"30 秒屏幕录像",事后回放                              |
| F-206 | IDE 插件                   | VS Code / JetBrains 集成(明确为 v2)                                |
| F-207 | Marketplace                | 第三方 agent 适配器、审批规则插件                                    |

---

## 5. 用户流程

### 5.1 首次安装与配对

```
┌────────┐  ┌──────────┐  ┌────────┐  ┌──────────┐
│ 用户   │  │ Terminal │  │ Daemon │  │ Companion│
└───┬────┘  └────┬─────┘  └───┬────┘  └─────┬────┘
    │             │            │             │
    │ 1. install via brew / scoop / npm -g     │
    ├─────────────▶            │             │
    │             │            │             │
    │ 2. agentwatch start      │             │
    ├─────────────▶            │             │
    │             │ 3. 生成 QR │             │
    │             │ ◀──────────┤             │
    │             │ 4. 显示 QR │             │
    │             │  + 6位 SAS │             │
    │             │            │             │
    │             │            │ 5. 扫 QR     │
    │             │            │ ◀───────────┤
    │             │            │ 6. ECDH     │
    │             │            │ ◀─────────▶ │
    │             │            │ 7. SAS 校验 │
    │             │ 8. 用户比对 6 位数         │
    │             │ ◀─────────▶ │             │
    │             │ 9. 确认匹配 │             │
    │             ├────────────▶             │
    │             │ 10. 持久化  │             │
    │             │    ~/.agentwatch/keys    │
    │ 11. "Connected to <device>"             │
    │ ◀──────────┤            │             │
    │             │            │             │
```

**异常处理**:

- 步骤 8 数字不匹配 → 立即断开,30 秒内禁止同 IP 重试,告警到日志
- 步骤 5 扫码失败 → 提供 fallback "URL 配对"(`agentwatch pair --url`)
- 步骤 10 持久化失败 → 提示重试,失败 3 次后中止,生成 bug report

### 5.2 日常审批(典型 happy path)

```
┌────────┐  ┌──────────┐  ┌────────┐  ┌────────┐  ┌──────────┐
│ Agent  │  │ Daemon   │  │  Relay │  │Companion│  │ 用户     │
└───┬────┘  └────┬─────┘  └───┬────┘  └────┬────┘  └─────┬────┘
    │            │             │            │             │
    │ 1. PreToolUse 回调        │            │             │
    ├───────────▶│            │            │             │
    │ 2. daemon 阻塞 Claude, 等待审批         │             │
    │ 3. 加密 envelope {cmd, risk, path}      │             │
    │            ├───────────▶│            │             │
    │            │            │ 4. push 通知  │             │
    │            │            ├───────────▶│             │
    │            │            │            │ 5. 振动+弹窗 │
    │            │            │            ├────────────▶│
    │            │            │            │ 6. 用户点 Allow │
    │            │            │            │ ◀────────────┤
    │            │            │ 7. 加密 envelope {decision: ALLOW, sig} │
    │            │ ◀───────────┤            │             │
    │ 8. 验签 + 转发 decision │            │             │
    │ ◀────────────┤            │            │             │
    │ 9. Claude 继续执行        │            │             │
    │            │            │            │ 10. 静默通知"已批准"  │
    │            │            │            ├────────────▶│
    │ 11. PostToolUse 结束      │            │             │
    ├───────────▶│            │            │             │
```

**超时策略**:Hook 默认 10 分钟,AgentWatch 默认等 2 分钟;超时 = Deny,可在设置里调到 10 分钟上限。

### 5.3 Panic 流程

```
1. 用户在 Companion 长按 logo 3 秒(防误触)
2. 客户端发 {type: PANIC, sig} 给 daemon
3. daemon 验证签名后:
   a. kill -9 所有 Claude/Codex/Gemini 进程
   b. 关闭所有 session
   c. 在 ~/.agentwatch/lock 写 5 分钟锁
   d. 锁定期间 agentwatch start 拒绝启动
4. 向所有已登录的 Companion 广播 "Panic executed by <device>"
5. 写审计: type=PANIC, actor=<device>, ts=...
```

### 5.4 Handoff: 终端 → 手机

```
1. 用户关闭 Mac 盖子(或主动关掉终端 tab)
2. Daemon 1s 内检测到 PTY 失联
3. 立即把 session 状态标记为 "stale-observer"
4. Companion 收到 "session waiting for you"
5. 用户在 PWA 点 "Take Over" → session 升为 Controller
6. 后续输入全部走 PWA 文本框
7. 用户回到工位 → 打开终端 → 输入 agentwatch resume
8. Daemon 把 session 降回 Observer
9. 状态合并,无丢失
```

---

## 6. 信息架构

### 6.1 Companion (iOS / Android / PWA) 页面

```
Home
├── 顶部状态栏
│   ├── Daemon 连接状态(绿/黄/红)
│   ├── 当前活跃 session 数
│   └── Panic 按钮
├── 主内容(三个 Tab)
│   ├── Now (实时)
│   │   ├── 待审批卡片堆(按风险等级排序)
│   │   ├── 活跃 session 平铺视图
│   │   └── 实时输出流(进入 session 后)
│   ├── History (历史)
│   │   ├── 全部 session 列表(按时间倒序)
│   │   ├── 每条 session 详情(审批/输出/输入)
│   │   └── 搜索 + 过滤
│   └── Settings
│       ├── 设备管理(已配对/新配对/移除)
│       ├── 通知偏好(静默时段/类型过滤)
│       ├── 风险策略(默认 Always Allow 哪些)
│       ├── 网络(Relay URL/LAN/自托管)
│       ├── 安全(生物识别/锁屏超时)
│       └── 关于
└── 详情页
    ├── Session 详情
    │   ├── 实时输出(类 xterm.js)
    │   ├── 输入框(底部固定)
    │   ├── 快捷审批
    │   └── 右上角菜单(Take Over / 终止)
    ├── 审批详情
    │   ├── 命令/操作预览
    │   ├── 影响范围(diff/path/网络域)
    │   ├── 风险等级 + 解释
    │   └── Allow / Deny / Always Allow 按钮
    └── Agent Team 视图(多 agent 时)
        ├── 树状层级
        ├── 每个节点的当前任务
        └── 节点间消息流
```

### 6.2 Daemon 命令

```
agentwatch start                  # 默认模式(走托管 Relay)
agentwatch start --lan            # 仅局域网(Bonjour 发现)
agentwatch start --relay-url X    # 自托管 Relay
agentwatch stop
agentwatch restart
agentwatch status                 # 状态总览(JSON)
agentwatch pair                   # 配对(可加 --reset / --url)
agentwatch unpair                 # 解除配对
agentwatch sessions               # 列出发现的所有 session
agentwatch history <id>           # 导出某 session 审批历史
agentwatch panic                  # 紧急中断
agentwatch policy                 # 查看/编辑策略
agentwatch logs [-f]              # 实时日志
agentwatch doctor                 # 诊断(网络/依赖/权限)
```

### 6.3 数据模型(本地存储,JSON)

```jsonc
// ~/.agentwatch/config.json
{
  "version": 2,
  "relay": {
    "mode": "cloud | lan | self-hosted",
    "url": "wss://relay.agentwatch.dev",
    "lanBonjourName": "Tom's MacBook"
  },
  "pairing": {
    "peerId": "uuid-v4",
    "publicKey": "x25519-base64",
    "signingPubKey": "ed25519-base64",
    "devices": [
      { "id": "device-1", "name": "Tom's iPhone", "addedAt": 1234567890 }
    ]
  },
  "policy": {
    "defaults": {
      "toolBash": "prompt",
      "toolEdit": "always-allow-this-session",
      "toolRead": "always-allow-this-session"
    },
    "sessionOverrides": {
      "<sessionId>": { "toolBash": "always-allow-this-session" }
    }
  },
  "lock": { "until": 0, "reason": "" }
}

// ~/.agentwatch/audit.jsonl  (append-only)
{"ts":..., "session":"...", "type":"approval", "tool":"Bash",
 "cmd":"rm -rf node_modules", "risk":"MEDIUM",
 "decision":"allow", "actor":"device-1", "sig":"..."}
```

---

## 7. 风险与边界

### 7.1 安全模型

| 威胁                                  | 缓解                                                                       |
| ------------------------------------- | -------------------------------------------------------------------------- |
| 中继被攻破                            | 全部载荷 E2E 加密(ChaCha20-Poly1305),中继只看到 peer ID 和长度            |
| MITM 配对                             | 6 位 SAS 用户可视比对;不匹配则连接被双方立即断开                           |
| Daemon 端密钥泄露                     | 私钥加密落盘,OS keychain(macOS)/DPAPI(Windows)/libsecret(Linux) 保护     |
| Companion 设备丢失                    | `agentwatch unpair --all` 立即吊销;每台设备独立密钥                       |
| 中继推送泄露隐私                      | 推送载荷只含"你有一条待审批",具体内容等 Companion 解密后拉取               |
| 越权 Companion 决策                   | Ed25519 签名验证决策来源,daemon 拒收未签名/签名错的消息                    |
| 重放攻击                              | 每条消息带 monotonic nonce + timestamp,daemon 维护 LRU 拒绝重放            |
| 恶意 Coding Agent 绕过 Hook           | 提供独立 `agentwatch verify` 子命令,事后审计 vs Hook 日志找漏接            |
| 终端被中间人劫持(SSH 场景)            | Companion 始终显示"远端主机 fingerprint",改动时高亮告警                    |

### 7.2 性能预算

| 指标                              | 目标                |
| --------------------------------- | ------------------- |
| Daemon 内存占用(空闲)            | < 80 MB             |
| Daemon 内存占用(10 活跃 session) | < 250 MB            |
| 审批往返延迟(本地 Relay)         | P50 < 300 ms / P95 < 800 ms |
| 审批往返延迟(自托管 Relay)       | P50 < 600 ms / P95 < 1.5 s |
| CPU 占用(空闲)                   | < 1%                |
| 启动到完成配对                    | < 30 秒             |
| Hook 拦截到入队等待              | < 50 ms             |
| 推送抵达手机                      | < 5 秒(中继推送)/ < 1.5 秒(APNs/FCM 直连) |

### 7.3 已知边界与降级

- **Hook 协议不同**:Claude Code / Codex / Gemini / opencode 的 Hook 协议各异;v1 统一抽象为 `PermissionRequest`,各 agent 提供适配器
- **Always Allow 跨 session 不生效**:v1 故意收紧,避免策略滥用;v2 引入"项目级策略"
- **Controller 模式的远端 CLI 体验**:PWA 不能像终端一样跑 `vim` 等 TUI;v1 在 PWA 提供"必要命令"补全,v2 提供 web terminal
- **Codex 的 always-allow 字段缺失**:继承自 agent-pocket 的 issue #17,daemon 检测不到时降级为单次审批

---

## 8. 验收标准(MVP 验收清单)

### 8.1 功能验收

- [ ] Daemon 在 macOS / Windows / Linux 至少各 1 平台可启动
- [ ] 配对流程跑通,SAS 校验失败时正确断开
- [ ] 至少支持 Claude Code 和 opencode 的 Hook 集成
- [ ] 审批 Allow 后,Coding Agent 收到正确的 approval 回调
- [ ] Always Allow 在同 session 内对同 pattern 第二次自动放行
- [ ] 关闭终端后 PWA 接管,输入不丢
- [ ] Panic 命令在 3 秒内杀掉所有 Claude 进程
- [ ] iOS Companion App 通过 TestFlight 跑通
- [ ] Web PWA 在 iOS Safari / Android Chrome 可安装

### 8.2 质量验收

- [ ] 单元测试覆盖率 ≥ 80%(核心包);Hook 集成与 PTY 注入 ≥ 60%
- [ ] E2E 测试:3 个端到端剧本(配对/审批/Handoff)通过
- [ ] 加密层经第三方安全 review,披露问题 0 高危 / 0 中危
- [ ] 性能预算全部达标
- [ ] 文档站上线,含 Quickstart / 配置 / 故障排查 / 安全模型

### 8.3 运营验收

- [ ] 公开 Relay SLA 99.9%,有 status page
- [ ] GitHub Issue 模板齐全(bug / feature / security)
- [ ] Discord / 飞书 用户群建立
- [ ] 1 篇深度博客(架构)+ 1 个 5 分钟演示视频

---

## 9. 路线图

| 阶段       | 时间     | 目标                                                                       |
| ---------- | -------- | -------------------------------------------------------------------------- |
| **v0.1 α** | M0-M2    | Daemon 核心 + Mac + Claude Code + E2E 中继 + iOS TestFlight               |
| **v0.2 β** | M2-M4    | Windows / Linux Daemon + opencode 适配 + PWA + Android TestFlight         |
| **v1.0**   | M4-M6    | 全平台 + 4 个 agent + 文档站 + 自托管 Relay + 团队 Dashboard               |
| **v1.1**   | M6-M8    | Codex / Gemini 完整支持 + IM 桥接 + 智能风险分级                            |
| **v2.0**   | M8-M12   | IDE 插件 + Marketplace + 录屏回放 + 企业 SSO                                |

---

## 10. 附录

### 10.1 引用项目

| 项目                                                                                | 借鉴点                                                  |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------- |
| [agent-pocket-daemon](https://github.com/928PJY/agent-pocket-daemon)                | E2E 加密中继、Observer/Controller 模式、Hook 集成      |
| [claude-control](https://github.com/Unlucko/claude-control)                          | PWA、真实 PTY、Tiling 视图、Voice input、Cloudflare Tunnel |
| [1Password CLI](https://developer.1password.com/docs/cli/)                            | 设备配对协议、QR + SAS                                  |
| [Tailscale SSH](https://tailscale.com/kb/1193/acl-ssh/)                              | 设备认证、密钥分发                                      |
| [GH CLI Device Flow](https://cli.github.com/manual/gh_auth_login)                    | OAuth Device Authorization Grant 体验参考               |

### 10.2 待 RFC 决议的开放问题

- 1:是否在 v1 引入"项目级策略"(策略文件落在仓库 `.agentwatch/policy.json` 而非用户 home)
- 2:Controller 模式 PWA 端是否提供简易 web terminal,还是仅文本输入
- 3:推送通道的"fallback":APNs/FCM 不可用时的降级方案(自托管 Web Push?)
- 4:企业版定价模型:按 daemon 数 / 按审批量 / 按用户数

---

> 文档结束。任何修改请提交 PR 到 `docs/product/agentwatch-prd.md`,重大变更需在 RFC 中先讨论。
