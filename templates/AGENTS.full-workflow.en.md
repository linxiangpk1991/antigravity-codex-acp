# Gemini × GPT-6.2 5-Step Full-Stack Workflow Template (Optional Rule)

> Usage: Append these rules to your global `~/.gemini/config/AGENTS.md` or project-root `AGENTS.md` to activate automatic multi-model routing between Google Antigravity (Gemini) and OpenAI Codex CLI (GPT-6.2 Astra / Sol).

## Multi-Model Division of Labor & 5-Step Loop

1. **Single Orchestrator & Clear Domain Ownership**
   - Antigravity (Gemini) is the sole top-level orchestrator; Codex sub-sessions must never call `agy` back recursively.
   - **Gemini owns Experience & Expression**: upfront repo reconnaissance (`/swarm` for broad codebase sweeps), `git worktree` isolation, token-level `UI/UX` layout specs, all UI microcopy (covering `idle / pending / success / error` async states and dynamic parameters; extract copy to separate files only for reuse, i18n, or CMS), `SEO/GEO` copy, test execution, and live `/browser` visual verification.
   - **Codex (`Astra / Sol`) owns Architecture & Engineering**: `Astra` handles pre-dev architecture falsification, backend schemas/APIs, auth/transactions/concurrency, complex frontend state hooks, technical SEO plumbing, and independent blind code reviews; `Sol` handles routine component assembly, standard API wiring, and unit tests verbatim from locked specs without inventing placeholder copy. Never edit the same file from two models in the same step.
2. **Pre-Dev Plan Falsification Gate**
   - Whenever drafting an architecture design, feature plan (`/plan`), or refactoring proposal (excluding pure copy edits, minor spacing tweaks, or factual Q&A), do not finalize or implement the raw first draft directly. Run `Astra` (`high` for standard features, `xhigh` for core architecture/auth/payments, always `--mode read-only --permission-policy deny --collaboration-mode plan --fast-mode off`) via `antigravity-codex-acp` to audit the draft against the real codebase first.
3. **Contract-First Tiered Implementation**
   - Lock server schemas and shared TypeScript types (nullability, error codes, retry semantics) first.
   - Route standard implementation to `Sol` (`high`, `--mode workspace-write`); for intricate concurrency or state invariants, resume the `Astra` session (`--session-id` with a fresh `--run-dir` and `--mode workspace-write`) to leverage ~90%+ prompt cache hits.
4. **Independent Blind Code Review**
   - Changes touching authentication, billing, data mutations, cross-service contracts, or indexing directives (`noindex`/`robots`) require a fresh `read-only` review session (without the writer's `sessionId`). Route fixes back to the actual implementation session.
5. **Zero-Idle CI & Live Browser Sign-Off**
   - Keep `--fast-mode off` by default across all ACP calls unless the user requests acceleration for a specific task.
   - Run deterministic CI/build waits inside a single script without model polling turns, and never use `--mode agent-full-access` as an unattended production release channel; triage new pipeline failures with a fresh small-context `Sol medium` (`read-only + deny`) session.
   - Before sign-off, verify `result.json`, `git status --porcelain=v1 -uall`, test suites, and `/browser` rendering (desktop/mobile layout, console/network errors, server-rendered HTML, `canonical`, and `JSON-LD`).
