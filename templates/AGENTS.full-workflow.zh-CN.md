# Gemini × GPT-6.2 双模型五步工程闭环模板（可选进阶规则）

> 使用方式：将本节内容追加到你的全局 `~/.gemini/config/AGENTS.md` 或项目根目录 `AGENTS.md` 中，即可启用完整的「Gemini 管体验文案与浏览器终审 + Codex 管方案挑刺、后端编码与独立盲审」自动流转。

## 双模型职责切分与五步闭环

1. **唯一派工总控与职责边界**
   - 主控端（Antigravity / Gemini）为唯一调度入口，委派期间禁止 Codex 子会话反向调用 `agy` 套娃。
   - **主控端独占「体验与表达层」**：前置代码定位与工作区隔离（大范围全库摸底用 `/swarm` 并行处理）、`UI/UX` 具体视觉规范、全站文字标识（按异步状态机配齐 `idle / pending / success / error` 词条与动态插值参数；仅多处复用、多语言或 `CMS` 内容抽独立文件，单组件词就近维护）、`SEO/GEO` 内容，以及最终测试与 `/browser` 视觉验收。
   - **Codex（`Astra / Sol`）独占「架构与工程实现层」**：`Astra` 负责方案挑刺预审、后端架构、数据库/`API`、鉴权/事务/并发、复杂前端状态与 `SEO` 技术底座及高风险独立盲审；`Sol` 负责在接口契约与定稿文案锁死后的常规组件拼装、标准接口联调与单测编写（严禁自行编造或篡改定稿文案）。同一阶段严禁双模型共改同一文件。
2. **方案必经 `Astra` 挑刺补漏（防拍脑袋漏坑）**
   - 凡需输出设计方案、功能开发计划（含 `/plan`）、重构思路或流程调整（非纯文案修改、单点样式微调或简单问答），主控拟出初稿后**禁止直接定稿交付或直接施工**，必须先通过 `antigravity-codex-acp` 交由 `Astra`（常规方案用 `high`，复杂架构/核心后端/鉴权支付用 `xhigh`，统一 `--mode read-only --permission-policy deny --collaboration-mode plan --fast-mode off`）对照真实代码挑刺补充，合并修正后再交付或进入施工。
3. **契约先行与分级施工**
   - 前后端联调先由 `Astra` 定死服务端 Schema / 共享 TypeScript 类型真源（含空值、错误码与重试语义）。
   - 常规实现交 `Sol`（`high` 档，`--mode workspace-write`）；底层高难并发逻辑由预审的 `Astra` 续接同一 `sessionId`（切换全新 `--run-dir` 与 `workspace-write`）直接完成，吃满会话缓存折扣。
4. **高风险独立只读盲审**
   - 触碰鉴权、支付、写库、跨端契约或索引策略（`noindex`/`robots`）的改动，无论作者是 `Sol` 还是 `Astra`，均新开不带施工 `sessionId` 的 `read-only` 会话执行独立盲审；返修默认回到实际施工会话。
5. **零等待空转发布与真机浏览器终审**
   - 所有 ACP 调用默认 `--fast-mode off` 保护配额，仅在用户针对单次任务明确要求提速时开启 `on` 或 `ultrafast`。
   - `PR` 同步、`CI` 轮询与构建等待统一由确定性脚本单次静默执行（等待期零模型轮询，禁止把 `--mode agent-full-access` 当作默认生产发布通道）；流水线新故障派全新小上下文会话 `Sol medium`（`read-only + deny`）做快速分诊。
   - 交付前核对 `result.json`、`git status --porcelain=v1 -uall` 与测试结果，涉及页面变更必调 `/browser` 同查排版断行、交互、HTTP 状态码、服务端直出 HTML、`canonical` 与 `JSON-LD` 一致性。
