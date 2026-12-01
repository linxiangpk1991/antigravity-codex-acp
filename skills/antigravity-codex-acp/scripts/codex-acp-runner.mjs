#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { client, methods, ndJsonStream, PROTOCOL_VERSION } from "@agentclientprotocol/sdk/unstable";

const require = createRequire(import.meta.url);
const modes = ["read-only", "workspace-write", "agent", "agent-full-access"];
const policies = ["deny", "deny-write", "interactive", "auto-allow"];
const collaborationModes = ["default", "plan"];
const speeds = ["off", "on", "ultrafast"];
const artifacts = ["progress.json", "result.json", "events.jsonl", "commands.jsonl", "stderr.log"];
const windows = process.platform === "win32";
const cleanupGraceMs = 250;
const method = methods.agent.session;
const cancelledPermission = { outcome: { outcome: "cancelled" } };
const sleepBuffer = new Int32Array(new SharedArrayBuffer(4));

function choice(value, flag, allowed) {
  if (!allowed.includes(value)) {
    throw new Error(`Invalid ${flag} '${value}'; expected ${allowed.join(", ")}`);
  }
  return value;
}

function resolveCodexBinary(cliPath, reqPath) {
  const source = cliPath !== undefined ? "--codex-path" : reqPath !== undefined ? "request.codexPath" : "CODEX_PATH";
  const supplied = cliPath ?? reqPath ?? process.env.CODEX_PATH;
  if (cliPath === undefined && reqPath === undefined && !supplied) return null;
  try {
    if (!supplied) throw new Error("empty path");
    const binary = path.resolve(supplied);
    if (!fs.statSync(binary).isFile()) throw new Error("expected a file");
    if (!windows) fs.accessSync(binary, fs.constants.X_OK);
    fs.closeSync(fs.openSync(binary, "r"));
    return binary;
  } catch (error) {
    throw new Error(`${source} '${supplied}' is invalid or inaccessible: ${error.message}`);
  }
}

function modelAlias(model) {
  const aliases = new Map([
    ["astra-6.2", "gpt-6.2-astra"], ["6.2-astra", "gpt-6.2-astra"],
    ["astra6.2", "gpt-6.2-astra"], ["astra", "gpt-6.2-astra"],
    ["sol-6.2", "gpt-6.2-sol"], ["6.2-sol", "gpt-6.2-sol"],
    ["sol6.2", "gpt-6.2-sol"], ["sol", "gpt-6.2-sol"],
    ["terra-6.1", "gpt-6.1-terra"], ["6.1-terra", "gpt-6.1-terra"],
  ]);
  return model == null ? null : aliases.get(model.trim().toLowerCase().replace(/[\s_]+/g, "-")) ?? model;
}

