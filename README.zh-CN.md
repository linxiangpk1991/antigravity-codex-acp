<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="Antigravity Codex ACP Bridge Logo" />

# Antigravity × Codex ACP Bridge

**在 Google Antigravity（反重力）内通过原生 ACP 协议直接调度 OpenAI Codex CLI（`GPT-6.2 Astra / Sol`），打造「Gemini + GPT」黄金双模开发流。**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0F172A)](#30-秒快速安装)
[![CI](https://github.com/linxiangpk1991/antigravity-codex-acp/actions/workflows/ci.yml/badge.svg)](https://github.com/linxiangpk1991/antigravity-codex-acp/actions/workflows/ci.yml)

**[English](./README.md)** | **简体中文** | **[AI 检索索引 (`llms.txt`)](./llms.txt)**

</div>

---

**`antigravity-codex-acp`** 是专为 **Google Antigravity**（桌面端 IDE 与 `agy` CLI）打造的开源跨平台插件与技能组件。它基于官方标准 `@agentclientprotocol/codex-acp` 协议直连本机 **OpenAI Codex CLI**，支持动工前只读方案挑刺、前后端主力代码委派、运行中实时纠偏（`steer`）、高缓存命中会话续接（`resume`）以及无历史偏见的独立盲审，原生支持 **Windows、macOS 与 Linux**。

## 为什么要把 Gemini 与 GPT-6.2 组合使用？

单靠一个模型打天下，往往会在“体验审美”与“底层代码严谨度”之间顾此失彼：

| 维度 | Google Antigravity（Gemini 4 Carbon / Hydrogen） | OpenAI Codex CLI（GPT-6.2 Astra / Sol） | 通过 `antigravity-codex-acp` 组合后的效果 |
| :--- | :--- | :--- | :--- |
| **方案设计与排雷** | 擅长百万上下文全局拆解、`/swarm` 并行全库摸底，自上而下出方案快 | 擅长自下而上抠源码行号、跑最小反例证伪、抓并发竞态与契约冲突 | Gemini 先出初稿，**`Astra` 在 `read-only + plan` 下挑刺补漏**，把大坑堵在写代码之前 |
| **`UI/UX`、文案与 `SEO`** | 留白审美克制、中文微文案自然无翻译腔、自带 `/browser` 真机双视口巡检 | 代码扎实但自发审美容易做成平庸后台模板，中文提示词易带生硬技术腔 | Gemini 锁死布局规范与状态文案字典，**`Sol / Astra` 原样照填落盘**，最后由 `/browser` 实测断行与渲染 |
| **后端与局部重构** | 高思考档修局部小问题容易过度设计或大段重写无关代码 | `git diff` 极度干净克制，复杂类型体操、数据库事务与底层排障稳准狠 | **80% 日常编码交 `Sol` 快写省额度**；**20% 硬骨头与独立盲审交 `Astra`** |
| **Token 与配额效率** | 主对话超过几千步后每轮背负几十万历史上下文，逐步轮询极费 Token | 独立子会话配合 `session/resume` 实测**缓存命中率达 88%～98%** | 主对话“一次派单、一次签收”，且脚本默认强制 `--fast-mode off` 防止误开倍速烧穿订阅配额 |

---

## 30 秒快速安装

### 前置条件
- 已安装 **Google Antigravity**
- 已安装 **Node.js 22+**（`node --version`）
- 已完成 **OpenAI Codex 登录**（打开桌面版 Codex 或运行 `codex login`，支持 ChatGPT Plus / Pro / Team / Enterprise 或 API Key）

### 方式一：作为 Antigravity 插件一键安装（推荐）

直接克隆到 Antigravity 全局插件目录并运行一次自检脚本，重启都不用，下一轮对话自动识别技能与安全委派边界：

**Windows (PowerShell)：**
```powershell
git clone https://github.com/linxiangpk1991/antigravity-codex-acp.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-codex-acp"
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-codex-acp\skills\antigravity-codex-acp\scripts\setup.mjs"
```

**macOS / Linux：**
```bash
git clone https://github.com/linxiangpk1991/antigravity-codex-acp.git ~/.gemini/config/plugins/antigravity-codex-acp
node ~/.gemini/config/plugins/antigravity-codex-acp/skills/antigravity-codex-acp/scripts/setup.mjs
```

### 方式二：仅单独安装 Skill（不挂载插件级规则）

如果你只想按需调用技能，将仓库内的 `skills/antigravity-codex-acp` 复制到 `~/.gemini/config/skills/antigravity-codex-acp`（全局）或项目根目录 `.agents/skills/antigravity-codex-acp`，进入该目录执行 `node ./scripts/setup.mjs` 即可。

---

## 日常怎么直接口语调用？

装好后不用记任何命令行参数，直接在 Antigravity 对话框里用大白话吩咐：

- **方案挑刺补漏**：*「你先出一版订单幂等改造方案，先别改代码，发给 `astra 6.2 xhigh` 只读挑刺复核一下。」*
- **日常开发落地**：*「你定一下这个弹窗的 `UI/UX` 规范、按钮状态文案和 `SEO` 字段，代码和单测派给 `sol 6.2` 写，写完你开 `/browser` 验收。」*
- **异构独立盲审**：*「新开一个只读会话让 `astra 6.2` 盲审一遍当前的 `git diff`，重点查权限和边界漏洞。」*
- **单任务临时提速**：*「这单紧急，这次给 `sol 6.2` 开 `fast` 加速。」*（平时不提时，底层脚本一律自动锁死 `--fast-mode off` 帮你省配额。）

```mermaid
flowchart LR
    U["用户提需求"] --> G1["Antigravity (Gemini)<br/>UI/UX 规格 + 状态文案 + 划定范围"]
    G1 --> A1["Codex ACP: Astra (read-only + plan)<br/>动工前源码级挑刺补漏"]
    A1 --> S1["Codex ACP: Sol / Astra (workspace-write)<br/>干净 Diff 施工与单测"]
    S1 --> A2["Codex ACP: 全新 Astra (read-only)<br/>无历史偏见独立盲审"]
    A2 --> G2["Antigravity (Gemini + /browser)<br/>跑测试 + 双视口真机验收"]
```

如果你想让 Antigravity 对所有新功能**默认自动执行这套完整五步流水线**，直接将仓库内附赠的 [`templates/AGENTS.full-workflow.zh-CN.md`](./templates/AGENTS.full-workflow.zh-CN.md) 复制追加到你的全局 `~/.gemini/config/AGENTS.md` 或项目 `AGENTS.md` 即可。

---

## 相比简单命令行封装，多做了哪 6 道工程护栏？

直接用脚本裸调 CLI 很容易踩到静默改文件、配额暗烧、并发丢指令或僵尸进程坑。本项目基于原生双向 JSON-RPC `ACP` 协议内置了 6 层保护：

1. **拦截 `plan` 模式“未审先写”漏洞**：官方适配器在生成完计划后会发出 `Implement this plan?` 权限询问，普通自动放行脚本会直接点同意并当场改文件；本运行器在非交互预审下精准拦截并选择 `revise_plan`，确保只交回完整计划、绝不提前动代码。
2. **默认安全只读 + 强校验真实生效模式**：省略 `--mode` 默认运行在 `read-only + deny`；发送提示词前强制核对适配器回读的 `effectiveMode === requestedMode`，杜绝“假只读”审查。
3. **代码级默认锁死 `--fast-mode off`**：哪怕你的桌面端 Codex 默认开着 `Fast mode`（1.5 倍速高消耗），运行器在新建或续接会话时也会自动重置为 `off`，仅在你显式传 `--fast-mode on`（或模型支持且公布 `ultrafast` 时的 `ultrafast`）才单次开启。
4. **运行中实时 `steer` 纠偏与防串号审批**：支持随时读取 `progress.json` 查看进度，通过 `_session/steering`（携带 `idleBehavior: "promptRequired"` 防空闲误开新回合）中途纠偏，审批指令严格绑定 `runId + pendingInput.id`。
5. **防历史混入的 `session/resume` 续接**：同链路多轮修复支持续接 `sessionId` 吃满缓存折扣，同时自动隔离重放历史、强制每次使用全新 `--run-dir` 防止重放旧控制队列。
6. **隐私自动脱敏与跨平台局部进程树回收**：结构化认证回执自动剥离个人邮箱字段（仅保留 `{ authenticated, type, error? }`，原始诊断 `stderr.log` 隔离在仓库外运行目录）；超时或取消时在 POSIX 与 Windows 下仅精准回收本次创建的子进程树，绝不误杀你正在使用的其他 Codex 窗口。

---

## 常见问题（FAQ）

### 支持哪些账号类型？没有 `Astra 6.2` 能用吗？
支持所有能登录 OpenAI Codex 的账号（ChatGPT Plus、Pro、Team、Enterprise 及 OpenAI API Key）。运行 `setup.mjs` 会实时列出当前账号可用的全部模型及默认模型的速度档（运行 `probe` 可查看完整推理强度与配置项），运行器会按你账号实际提供的选项动态协商，不绑死特定模型名。

### 需要自己额外全局安装 `codex` 命令行吗？
不需要。`@agentclientprotocol/codex-acp@2.12.1` 已内置官方 `@openai/codex` 依赖，装完 Node 依赖即可跨平台直接运行；如果你希望指定本机特定版本的二进制，传 `--codex-path` 或设置环境变量 `CODEX_PATH` 即可。

### 如何校验插件格式是否符合 Antigravity 官方标准？
克隆安装后可运行 `agy plugin validate ~/.gemini/config/plugins/antigravity-codex-acp --strict --json` 进行严格校验，也可以直接在 Antigravity 的 **Customizations -> Plugins** 面板中随时开关。

---

## 开源协议

本项目基于 [Apache License 2.0](./LICENSE) 协议开源。
