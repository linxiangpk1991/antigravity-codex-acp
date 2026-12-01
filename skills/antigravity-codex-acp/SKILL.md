---
name: antigravity-codex-acp
description: >-
  Orchestrate OpenAI Codex CLI inside Google Antigravity via the native Agent Client Protocol
  (@agentclientprotocol/codex-acp). Delegate pre-dev plan reviews, backend/fullstack implementation,
  debugging, and independent read-only code reviews to GPT models (such as gpt-6.2-astra and gpt-6.2-sol)
  with live progress inspection, mid-turn steering, interactive permission handling, and session resume.
---

# Antigravity × Codex ACP Skill

Drive OpenAI Codex CLI over the standard Agent Client Protocol (`@agentclientprotocol/codex-acp`) directly from Google Antigravity on Windows, macOS, and Linux.

## Locating Scripts Dynamically

Resolve script paths relative to the directory containing this `SKILL.md` file (`<skill-dir>`):
- **Runner**: `<skill-dir>/scripts/codex-acp-runner.mjs`
- **Live Controller**: `<skill-dir>/scripts/codex-acp-control.mjs`
- **One-Step Setup & Health Check**: `<skill-dir>/scripts/setup.mjs`
- **Protocol Reference**: [protocol-notes.md](./references/protocol-notes.md)

If dependencies are not yet installed in `<skill-dir>/node_modules`, run `node "<skill-dir>/scripts/setup.mjs"` once first.

## Model & Effort Shorthands

When the user names common Codex shorthands, map them directly (or inspect available model IDs via `probe` for Plus, Pro, Team, or API-key accounts):
- `astra 6.2` / `6.2 astra` / `astra` → `--model gpt-6.2-astra`
- `sol 6.2` / `6.2 sol` / `sol` → `--model gpt-6.2-sol`
- `terra 6.1` / `6.1 terra` → `--model gpt-6.1-terra`
- Reasoning effort: `low` | `medium` | `high` | `xhigh` | `max` | `ultra`
- Speed tier (explicit value required when passed): `--fast-mode off` (default, normal quota usage) | `on` | `ultrafast` (only when advertised by the selected model and requested by the user)

## Core Guardrails

1. **Fresh `--run-dir` per call**: Always create or pass a new directory outside the target repository (even when resuming an existing `--session-id`). The runner refuses directories containing prior run artifacts so stale control commands cannot replay.
2. **Read-only by default**: Omitting `--mode` runs in `read-only` + `deny`. Pass `--mode workspace-write` explicitly when delegating code edits.
3. **Plan reviews never auto-edit**: Running with `--collaboration-mode plan` automatically declines `implement_plan` in non-interactive runs so the full plan returns cleanly for review before any file is modified.
4. **Independent verification**: `stopReason === "end_turn"` means the turn finished, not that acceptance criteria passed. Always inspect `result.json` (`ok === true` and `effectiveMode`), run `git status --porcelain=v1 -uall` and `git diff`, and execute affected tests before finalizing delivery.

---

## 1. Zero-Prompt Connection & Model Probe

Verify authentication status (redacted without exposing personal email), adapter version, and supported models/efforts:

```bash
# macOS / Linux (Bash / Zsh)
node "<skill-dir>/scripts/codex-acp-runner.mjs" probe \
  --cwd "/abs/path/to/project" \
  --run-dir "/tmp/acp-probe-$(date +%s)"
```

```powershell
# Windows (PowerShell)
node "<skill-dir>/scripts/codex-acp-runner.mjs" probe `
  --cwd "C:\abs\path\to\project" `
  --run-dir "$env:TEMP\acp-probe-$([DateTimeOffset]::UtcNow.ToUnixTimeSeconds())"
```

## 2. Read-Only Pre-Dev Plan & Architecture Review

Have Codex challenge an initial design or implementation plan against the real codebase without touching files:

```bash
node "<skill-dir>/scripts/codex-acp-runner.mjs" run \
  --cwd "/abs/path/to/project" \
  --mode read-only \
  --permission-policy deny \
  --collaboration-mode plan \
  --model gpt-6.2-astra \
  --effort xhigh \
  --fast-mode off \
  --run-dir "/abs/path/to/fresh-run-dir" \
  --prompt-file "/abs/path/to/review-prompt.md"
```

## 3. Delegate Code Implementation (`workspace-write`)

Write complex multi-paragraph specs to `--prompt-file` (UTF-8) to avoid shell quoting issues. Pass `--permission-policy auto-allow` for unattended workspace edits, or `interactive` to pause on permission prompts:

```bash
node "<skill-dir>/scripts/codex-acp-runner.mjs" run \
  --cwd "/abs/path/to/project" \
  --mode workspace-write \
  --permission-policy auto-allow \
  --collaboration-mode default \
  --model gpt-6.2-sol \
  --effort high \
  --fast-mode off \
  --run-dir "/abs/path/to/fresh-impl-dir" \
  --prompt-file "/abs/path/to/task-spec.md"
```

## 4. Session Resume (Multi-Turn Iteration or Mode Transition)

Resume a materialized `sessionId` (reusing prompt cache) while explicitly specifying the target turn's mode, effort, and a **fresh** `--run-dir`:

```bash
node "<skill-dir>/scripts/codex-acp-runner.mjs" run \
  --cwd "/abs/path/to/project" \
  --session-id "<prior-session-id>" \
  --mode workspace-write \
  --permission-policy auto-allow \
  --collaboration-mode default \
  --model gpt-6.2-astra \
  --effort high \
  --fast-mode off \
  --run-dir "/abs/path/to/fresh-resume-dir" \
  --prompt-file "/abs/path/to/followup.md"
```

## 5. Independent Blind Code Review

Always start a **new** session (omit `--session-id`) in `read-only` mode so the reviewer evaluates the candidate diff without self-justification bias:

```bash
node "<skill-dir>/scripts/codex-acp-runner.mjs" run \
  --cwd "/abs/path/to/project" \
  --mode read-only \
  --permission-policy deny \
  --model gpt-6.2-astra \
  --effort high \
  --fast-mode off \
  --run-dir "/abs/path/to/fresh-audit-dir" \
  --prompt-file "/abs/path/to/audit-checklist.md"
```

## 6. Live Inspection, Mid-Turn Steering, Approval & Cancellation

While a background `run` is active, interact with it using `codex-acp-control.mjs`:

```bash
# Inspect live status, recent tool calls, and pendingInput
node "<skill-dir>/scripts/codex-acp-control.mjs" status --run-dir "/abs/path/to/active-run-dir"

# Steer an active turn without restarting (uses idleBehavior=promptRequired to prevent idle rival turns)
node "<skill-dir>/scripts/codex-acp-control.mjs" steer \
  --run-dir "/abs/path/to/active-run-dir" \
  --text "Keep database migrations untouched; restrict changes to the service layer."

# Approve or reject a pending interactive permission prompt (bound to runId + pendingInput.id)
node "<skill-dir>/scripts/codex-acp-control.mjs" answer \
  --run-dir "/abs/path/to/active-run-dir" \
  --decision allow

# Cancel an active run cleanly
node "<skill-dir>/scripts/codex-acp-control.mjs" cancel --run-dir "/abs/path/to/active-run-dir"
```