function readConfig(argv) {
  const stringFlags = [
    "request", "cwd", "run-dir", "run-id", "prompt", "prompt-file", "codex-path",
    "mode", "model", "effort", "collaboration-mode", "fast-mode", "session-id",
    "permission-policy", "timeout",
  ];
  const { positionals, values } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      ...Object.fromEntries(stringFlags.map((flag) => [flag, { type: "string" }])),
      "inspect-only": { type: "boolean" },
    },
  });
  if (positionals.length > 1) throw new Error("Expected one subcommand: probe or run");
  if (positionals.length) choice(positionals[0], "subcommand", ["probe", "run"]);
  const req = values.request ? JSON.parse(fs.readFileSync(values.request, "utf8")) : {};
  const command = choice(positionals[0] ?? req.action, "subcommand", ["probe", "run"]);
  const mode = choice(values.mode ?? req.mode ?? "read-only", "--mode", modes);
  const permissionPolicy = choice(
    values["permission-policy"] ?? req.permissionPolicy ?? (mode === "read-only" ? "deny" : "interactive"),
    "--permission-policy", policies,
  );
  const desiredCollaboration = values["collaboration-mode"] ?? req.collaborationMode;
  const collaborationMode = desiredCollaboration == null
    ? null : choice(desiredCollaboration, "--collaboration-mode", collaborationModes);
  const desiredSpeed = values["fast-mode"] ?? req.fastMode;
  const fastMode = choice(desiredSpeed ?? "off", "--fast-mode", speeds);
  const timeoutSeconds = Number(values.timeout ?? req.timeoutSeconds ?? 1800);
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0 || timeoutSeconds * 1000 > 2 ** 31 - 1) {
    throw new Error("--timeout requires a positive number of seconds within Node's timer limit");
  }
  const codexPath = resolveCodexBinary(values["codex-path"], req.codexPath);
  const promptFile = values["prompt-file"] ?? req.promptFile;
  const prompt = command === "run"
    ? values.prompt ?? req.prompt ?? (promptFile ? fs.readFileSync(promptFile, "utf8") : "")
    : null;
  if (command === "run" && (typeof prompt !== "string" || !prompt.trim())) {
    throw new Error("run requires --prompt <text> or --prompt-file <path>");
  }
  const runId = values["run-id"] ?? req.runId ?? randomUUID();
  if (typeof runId !== "string" || !runId.trim()) throw new Error("--run-id must be a nonempty string");
  const sessionId = values["session-id"] ?? req.sessionId ?? null;
  const model = modelAlias(values.model ?? req.model);
  const effort = values.effort ?? req.effort ?? null;
  const inspectOnly = values["inspect-only"] ?? false;
  if (inspectOnly && (command !== "probe" || mode !== "read-only" || sessionId || model != null ||
    effort != null || collaborationMode != null || desiredSpeed != null)) {
    throw new Error("--inspect-only requires a read-only probe without session or config overrides");
  }
  return {
    command, prompt, mode, permissionPolicy, model, effort, collaborationMode, fastMode,
    fastModeExplicit: desiredSpeed != null, timeoutSeconds, runId, sessionId, codexPath, inspectOnly,
    cwd: path.resolve(values.cwd ?? req.cwd ?? process.cwd()),
    requestedRunDir: values["run-dir"] ?? req.runDir,
    additionalDirectories: (req.additionalDirectories ?? []).map((dir) => path.resolve(dir)),
    codexConfig: req.codexConfig,
  };
}

function assertSafePosixDir(dir, label) {
  if (windows) return;
  const info = fs.lstatSync(dir);
  if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o022) !== 0) {
    throw new Error(`${label} must be a non-symlink directory owned by the current user and not writable by group/others`);
  }
}

function claimRunDirectory(requested) {
  if (requested === undefined) {
    let username;
    try {
      username = os.userInfo().username;
    } catch {
      // Some containers have a UID without a corresponding user record.
    }
    const uidFallback = String(process.getuid?.() ?? "user");
    const root = path.join(os.tmpdir(), `antigravity-codex-acp-${username || uidFallback}`);
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    if (!windows) {
      const info = fs.lstatSync(root);
      if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o077) !== 0) {
        throw new Error("The temporary run directory parent must be a private directory owned by the current user");
      }
    }
    return { runDir: fs.mkdtempSync(path.join(root, "run-")) };
  }

  if (!requested) throw new Error("--run-dir requires a nonempty directory path");
  const runDir = path.resolve(requested);
  fs.mkdirSync(runDir, { recursive: true, mode: 0o700 });
  assertSafePosixDir(runDir, "--run-dir");
  const lock = path.join(runDir, ".run.lock");
  try {
    fs.closeSync(fs.openSync(lock, "wx", 0o600));
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error(`--run-dir '${runDir}' is already locked; use a fresh directory`);
  }
  try {
    const prior = artifacts.find((name) => fs.existsSync(path.join(runDir, name)));
    if (prior) {
      throw new Error(`--run-dir '${runDir}' already contains prior run artifacts (${prior}); use a fresh directory`);
    }
  } catch (error) {
    fs.unlinkSync(lock);
    throw error;
  }
  return { runDir, lock };
}

