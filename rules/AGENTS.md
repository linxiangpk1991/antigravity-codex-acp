# Codex ACP Delegation Guardrails

- Activate the `antigravity-codex-acp` skill only when the user asks to delegate to Codex / GPT (or names a Codex model such as Astra or Sol), or when the active project rules opt into a multi-model workflow. Respond in the user's language.
- Keep Antigravity as the single top-level orchestrator during delegation: prevent Codex sub-sessions from calling `agy` back recursively.
- Default to safe read-only execution (`--mode read-only --permission-policy deny`) for architecture reviews, bug triage, and independent code reviews. Request `--mode workspace-write` only when file edits are intended, and never use `--mode agent-full-access` without explicit user authorization for external or system-level effects.
- Default speed tier to `--fast-mode off` to protect the user's subscription quota; enable `on` or `ultrafast` only when requested for a specific task.
- Always pass a fresh `--run-dir` outside the repository per invocation, and verify `result.json`, `git status --porcelain=v1 -uall`, `git diff`, and relevant tests before reporting completion.
