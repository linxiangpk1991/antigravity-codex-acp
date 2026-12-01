# Protocol & Runtime Reference

## Runtime Artifacts (Inside Each Fresh `--run-dir`)

> Every `probe` or `run` invocation requires a clean directory (or omits `--run-dir` so the runner creates an exclusive private temp directory). Reusing a directory with existing artifacts fails fast with exit code `2` to prevent stale command replay.

- `progress.json`: Atomically written live snapshot (`runId`, `status`, `sessionId`, `requestedMode`, `currentMode`, `lastEventType`, `toolCalls`, `filesTouched`, `pendingInput`, `steeringHistory`, `outputPreview`).
- `events.jsonl`: Append-only ACP lifecycle log (initialization, replay filtering, tool calls, permission decisions, control command validation, and steering outcomes).
- `commands.jsonl`: Newline-framed control queue written by `codex-acp-control.mjs` and consumed sequentially by the runner after verifying `runId` and `inputId`.
- `result.json`: Final receipt (`run` requires `stopReason === "end_turn"` without timeout or cancellation for `ok: true`; `probe` returns `ok: true` with `stopReason: null`—check `authStatus.authenticated` to verify sign-in). Records both `requestedMode` and `effectiveMode`, `effectiveModel`, `effectiveEffort`, `effectiveFastMode`, `effectiveCollaborationMode`, `usage`, `filesTouched`, and `finalText`.
- `stderr.log`: Raw diagnostic stderr output from the adapter and underlying `codex app-server`.

> **Privacy Note**: Structured `authStatus` fields in `progress.json` and `result.json` are sanitized to `{ authenticated, type, error? }` without exposing account email addresses. Note that `result.json`, `events.jsonl`, and raw `stderr.log` diagnostics may still contain prompt responses, paths, or CLI diagnostic text—always keep `--run-dir` outside Git repositories.

## CLI Options (`codex-acp-runner.mjs`)

| Flag / `request.json` Key | Description | Default |
| :--- | :--- | :--- |
| `--cwd` / `cwd` | Target workspace directory (keep identical when resuming a `sessionId`) | `process.cwd()` |
| `--mode` / `mode` | `read-only` \| `workspace-write` \| `agent` \| `agent-full-access` (verified before prompt dispatch) | `read-only` |
| `--permission-policy` / `permissionPolicy` | `deny` \| `deny-write` \| `interactive` \| `auto-allow` | `deny` in `read-only`, `interactive` otherwise |
| `--model` / `model` | Model ID advertised by Codex (`probe` lists exact IDs available to your account) | Session default |
| `--effort` / `effort` | `low` \| `medium` \| `high` \| `xhigh` \| `max` \| `ultra` | Session default |
| `--fast-mode` / `fastMode` | `off` \| `on` \| `ultrafast` (bare boolean flag rejected; negotiated against model capabilities) | `off` (or `unadvertised` if model has no speed option) |
| `--collaboration-mode` / `collaborationMode` | `default` \| `plan` (`plan` auto-declines `implement_plan` in non-interactive runs; pass `default` explicitly when transitioning out of `plan`) | Session current value |
| `--session-id` / `sessionId` | Resume an existing materialized Codex session while isolating replayed history | None (new session) |
| `--codex-path` / `codexPath` | Explicit path to `codex` binary (also configurable via `CODEX_PATH`; invalid explicit path fails fast) | Bundled `@openai/codex` in `@agentclientprotocol/codex-acp` |
| `--timeout` / `timeoutSeconds` | Wall-clock timeout in seconds; cleans up the task-owned process tree on expiry | `1800` |
| `--run-dir` / `runDir` | Exclusive directory outside the repo for runtime artifacts | Auto-created private temp dir |