function writeJsonAtomic(file, data) {
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(data, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    for (let retry = 0; ; retry += 1) {
      try {
        fs.renameSync(temporary, file);
        return;
      } catch (error) {
        if (retry === 5 || !["EPERM", "EBUSY", "EACCES"].includes(error.code)) throw error;
        Atomics.wait(sleepBuffer, 0, 0, 10 * 2 ** retry);
      }
    }
  } finally {
    fs.rmSync(temporary, { force: true });
  }
}

function privateErrorText(error) {
  return String(error?.message ?? error).replace(/[\w.!#$%&'*+/=?^`{|}~-]+@[\w.-]+\.[a-z]{2,}/gi, "[redacted]");
}

function sanitizeAuthStatus(raw) {
  // The public adapter can return "unauthenticated" where older builds return "none".
  const type = raw?.type === "unauthenticated" ? "none" : raw?.type || "none";
  let error = raw?.error ? privateErrorText(String(raw.error)) : null;
  if (error) {
    for (const field of ["email", "accountId", "account_id", "userId", "user_id"]) {
      if (typeof raw[field] === "string" && raw[field]) error = error.replaceAll(raw[field], "[redacted]");
    }
  }
  return {
    authenticated: Boolean(raw && !raw.error && type !== "none"),
    type,
    ...(error ? { error } : {}),
  };
}

function selectionValues(option) {
  return (option?.options ?? []).flatMap((entry) => entry.options ?? [entry]).map((entry) => entry.value);
}

function planReview(tool, options, collaborationMode) {
  return tool.kind === "switch_mode" || collaborationMode === "plan" ||
    options.some(({ optionId }) => optionId === "implement_plan" || optionId === "revise_plan");
}

function permissionOption(options, decision) {
  const kinds = decision === "allow" ? ["allow_once", "allow_always"] : ["reject_once", "reject_always"];
  return options.find(({ kind }) => kind === kinds[0]) ?? options.find(({ kind }) => kind === kinds[1]);
}

function choosePermission(tool, options, policy, review) {
  if (review) return options.find(({ optionId }) => optionId === "revise_plan");
  const read = tool.kind === "read" || tool.kind === "search";
  return permissionOption(options, policy === "auto-allow" || (policy === "deny-write" && read) ? "allow" : "reject");
}

function commandReader(file) {
  const buffer = Buffer.allocUnsafe(64 * 1024);
  let byteOffset = 0;
  let partial = [];
  return function* readCommands() {
    let descriptor;
    try {
      descriptor = fs.openSync(file, "r");
    } catch (error) {
      if (error.code === "ENOENT") return;
      throw error;
    }
    try {
      const limit = fs.fstatSync(descriptor).size;
      while (byteOffset < limit) {
        const count = fs.readSync(descriptor, buffer, 0, Math.min(buffer.length, limit - byteOffset), byteOffset);
        if (count === 0) break;
        byteOffset += count;
        const chunk = buffer.subarray(0, count);
        let start = 0;
        for (let newline = chunk.indexOf(0x0a); newline !== -1; newline = chunk.indexOf(0x0a, start)) {
          const tail = chunk.subarray(start, newline);
          const line = partial.length ? Buffer.concat([...partial, tail]) : tail;
          start = newline + 1;
          partial = [];
          yield line.toString("utf8");
        }
        if (start < count) partial.push(Buffer.from(chunk.subarray(start)));
      }
    } finally {
      fs.closeSync(descriptor);
    }
  };
}

async function stopProcessTree(child, closed) {
  if (!child.pid) return closed;
  if (windows) {
    const result = spawnSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true });
    if (result.error) throw result.error;
    if (result.status !== 0 && child.exitCode == null && child.signalCode == null) {
      // The close event can still be queued when taskkill reports that the PID is gone.
      const exited = await Promise.race([closed.then(() => true), delay(cleanupGraceMs, false)]);
      if (!exited) throw new Error(`taskkill failed to terminate adapter tree (exit ${result.status})`);
    }
  } else {
    const signalGroup = (signal) => {
      try {
        process.kill(-child.pid, signal);
        return true;
      } catch (error) {
        if (error.code !== "ESRCH") throw error;
        return false;
      }
    };
    if (signalGroup("SIGTERM")) {
      await delay(cleanupGraceMs);
      signalGroup("SIGKILL");
    }
  }
  await closed;
}

