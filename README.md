<div align="center">

<img src="./assets/logo.svg" width="96" height="96" alt="Antigravity Codex ACP Bridge Logo" />

# Antigravity × Codex ACP Bridge

**Orchestrate OpenAI Codex CLI (`GPT-6.2 Astra / Sol`) natively inside Google Antigravity over the Agent Client Protocol (ACP).**

[![License: Apache-2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](./LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-0F172A)](#quick-start-30-seconds)
[![CI](https://github.com/linxiangpk1991/antigravity-codex-acp/actions/workflows/ci.yml/badge.svg)](https://github.com/linxiangpk1991/antigravity-codex-acp/actions/workflows/ci.yml)

**English** | **[简体中文](./README.zh-CN.md)** | **[AI Index (`llms.txt`)](./llms.txt)**

</div>

---

**`antigravity-codex-acp`** is an open-source plugin and skill for **Google Antigravity** (`agy`) that drives **OpenAI Codex CLI** via the official `@agentclientprotocol/codex-acp` protocol—enabling read-only pre-dev plan reviews, surgical backend/frontend coding delegation, mid-turn steering, session resume, and blind code reviews without leaving Antigravity.

## Why Pair Gemini + OpenAI Codex Instead of Picking One?

Every frontier model has sharp strengths and predictable blind spots when building real production software:

| Dimension | Google Antigravity (Gemini 4 Carbon / Hydrogen) | OpenAI Codex CLI (GPT-6.2 Astra / Sol) | Combined Payoff with `antigravity-codex-acp` |
| :--- | :--- | :--- | :--- |
| **Architecture & Planning** | Fast top-down synthesis across 1M+ context, `/swarm` parallel repo sweeps | Bottom-up codebase falsification, catching hidden edge cases & race conditions | Gemini drafts the spec; **Astra audits it in `read-only + plan` mode** before a single line of wrong code is written |
| **UI/UX, Copy & SEO** | Strong layout rhythm, natural human microcopy, SEO/GEO semantics, live `/browser` WebView checks | Tends toward generic admin templates and stiff developer placeholder text | Gemini locks UI tokens & verbatim copy; **Sol/Astra wire components cleanly** without inventing filler text |
| **Backend & Refactoring** | High-thinking turns can over-engineer small fixes or rewrite untouched lines | Tight, minimal `git diff` output; strong on concurrency, DB transactions, and strict TypeScript types | **Sol** handles 80% daily coding fast at ~1/4 cost; **Astra** tackles hard backend logic & independent `read-only` diffs |
| **Context & Quota Efficiency** | Long main threads accumulate 300k–500k+ tokens per turn if polling CLI steps | Isolated task sessions achieve **88%–98% prompt cache hit rates** on `session/resume` | Main chat dispatches once and verifies once; `--fast-mode off` is enforced by default to protect your quota |

---

## Quick Start (30 Seconds)

### Prerequisites
- **Google Antigravity** (Desktop IDE or `agy` CLI)
- **Node.js 22+** (`node --version`)
- **OpenAI Codex authentication**: Sign in once via OpenAI Codex Desktop / CLI (`codex login` with ChatGPT Plus, Pro, Team, Enterprise, or API key)

### Option A: Install as an Antigravity Plugin (Recommended)

Cloning directly into Antigravity's global `plugins/` directory registers both the `antigravity-codex-acp` skill and safe delegation guardrails automatically—no manual `config.json` edits required.

**macOS / Linux:**
```bash
git clone https://github.com/linxiangpk1991/antigravity-codex-acp.git ~/.gemini/config/plugins/antigravity-codex-acp
node ~/.gemini/config/plugins/antigravity-codex-acp/skills/antigravity-codex-acp/scripts/setup.mjs
```

**Windows (PowerShell):**
```powershell
git clone https://github.com/linxiangpk1991/antigravity-codex-acp.git "$env:USERPROFILE\.gemini\config\plugins\antigravity-codex-acp"
node "$env:USERPROFILE\.gemini\config\plugins\antigravity-codex-acp\skills\antigravity-codex-acp\scripts\setup.mjs"
```

### Option B: Install as a Standalone Skill Only

If you only want the on-demand skill without plugin-level rules, copy `skills/antigravity-codex-acp` into `~/.gemini/config/skills/antigravity-codex-acp` (global) or `.agents/skills/antigravity-codex-acp` (workspace) and run `node ./scripts/setup.mjs` inside it.

---

## How It Works in Daily Use

Once installed, talk to Antigravity naturally—no CLI flags to memorize:

- **Pre-Dev Plan Falsification**: *"Draft an implementation plan for webhook retries, then have `astra 6.2 xhigh` review it in read-only mode before we write code."*
- **Daily Feature Delivery**: *"Design the UI spec and microcopy for the export modal, delegate the TypeScript implementation and tests to `sol 6.2`, and verify it in `/browser`."*
- **Independent Blind Code Review**: *"Run a fresh read-only `astra 6.2` review on my current `git diff` and check for concurrency or auth regressions."*
- **On-Demand Speed Boost**: *"This hotfix is urgent—run `sol 6.2` with `fast` mode on."* *(Otherwise `--fast-mode off` is enforced automatically.)*

```mermaid
flowchart LR
    U["Developer Request"] --> G1["Antigravity (Gemini)<br/>UI/UX Spec + Copy + Repo Scope"]
    G1 --> A1["Codex ACP: Astra (read-only + plan)<br/>Pre-Dev Edge-Case Audit"]
    A1 --> S1["Codex ACP: Sol / Astra (workspace-write)<br/>Surgical Implementation & Unit Tests"]
    S1 --> A2["Codex ACP: Fresh Astra (read-only)<br/>Independent Blind Diff Review"]
    A2 --> G2["Antigravity (Gemini + /browser)<br/>Test Runner + Live Visual Sign-Off"]
```

Want Antigravity to run this entire 5-step pipeline automatically on every feature? Copy the battle-tested workflow template from [`templates/AGENTS.full-workflow.en.md`](./templates/AGENTS.full-workflow.en.md) (or [`templates/AGENTS.full-workflow.zh-CN.md`](./templates/AGENTS.full-workflow.zh-CN.md)) into your `AGENTS.md`.

---

## Production-Grade Engineering Guardrails

Unlike brittle one-liner shell wrappers around `codex exec`, `antigravity-codex-acp` speaks the native bidirectional JSON-RPC **Agent Client Protocol (`@agentclientprotocol/codex-acp@2.12.1`)** with six built-in protections:

1. **Zero Premature Writes in `plan` Mode**: Upstream ACP adapters ask `"Implement this plan?"` as soon as a plan finishes; naive auto-allow runners accidentally approve it and overwrite files immediately. Our runner intercepts `switch_mode` prompts in non-interactive runs and selects `revise_plan` so plans always return read-only first.
2. **Read-Only Default & Verified Mode Readback**: Omitting `--mode` defaults to `read-only` + `deny`. Before sending any prompt, the runner verifies `effectiveMode === requestedMode` against the adapter's live session state to eliminate false-positive read-only audits.
3. **Automatic Quota Protection (`--fast-mode off`)**: Even if your desktop Codex client left `Fast mode` (`1.5x` burn) enabled, the runner resets sessions to `off` by default unless you explicitly pass `--fast-mode on` or `ultrafast` for a task.
4. **Live Mid-Turn Steering & ID-Bound Approvals**: Inspect live progress (`progress.json`), steer an active Codex turn on the fly via `_session/steering` (`idleBehavior: "promptRequired"` prevents accidental rival turns), or answer interactive permission prompts bound strictly to `runId + pendingInput.id`.
5. **Replay-Isolated `session/resume`**: Multi-turn fixes resume the materialized `sessionId` (reusing ~90%+ cached tokens) while filtering historical replay chunks out of the current turn's `result.json` and rejecting reused `--run-dir` paths.
6. **Privacy Redaction & Clean Process-Tree Teardown**: Account email addresses are stripped from structured `authStatus` fields in `probe` and `result.json` receipts (`{ authenticated, type, error? }`, while keeping raw `stderr.log` isolated in `--run-dir`). Timeouts and cancellations clean up only the task-owned process group/tree on POSIX and Windows without touching other running Codex windows.

---

## Repository Layout

```text
antigravity-codex-acp/
├── plugin.json                                     # Antigravity plugin manifest
├── rules/AGENTS.md                                 # Lightweight safe delegation guardrails
├── skills/antigravity-codex-acp/
│   ├── SKILL.md                                    # Dynamic cross-platform skill instructions
│   ├── package.json                                # Pinned official @agentclientprotocol packages
│   ├── references/protocol-notes.md                # Receipt schema & CLI flags reference
│   └── scripts/
│       ├── setup.mjs                               # One-command dependency install + live probe
│       ├── codex-acp-runner.mjs                    # Cross-platform ACP session runner
│       └── codex-acp-control.mjs                   # Live status, steer, answer & cancel CLI
├── templates/
│   ├── AGENTS.full-workflow.en.md                  # Optional 5-step Gemini × GPT workflow rules
│   └── AGENTS.full-workflow.zh-CN.md               # 可选五步全栈双模协作常驻规则模板
├── tests/runner.test.mjs                           # Offline cross-platform protocol & edge-case suite
└── llms.txt                                        # Machine-readable summary for AI search / agents
```

---

## Frequently Asked Questions (FAQ)

### Does this work with ChatGPT Plus, Pro, Team, or an OpenAI API key?
Yes. `antigravity-codex-acp` delegates authentication to OpenAI Codex itself. Run `setup.mjs` (or `probe`) to inspect the exact models and speed tiers advertised for your signed-in ChatGPT plan or API key. Not every plan exposes `gpt-6.2-astra`—the runner dynamically negotiates options against whatever models your account provides.

### Do I need to install a separate global `codex` binary first?
No. `@agentclientprotocol/codex-acp@2.12.1` bundles the official `@openai/codex` CLI automatically. If you prefer pointing to a specific local binary, pass `--codex-path /abs/path/to/codex` or set `CODEX_PATH`.

### Can I check whether the plugin passed Antigravity's strict validator?
Yes. Run `agy plugin validate ~/.gemini/config/plugins/antigravity-codex-acp --strict --json` after cloning, or manage its live toggle from Antigravity's **Customizations -> Plugins** panel.

---

## License

Licensed under the [Apache License 2.0](./LICENSE).