const findOption = (options, key) => options.find(({ id }) => id === key) ??
  options.find(({ category }) => category === key);
const configValue = (option) => option?.currentValue ?? null;
const effortOption = (options) => options.find(({ id }) => id === "reasoning_effort") ??
  options.find(({ category }) => category === "thought_level");
const preview = (text) => text.slice(-1600);

function syncConfig(state, options, legacyMode, legacyModel) {
  state.configOptions = options;
  const mode = findOption(options, "mode");
  state.effectiveMode = state.currentMode = mode ? configValue(mode) : legacyMode;
  state.effectiveModel = configValue(findOption(options, "model")) ?? legacyModel;
  state.effectiveEffort = configValue(effortOption(options));
  state.effectiveCollaborationMode = configValue(findOption(options, "collaboration_mode"));
  const speed = findOption(options, "fast-mode");
  const value = configValue(speed);
  state.effectiveFastMode = !speed ? "unadvertised" : typeof value === "boolean" ? (value ? "on" : "off") : value;
}

async function configureSession(agent, cfg, state, session, ensureActive) {
  const legacyMode = session.modes?.currentModeId ?? null;
  const legacyModel = session.models?.currentModelId ?? null;
  state.availableModes = session.modes?.availableModes ?? [];
  state.availableModels = session.models?.availableModels ?? [];
  syncConfig(state, session.configOptions ?? [], legacyMode, legacyModel);
  if (cfg.inspectOnly) return;

  const applied = [];
  const set = async (option, label, desired) => {
    ensureActive();
    if (!option) throw new Error(`Session config option '${label}' is not advertised by Codex`);
    const result = await agent.request(method.setConfigOption, {
      sessionId: state.sessionId, configId: option.id, value: desired,
      ...(option.type === "boolean" ? { type: "boolean" } : {}),
    });
    const options = result?.configOptions;
    if (!Array.isArray(options)) throw new Error(`Codex did not return configOptions after setting ${option.id}`);
    syncConfig(state, options, legacyMode, legacyModel);
    const confirmed = configValue(options.find(({ id }) => id === option.id));
    if (confirmed !== desired) {
      throw new Error(`Codex did not confirm ${option.id}=${desired} (received ${confirmed ?? "unavailable"})`);
    }
    applied.push({ configId: option.id, value: desired });
    state.appliedConfig = applied;
  };

  if (cfg.model != null) await set(findOption(state.configOptions, "model"), "model", cfg.model);
  const mode = findOption(state.configOptions, "mode");
  if (mode) await set(mode, "mode", cfg.mode);
  if (cfg.effort != null) await set(effortOption(state.configOptions), "reasoning_effort", cfg.effort);
  if (cfg.collaborationMode != null) {
    await set(findOption(state.configOptions, "collaboration_mode"), "collaboration_mode", cfg.collaborationMode);
  }

  const speed = findOption(state.configOptions, "fast-mode");
  if (!speed && cfg.fastModeExplicit && cfg.fastMode !== "off") {
    throw new Error(`Cannot set fast-mode=${cfg.fastMode}; the current model does not advertise fast-mode`);
  }
  if (speed) {
    const supported = speed.type === "boolean" ? ["off", "on"] : selectionValues(speed);
    if (!supported.includes(cfg.fastMode)) {
      throw new Error(`fast-mode '${cfg.fastMode}' is unsupported; supported tiers: ${supported.join(", ") || "none"}`);
    }
    await set(speed, "fast-mode", speed.type === "boolean" ? cfg.fastMode === "on" : cfg.fastMode);
  }
  if (cfg.command === "run" && (state.effectiveMode !== cfg.mode || (mode && !findOption(state.configOptions, "mode")))) {
    throw new Error(`Codex did not confirm mode=${cfg.mode} (received ${state.effectiveMode ?? "unavailable"})`);
  }
  for (const { configId, value } of applied) {
    if (configValue(state.configOptions.find(({ id }) => id === configId)) !== value) {
      throw new Error(`Codex no longer confirms ${configId}=${value} after configuration`);
    }
  }
}

async function run(cfg, adapterArgs) {
  const files = Object.fromEntries([...artifacts, "stderr.log"].map((file) => [file, path.join(cfg.runDir, file)]));
  const state = {
    runId: cfg.runId, runDir: cfg.runDir, command: cfg.command, pid: process.pid, cwd: cfg.cwd,
    status: "starting", startedAt: new Date().toISOString(), requestedMode: cfg.mode,
    permissionPolicy: cfg.permissionPolicy, codexPath: cfg.codexPath ?? "(bundled @openai/codex)",
    sessionId: null, sessionOpenMethod: null, agentInfo: null, authStatus: null,
    effectiveMode: null, currentMode: null, effectiveModel: null, effectiveEffort: null,
    effectiveFastMode: "unadvertised", effectiveCollaborationMode: null,
    configOptions: [], appliedConfig: [], availableModes: [], availableModels: [],
    pendingInput: null, toolCalls: [], filesTouched: [], plan: null, steeringHistory: [], error: null,
  };
  let text = "";
  let planText = "";
  let thoughtChars = 0;
  let promptStarted = false;
  let agent;
  let terminal;
  let progressTimer;
  let closing = false;
  const pending = [];
  const readCommands = commandReader(files["commands.jsonl"]);
  const event = (type, fields = {}) => fs.appendFileSync(
    files["events.jsonl"], `${JSON.stringify({ ts: new Date().toISOString(), type, ...fields })}\n`,
    { mode: 0o600 },
  );
  const flush = () => {
    clearTimeout(progressTimer);
    progressTimer = undefined;
    state.updatedAt = new Date().toISOString();
    state.outputPreview = preview(text);
    writeJsonAtomic(files["progress.json"], state);
  };
  const stopped = Promise.withResolvers();

  function stop(status, error = null) {
    if (terminal || closing) return;
    terminal = { status, error };
    Object.assign(state, terminal);
    for (const { resolve } of pending.splice(0)) resolve(null);
    state.pendingInput = null;
    stopped.resolve();
  }

  function guarded(work) {
    try {
      work();
    } catch (error) {
      stop("error", privateErrorText(error));
    }
  }

  function publishInput() {
    state.pendingInput = pending[0]?.input ?? null;
    state.status = state.pendingInput ? "waiting_input" : promptStarted ? "running" : "starting";
    flush();
  }

  function requestInput(kind, details) {
    if (terminal || closing) return Promise.resolve(null);
    const input = { id: randomUUID(), kind, createdAt: new Date().toISOString(), ...details };
    const { promise, resolve } = Promise.withResolvers();
    pending.push({ input, resolve });
    publishInput();
    event("pending_input", { inputId: input.id, kind });
    return promise;
  }

  function recordTool(update) {
    const id = update.toolCallId;
    let tool = state.toolCalls.find((entry) => entry.id === id);
    if (!tool) {
      tool = { id, locations: [] };
      state.toolCalls = [...state.toolCalls.slice(-79), tool];
    }
    for (const field of ["title", "kind", "status"]) {
      if (update[field] != null) tool[field] = update[field];
    }
    for (const location of update.locations ?? []) {
      if (location.path && !tool.locations.includes(location.path)) tool.locations.push(location.path);
    }
    if (["edit", "delete"].includes(tool.kind)) {
      for (const file of tool.locations) {
        if (!state.filesTouched.includes(file)) state.filesTouched.push(file);
      }
    }
    event(update.sessionUpdate, { id, kind: tool.kind, status: tool.status });
  }

  const app = client({ name: "antigravity-codex-acp" })
    .onNotification(methods.client.session.update, ({ params }) => guarded(() => {
      if (terminal || closing || !promptStarted || params.sessionId !== state.sessionId) return;
      const { update } = params;
      const kind = update.sessionUpdate;
      state.lastEventAt = new Date().toISOString();
      state.lastEventType = kind;
      if (kind === "agent_message_chunk" && update.content.type === "text") text += update.content.text;
      if (kind === "agent_thought_chunk" && update.content.type === "text") thoughtChars += update.content.text.length;
      if (kind === "tool_call" || kind === "tool_call_update") recordTool(update);
      if (kind === "plan" || kind === "plan_update") {
        state.plan = update.entries ?? null;
        event(kind);
      }
      if (kind === "current_mode_update") state.currentMode = state.effectiveMode = update.currentModeId;
      if (kind === "config_option_update") {
        const mode = state.currentMode;
        syncConfig(state, update.configOptions, mode, state.effectiveModel);
      }
      progressTimer ??= setTimeout(() => guarded(flush), 100);
    }))
    .onRequest(methods.client.session.requestPermission, async ({ params }) => {
      if (terminal || closing || !promptStarted || params.sessionId !== state.sessionId) return cancelledPermission;
      const { toolCall: tool, options } = params;
      const review = planReview(tool, options, state.effectiveCollaborationMode);
      const body = tool.rawInput?.plan ?? tool.input?.plan;
      if (review && typeof body === "string") planText = body;

      let chosen;
      if (cfg.permissionPolicy !== "interactive") {
        chosen = choosePermission(tool, options, cfg.permissionPolicy, review);
      } else {
        const response = await requestInput("permission", {
          toolCall: {
            toolCallId: tool.toolCallId, title: tool.title, kind: tool.kind,
            ...(review && typeof body === "string" ? { planPreview: preview(body) } : {}),
          },
          options: options.map(({ optionId, name, kind }) => ({ optionId, name, kind })),
        });
        if (response && !response.cancel && response.decision !== "cancel") {
          chosen = response.optionId
            ? options.find(({ optionId }) => optionId === response.optionId)
            : ["allow", "reject"].includes(response.decision) && permissionOption(options, response.decision);
        }
      }
      event("permission_resolved", {
        toolCallId: tool.toolCallId, planReview: review, optionId: chosen?.optionId ?? null,
      });
      return chosen ? { outcome: { outcome: "selected", optionId: chosen.optionId } } : cancelledPermission;
    })
    .onRequest(methods.client.elicitation.create, async ({ params }) => {
      if (cfg.permissionPolicy !== "interactive" || !promptStarted || terminal || closing ||
        params.sessionId !== state.sessionId) return { action: "decline" };
      const response = await requestInput("elicitation", {
        message: params.message, requestedSchema: params.requestedSchema ?? null,
      });
      if (!response || response.cancel || response.action === "cancel") return { action: "cancel" };
      return response.action === "accept"
        ? { action: "accept", content: response.content ?? {} } : { action: "decline" };
    });

  async function steer(message) {
    const entry = { status: "sending", outcome: null };
    state.steeringHistory.push(entry);
    flush();
    try {
      const response = await agent.request("_session/steering", {
        sessionId: state.sessionId, prompt: [{ type: "text", text: message }],
        _meta: { steering: { idleBehavior: "promptRequired" } },
      });
      entry.outcome = response?.outcome ?? null;
      entry.status = entry.outcome === "injected" ? "accepted" : "rejected";
    } catch (error) {
      entry.status = "error";
      entry.error = privateErrorText(error);
    }
    if (!terminal && !closing) {
      event("steering_result", { status: entry.status, outcome: entry.outcome });
      flush();
    }
  }

  function handleCommand(command) {
    const reject = (reason) => event("control_rejected", { reason });
    if (command?.runId !== cfg.runId) return reject("runId_mismatch");
    if (command.type === "cancel") {
      stop("cancelled");
      if (agent && state.sessionId) {
        void agent.notify(method.cancel, { sessionId: state.sessionId }).catch(() => {});
      }
      event("control_accepted", { command: "cancel" });
    } else if (command.type === "answer") {
      if (!pending.length) return reject("no_pending_input");
      if (command.inputId !== state.pendingInput?.id) return reject("inputId_mismatch");
      pending.shift().resolve(command);
      publishInput();
      event("control_accepted", { command: "answer", inputId: command.inputId });
    } else if (command.type === "steer") {
      if (!agent || !state.sessionId || !promptStarted) return reject("no_active_prompt");
      if (typeof command.text !== "string" || !command.text.trim()) return reject("missing_steering_text");
      void steer(command.text).catch((error) => stop("error", privateErrorText(error)));
    } else {
      reject("unknown_command");
    }
  }

  function poll() {
    for (const line of readCommands()) {
      if (!line.trim()) continue;
      let command;
      try {
        command = JSON.parse(line);
      } catch {
        event("control_rejected", { reason: "invalid_json" });
        continue;
      }
      handleCommand(command);
      if (terminal) break;
    }
  }

  async function converse() {
    const init = await agent.request(methods.agent.initialize, {
      protocolVersion: PROTOCOL_VERSION,
      clientInfo: { name: "antigravity-codex-acp", version: "1.0.0" },
      clientCapabilities: {
        session: { configOptions: { boolean: {} } },
        ...(cfg.permissionPolicy === "interactive" ? { elicitation: { form: {} } } : {}),
      },
    });
    if (init?.protocolVersion !== PROTOCOL_VERSION) throw new Error("Adapter returned an unsupported ACP protocol version");
    state.protocolVersion = init.protocolVersion;
    state.agentInfo = init.agentInfo ?? null;
    state.agentCapabilities = init.agentCapabilities ?? null;
    event("initialized", { protocolVersion: state.protocolVersion, agentInfo: state.agentInfo });
    if (terminal) return;
    try {
      state.authStatus = sanitizeAuthStatus(await agent.request("authentication/status", {}));
    } catch (error) {
      state.authStatus = sanitizeAuthStatus({ error: privateErrorText(error) });
    }
    if (terminal) return;

    let session;
    const params = { cwd: cfg.cwd, mcpServers: [] };
    if (cfg.inspectOnly) {
      session = await agent.request(method.options, { cwd: cfg.cwd });
      state.sessionOpenMethod = "options";
    } else if (cfg.sessionId) {
      params.sessionId = cfg.sessionId;
      try {
        session = await agent.request(method.resume, params);
        state.sessionOpenMethod = "resume";
      } catch (error) {
        const unsupported = error.code === -32601 ||
          /method not found|unsupported method|(?:method|session\/resume) (?:is )?(?:unsupported|not supported)/i.test(error.message);
        if (!unsupported || terminal) throw error;
        event("resume_fallback_to_load");
        session = await agent.request(method.load, params);
        state.sessionOpenMethod = "load";
      }
    } else {
      if (cfg.additionalDirectories.length) params.additionalDirectories = cfg.additionalDirectories;
      session = await agent.request(method.new, params);
      state.sessionOpenMethod = "new";
    }
    if (terminal) return;
    state.sessionId = cfg.sessionId ?? session?.sessionId ?? null;
    if (!cfg.inspectOnly && !state.sessionId) throw new Error("Adapter did not provide a session ID");
    await configureSession(agent, cfg, state, session, () => {
      if (terminal) throw new Error("Session configuration interrupted");
    });
    if (cfg.command === "probe" || terminal) return;

    promptStarted = true;
    publishInput();
    return agent.request(method.prompt, {
      sessionId: state.sessionId, prompt: [{ type: "text", text: cfg.prompt }],
    });
  }

  flush();
  const env = { ...process.env, INITIAL_AGENT_MODE: cfg.mode, NO_BROWSER: "1" };
  if (cfg.codexPath) env.CODEX_PATH = cfg.codexPath;
  else delete env.CODEX_PATH;
  if (cfg.codexConfig != null) {
    env.CODEX_CONFIG = typeof cfg.codexConfig === "string" ? cfg.codexConfig : JSON.stringify(cfg.codexConfig);
  }
  if (cfg.command === "probe") delete env.DEFAULT_AUTH_REQUEST;

  let response;
  let child;
  let closed;
  let stderrDone;
  let connection;
  let protocolWork;
  let timer;
  let poller;
  const interrupt = () => stop("cancelled");
  try {
    child = spawn(process.execPath, adapterArgs ?? [require.resolve("@agentclientprotocol/codex-acp")], {
      cwd: cfg.cwd, env, stdio: ["pipe", "pipe", "pipe"], detached: !windows, windowsHide: true,
    });
    closed = new Promise((resolve) => child.once("close", resolve));
    child.once("error", (error) => stop("error", privateErrorText(error)));
    stderrDone = pipeline(child.stderr, fs.createWriteStream(files["stderr.log"], { flags: "wx", mode: 0o600 }))
      .catch((error) => stop("error", privateErrorText(error)));
    timer = setTimeout(() => stop("timeout", `Timed out after ${cfg.timeoutSeconds}s`), cfg.timeoutSeconds * 1000);
    poller = setInterval(() => guarded(poll), 75);
    process.on("SIGINT", interrupt);
    process.on("SIGTERM", interrupt);
    connection = app.connect(ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout)));
    agent = connection.agent;
    protocolWork = converse();
    response = await Promise.race([protocolWork, stopped.promise]);
  } catch (error) {
    stop("error", privateErrorText(error));
  } finally {
    closing = true;
    clearInterval(poller);
    clearTimeout(timer);
    clearTimeout(progressTimer);
    for (const { resolve } of pending.splice(0)) resolve(null);
    state.pendingInput = null;
    try {
      if (terminal) flush();
    } catch (error) {
      state.progressError = privateErrorText(error);
    }
    try {
      if (terminal?.status === "cancelled" && protocolWork) {
        await Promise.race([protocolWork.catch(() => {}), delay(150)]);
      }
      if (child) await stopProcessTree(child, closed);
      await stderrDone;
    } catch (error) {
      state.cleanupError = privateErrorText(error);
    } finally {
      connection?.close();
      process.off("SIGINT", interrupt);
      process.off("SIGTERM", interrupt);
    }
  }

  const completed = cfg.command === "probe" || response?.stopReason === "end_turn";
  const stopReason = terminal?.status === "cancelled" || terminal?.status === "timeout"
    ? terminal.status : response?.stopReason ?? null;
  state.status = terminal?.status ?? (state.cleanupError ? "error" :
    completed ? "completed" : stopReason === "cancelled" ? "cancelled" : `stopped_${stopReason ?? "unknown"}`);
  state.error = terminal?.error ?? state.cleanupError ?? null;
  flush();
  const finalText = (planText && !text.includes(planText) ? [text, planText].filter(Boolean).join("\n\n") : text).trim();
  const { outputPreview, ...snapshot } = state;
  const result = {
    ...snapshot, action: cfg.command, ok: state.status === "completed", stopReason,
    finalText, thoughtChars, usage: response?.usage ?? null, stderrFile: files["stderr.log"],
    resultFile: files["result.json"],
  };
  writeJsonAtomic(files["result.json"], result);
  console.log(JSON.stringify(result, null, 2));
  if (state.error) console.error(state.error);
  return result.ok ? 0 : 1;
}

export async function main(argv = process.argv.slice(2), { adapterArgs } = {}) {
  let cfg;
  let claim;
  try {
    cfg = readConfig(argv);
    claim = claimRunDirectory(cfg.requestedRunDir);
  } catch (error) {
    console.error(`Error: ${error.message}`);
    return 2;
  }
  try {
    return await run({ ...cfg, runDir: claim.runDir }, adapterArgs);
  } catch (error) {
    console.error(`Error: ${privateErrorText(error)}`);
    return 1;
  } finally {
    if (claim.lock) fs.rmSync(claim.lock, { force: true });
  }
}

function isDirectEntry(argvPath) {
  if (!argvPath) return false;
  const selfPath = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(argvPath) === fs.realpathSync(selfPath);
  } catch {
    return path.resolve(argvPath) === selfPath;
  }
}

if (isDirectEntry(process.argv[1])) {
  process.exitCode = await main();
}
