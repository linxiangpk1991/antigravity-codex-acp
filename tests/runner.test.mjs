import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { Readable, Writable } from "node:stream";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const fixture = fileURLToPath(import.meta.url);
const scripts = new URL("../skills/antigravity-codex-acp/scripts/", import.meta.url);
const runner = new URL("codex-acp-runner.mjs", scripts);
const control = fileURLToPath(new URL("codex-acp-control.mjs", scripts));
const role = process.argv[2];
const mockEmail = "fixture@example.invalid";
const mockAccount = "mock-account-never-in-receipts";
const mockThought = "private thought 🔒";
const plan = `Plan full body (private approval text)\n${"Full step content. ".repeat(150)}\nLast step.`;
const revisionId = "revise_plan";
const sessionId = "mock-session";
const option = (id, currentValue, values, category = id) => ({
  id, name: id, category, type: "select", currentValue,
  options: values.map((value) => ({ value, name: value })),
});

async function mockAdapter() {
  const require = createRequire(runner);
  const { agent, methods, ndJsonStream, PROTOCOL_VERSION, RequestError } =
    await import(pathToFileURL(require.resolve("@agentclientprotocol/sdk/unstable")));
  const flags = JSON.parse(process.env.ACP_TEST_FLAGS ?? "{}");
  const marker = process.env.ACP_TEST_MARKER;
  const record = (entry) => fs.appendFileSync(marker, `${JSON.stringify(entry)}\n`);
  const method = methods.agent.session;
  const models = ["model-original", "gpt-6.2-astra", "case-Sensitive-Model"];
  let configOptions = [
    option("model", models[0], models),
    option("old_effort", "low", ["low"], "thought_level"),
    option("collaboration_mode", "default", ["default", "plan"]),
  ];
  if (!flags.legacyMode && !flags.unconfirmedMode) {
    configOptions.push(option("mode", "workspace-write", ["read-only", "workspace-write", "agent", "agent-full-access"]));
  }
  if (flags.speed !== "none") {
    configOptions.push(flags.speed === "select" || flags.speed === "custom"
      ? option("fast-mode", "on", flags.speed === "custom" ? ["off", "on", "ultrafast"] : ["off", "on"], "speed")
      : { id: "fast-mode", name: "Fast mode", type: "boolean", currentValue: true });
  }
  const open = (methodName) => {
    record({ method: methodName });
    const modes = flags.unconfirmedMode ? undefined : { currentModeId: "read-only", availableModes: [] };
    return { sessionId, modes, configOptions };
  };
  const send = (client, sessionUpdate, text) => client.notify(methods.client.session.update, {
    sessionId,
    update: { sessionUpdate, content: { type: "text", text } },
  });
  const permission = (client, isPlan) => client.request(methods.client.session.requestPermission, {
    sessionId,
    toolCall: {
      toolCallId: "mock-approval",
      title: isPlan ? "Implement this plan?" : "Read mock file",
      kind: isPlan ? "switch_mode" : "read",
      rawInput: { plan },
    },
    options: isPlan ? [
      { optionId: "implement_plan", name: "Implement", kind: "allow_once" },
      { optionId: revisionId, name: "Revise", kind: "reject_once" },
    ] : [
      { optionId: "allow-mock", name: "Allow", kind: "allow_once" },
      { optionId: "拒绝-mock", name: "Reject", kind: "reject_once" },
    ],
  });
  const hold = Promise.withResolvers();
  const connection = agent()
    .onRequest(methods.agent.initialize, () => {
      record({ method: "initialize", codexPath: process.env.CODEX_PATH ?? null, mode: process.env.INITIAL_AGENT_MODE });
      return { protocolVersion: PROTOCOL_VERSION, agentInfo: { name: "mock-acp", version: "2.12.1" } };
    })
    .onRequest("authentication/status", (value) => value, () => ({
      type: flags.signedOut ? "unauthenticated" : "chat-gpt", email: mockEmail, accountId: mockAccount,
    }))
    .onRequest(method.options, () => open("options"))
    .onRequest(method.new, () => open("new"))
    .onRequest(method.resume, async ({ client }) => {
      if (flags.resume === "unsupported") throw RequestError.methodNotFound("session/resume");
      if (flags.resume === "broken") throw RequestError.internalError(undefined, "model not supported");
      await send(client, "agent_message_chunk", "history from resume");
      return open("resume");
    })
    .onRequest(method.load, async ({ client }) => {
      await send(client, "agent_message_chunk", "history from load");
      return open("load");
    })
    .onRequest(method.setConfigOption, ({ params: { configId, value } }) => {
      record({ method: "config", configId, value });
      if (configId === "model") {
        configOptions = configOptions.filter(({ id }) => id !== "old_effort");
        configOptions.push(option("dynamic_effort", "low", ["low", "xhigh"], "thought_level"));
      }
      if (configId !== flags.unconfirmedOption) {
        configOptions = configOptions.map((entry) => entry.id === configId ? { ...entry, currentValue: value } : entry);
      }
      return { configOptions };
    })
    .onRequest(method.prompt, async ({ client }) => {
      record({ method: "prompt" });
      if (flags.tree) {
        const heartbeat = path.join(path.dirname(marker), "tree-heartbeat");
        const grandchild = spawn(process.execPath, [fixture, "--heartbeat", heartbeat], {
          stdio: "ignore", windowsHide: true,
        });
        record({ method: "tree", pid: grandchild.pid });
        await hold.promise;
      }
      if (flags.hold) await hold.promise;
      if (flags.permission) {
        const { outcome } = await permission(client, flags.permission === "plan");
        record({ method: "permission_response", outcome });
        if (outcome.optionId === "implement_plan") throw new Error("Unexpected implementation approval");
      }
      await send(client, "agent_thought_chunk", mockThought);
      await send(client, "agent_message_chunk", "new turn output");
      if (flags.hold) record({ method: "late_end_turn" });
      return { stopReason: "end_turn" };
    })
    .onNotification(method.cancel, () => {
      record({ method: "cancel" });
      hold.resolve();
    })
    .onRequest("_session/steering", (value) => value, ({ params }) => {
      record({ method: "steer", meta: params._meta });
      if (params.prompt[0].text === "queue") return { outcome: "queued" };
      if (params.prompt[0].text === "finish") hold.resolve();
      return { outcome: "injected" };
    })
    .connect(ndJsonStream(Writable.toWeb(process.stdout), Readable.toWeb(process.stdin)));
  await connection.closed;
}

if (role === "--mock-adapter") {
  await mockAdapter();
} else if (role === "--mock-runner") {
  const { main } = await import(runner);
  process.exitCode = await main(process.argv.slice(3), { adapterArgs: [fixture, "--mock-adapter"] });
} else if (role === "--heartbeat") {
  const beat = () => fs.appendFileSync(process.argv[3], ".");
  if (process.platform !== "win32") process.on("SIGTERM", () => {});
  beat();
  setInterval(beat, 40);
} else {
  registerTests();
}

function workspace(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "acp-test-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }));
  return tmp;
}

function start(t, argv, flags = {}, { tmp = workspace(t), suffix = "", useDefaultDir = false, env = {} } = {}) {
  const runDir = path.join(tmp, `run${suffix}`);
  const marker = path.join(tmp, `mock${suffix}.jsonl`);
  const child = spawn(process.execPath, [
    fixture, "--mock-runner", ...argv, "--cwd", tmp, ...(useDefaultDir ? [] : ["--run-dir", runDir]),
  ], {
    cwd: tmp, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CODEX_PATH: "", ACP_TEST_FLAGS: JSON.stringify(flags), ACP_TEST_MARKER: marker, ...env },
  });
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const done = once(child, "close").then(([code, signal]) => ({
    code, signal, stdout, stderr, result: stdout.trim() ? JSON.parse(stdout) : null,
  }));
  t.after(async () => {
    if (child.exitCode == null && child.signalCode == null) {
      if (fs.existsSync(path.join(runDir, "progress.json"))) {
        controlCall(runDir, "cancel");
      }
      await Promise.race([done.catch(() => {}), delay(3000, undefined, { ref: false })]);
      if (child.exitCode == null && child.signalCode == null) child.kill();
    }
  });
  return { runDir, marker, done };
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function jsonLines(file) {
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
}

function controlCall(dir, action, ...args) {
  const result = spawnSync(process.execPath, [control, action, "--run-dir", dir, ...args], {
    encoding: "utf8", windowsHide: true,
  });
  if (result.error) throw result.error;
  return result;
}

async function waitFor(read, description) {
  const until = Date.now() + 7000;
  while (Date.now() < until) {
    try {
      const value = read();
      if (value) return value;
    } catch (error) {
      if (!["ENOENT", "EPERM", "EBUSY", "EACCES"].includes(error.code) && !(error instanceof SyntaxError)) throw error;
    }
    await delay(35);
  }
  assert.fail(`Timed out waiting for ${description}`);
}

const prompt = ["run", "--prompt", "mock prompt", "--timeout", "10"];
const progress = (job) => readJson(path.join(job.runDir, "progress.json"));
const events = (job) => jsonLines(path.join(job.runDir, "events.jsonl"));

function assertExit(outcome, code) {
  assert.equal(outcome.code, code, outcome.stderr || JSON.stringify(outcome.result));
}

function registerTests() {
  test("read-only and deny default; fast mode negotiates boolean, select and unadvertised", async (t) => {
    for (const speed of ["boolean", "select", "none"]) {
      await t.test(speed, async (t) => {
        const job = start(t, prompt, { speed, permission: "read" });
        const outcome = await job.done;
        assertExit(outcome, 0);
        const { result } = outcome;
        assert.equal(result.requestedMode, "read-only");
        assert.equal(result.effectiveMode, "read-only");
        assert.equal(result.permissionPolicy, "deny");
        assert.equal(result.effectiveFastMode, speed === "none" ? "unadvertised" : "off");
        assert.equal(result.thoughtChars, mockThought.length);
        assert.doesNotMatch(outcome.stdout, /thoughtPreview|private thought/);
        assert.deepEqual(jsonLines(job.marker).filter(({ configId }) => configId === "fast-mode").map(({ value }) => value),
          speed === "none" ? [] : [speed === "boolean" ? false : "off"]);
        assert.equal(jsonLines(job.marker).find(({ method }) => method === "permission_response").outcome.optionId, "拒绝-mock");
      });
    }
  });

  test("config refresh after model, strict mode and effort readback, and custom ultrafast", async (t) => {
    const args = [...prompt, "--model", "astra-6.2", "--effort", "xhigh", "--collaboration-mode", "default", "--fast-mode", "ultrafast"];
    const job = start(t, args, { speed: "custom" });
    const outcome = await job.done;
    assertExit(outcome, 0);
    assert.equal(outcome.result.effectiveModel, "gpt-6.2-astra");
    assert.equal(outcome.result.effectiveEffort, "xhigh");
    assert.equal(outcome.result.effectiveFastMode, "ultrafast");
    assert.deepEqual(jsonLines(job.marker).filter(({ configId }) => configId).map(({ configId }) => configId),
      ["model", "mode", "dynamic_effort", "collaboration_mode", "fast-mode"]);
    const legacy = start(t, [...prompt, "--model", "case-Sensitive-Model"], { legacyMode: true });
    assertExit(await legacy.done, 0);
    const missing = start(t, prompt, { unconfirmedMode: true });
    const failedMode = await missing.done;
    assertExit(failedMode, 1);
    assert.match(failedMode.stderr, /did not confirm mode=read-only/);
    assert.equal(failedMode.result.effectiveMode, null);
    assert.ok(!jsonLines(missing.marker).some(({ method }) => method === "prompt"));
    const ignored = start(t, args, { speed: "custom", unconfirmedOption: "dynamic_effort" });
    const failedEffort = await ignored.done;
    assertExit(failedEffort, 1);
    assert.match(failedEffort.stderr, /did not confirm dynamic_effort=xhigh/);
    assert.ok(!jsonLines(ignored.marker).some(({ method }) => method === "prompt"));
  });

  test("unsupported ultrafast fails before prompting with the advertised speed tiers", async (t) => {
    for (const speed of ["boolean", "select"]) {
      const job = start(t, [...prompt, "--fast-mode", "ultrafast"], { speed });
      const outcome = await job.done;
      assertExit(outcome, 1);
      assert.match(outcome.stderr, /ultrafast.*unsupported.*off, on/);
      assert.ok(!jsonLines(job.marker).some(({ method }) => method === "prompt"));
    }
  });

  test("invalid commands, enums, speed, and explicit binary paths fail before adapter launch", async (t) => {
    const tmp = workspace(t);
    const missing = path.join(tmp, "missing-binary");
    const cases = [
      [["bad-command"], /subcommand/],
      [[...prompt, "--mode", "bad"], /--mode/],
      [[...prompt, "--permission-policy", "bad"], /--permission-policy/],
      [[...prompt, "--collaboration-mode", "bad"], /--collaboration-mode/],
      [[...prompt, "--fast-mode"], /--fast-mode/],
      [[...prompt, "--fast-mode", ""], /--fast-mode/],
      [[...prompt, "--codex-path", missing], /--codex-path.*invalid/, { CODEX_PATH: process.execPath }],
      [[...prompt], /CODEX_PATH.*invalid/, { CODEX_PATH: missing }],
    ];
    for (const [index, [args, message, env]] of cases.entries()) {
      const runDir = path.join(tmp, `invalid-${index}`);
      const result = spawnSync(process.execPath, [fileURLToPath(runner), ...args, "--run-dir", runDir], {
        encoding: "utf8", windowsHide: true, env: { ...process.env, CODEX_PATH: "", ...env },
      });
      assert.equal(result.status, 2, result.stderr);
      assert.match(result.stderr, message);
      assert.ok(!fs.existsSync(runDir));
    }
    const job = start(t, [...prompt, "--codex-path", process.execPath], {}, { env: { CODEX_PATH: missing } });
    assertExit(await job.done, 0);
    assert.equal(jsonLines(job.marker)[0].codexPath, process.execPath);
  });

  test("probe strips auth identities and read-only inspection opens no session", async (t) => {
    const job = start(t, ["probe"], {}, { useDefaultDir: true });
    const outcome = await job.done;
    const runDir = outcome.result?.runDir;
    if (runDir) t.after(() => fs.rmSync(runDir, { recursive: true, force: true, maxRetries: 4, retryDelay: 50 }));
    assertExit(outcome, 0);
    assert.match(path.basename(path.dirname(runDir)), /^antigravity-codex-acp-/);
    if (process.platform !== "win32") assert.equal(fs.statSync(runDir).mode & 0o777, 0o700);
    assert.deepEqual(outcome.result.authStatus, { authenticated: true, type: "chat-gpt" });
    for (const raw of [outcome.stdout, ...["progress.json", "result.json", "events.jsonl"].map(
      (name) => fs.readFileSync(path.join(runDir, name), "utf8"),
    )]) {
      assert.ok(!raw.includes(mockEmail) && !raw.includes(mockAccount));
      assert.doesNotMatch(raw, /"email"|"accountId"/);
    }
    assert.ok(!jsonLines(job.marker).some(({ method }) => method === "prompt"));

    const inspection = start(t, ["probe", "--inspect-only"], { signedOut: true });
    const inspected = await inspection.done;
    assertExit(inspected, 0);
    assert.equal(inspected.result.authStatus.authenticated, false);
    assert.deepEqual(jsonLines(inspection.marker).map(({ method }) => method), ["initialize", "options"]);
  });

  test("dirty directory and concurrent lock refuse reuse", async (t) => {
    const tmp = workspace(t);
    const dirty = path.join(tmp, "run-dirty");
    fs.mkdirSync(dirty);
    const artifact = path.join(dirty, "commands.jsonl");
    fs.writeFileSync(artifact, "old\n");
    const stale = start(t, ["probe"], {}, { tmp, suffix: "-dirty" });
    const refused = await stale.done;
    assertExit(refused, 2);
    assert.match(refused.stderr, /prior run artifacts.*commands.jsonl/);
    assert.equal(fs.readFileSync(artifact, "utf8"), "old\n");

    const fresh = path.join(tmp, "run-locked");
    fs.mkdirSync(fresh);
    fs.writeFileSync(path.join(fresh, ".run.lock"), "");
    const competing = await start(t, ["probe"], {}, { tmp, suffix: "-locked" }).done;
    assertExit(competing, 2);
    assert.match(competing.stderr, /already locked/);
  });

  test("auto-allow still selects revise_plan and saves the complete plan outside control events", async (t) => {
    const job = start(t, [...prompt, "--mode", "workspace-write", "--permission-policy", "auto-allow",
      "--collaboration-mode", "plan"], { permission: "plan" });
    const outcome = await job.done;
    assertExit(outcome, 0);
    assert.equal(outcome.result.effectiveCollaborationMode, "plan");
    assert.ok(outcome.result.finalText.includes(plan));
    assert.equal(jsonLines(job.marker).find(({ method }) => method === "permission_response").outcome.optionId, revisionId);
    assert.ok(!fs.readFileSync(path.join(job.runDir, "events.jsonl"), "utf8").includes("private approval text"));
  });

  test("command reader rejects missing or mismatched identifiers and preserves a split UTF-8 answer", async (t) => {
    const job = start(t, [...prompt, "--mode", "workspace-write"], { permission: "read" });
    const state = await waitFor(() => progress(job).pendingInput && progress(job), "permission request");
    assert.equal(state.permissionPolicy, "interactive");
    const cli = controlCall(job.runDir, "status");
    assert.equal(cli.status, 0, cli.stderr);
    assert.equal(JSON.parse(cli.stdout).pendingInput.id, state.pendingInput.id);
    assert.equal(controlCall(job.runDir, "answer", "--input-id", "stale").status, 1);
    const queue = path.join(job.runDir, "commands.jsonl");
    const answer = { type: "answer", runId: state.runId, inputId: state.pendingInput.id, optionId: "拒绝-mock" };
    const wrong = [
      { type: "cancel" }, { ...answer, runId: "other-run" },
      { ...answer, inputId: undefined }, { ...answer, inputId: "other-input" },
    ];
    const last = Buffer.from(`${JSON.stringify(answer)}\n`);
    const cut = last.indexOf(Buffer.from("拒")) + 1;
    fs.appendFileSync(queue, `${wrong.map((command) => JSON.stringify(command)).join("\n")}\n`);
    fs.appendFileSync(queue, last.subarray(0, cut));
    await waitFor(() => events(job).filter(({ type }) => type === "control_rejected").length >= 4, "four rejected commands");
    await delay(200);
    assert.equal(progress(job).pendingInput.id, answer.inputId);
    fs.appendFileSync(queue, last.subarray(cut));
    assertExit(await job.done, 0);
    assert.deepEqual(events(job).filter(({ type }) => type === "control_rejected").map(({ reason }) => reason),
      ["runId_mismatch", "runId_mismatch", "inputId_mismatch", "inputId_mismatch"]);
    assert.equal(jsonLines(job.marker).find(({ method }) => method === "permission_response").outcome.optionId, answer.optionId);
    assert.equal(controlCall(job.runDir, "cancel").status, 1);
  });

  test("interactive plan waits for a control answer bound to the active input", async (t) => {
    const job = start(t, [...prompt, "--mode", "workspace-write", "--collaboration-mode", "plan"], { permission: "plan" });
    const state = await waitFor(() => progress(job).pendingInput && progress(job), "plan approval");
    const cli = controlCall(job.runDir, "answer", "--option-id", revisionId);
    assert.equal(cli.status, 0, cli.stderr);
    const queued = JSON.parse(cli.stdout).sent;
    assert.equal(queued.runId, state.runId);
    assert.equal(queued.inputId, state.pendingInput.id);
    assertExit(await job.done, 0);
    assert.equal(jsonLines(job.marker).find(({ method }) => method === "permission_response").outcome.optionId, revisionId);
  });

  test("steering requests prompt-required behavior and accepts only injected outcomes", async (t) => {
    const job = start(t, prompt, { hold: true });
    await waitFor(() => progress(job).status === "running", "running prompt");
    const queue = controlCall(job.runDir, "steer", "--text", "queue");
    assert.equal(queue.status, 0, queue.stderr);
    await waitFor(() => progress(job).steeringHistory[0]?.status === "rejected", "queued steering rejected");
    assert.equal(controlCall(job.runDir, "steer", "--text", "inject").status, 0);
    await waitFor(() => progress(job).steeringHistory[1]?.status === "accepted", "injected steering accepted");
    assert.equal(controlCall(job.runDir, "steer", "--text", "finish").status, 0);
    assertExit(await job.done, 0);
    assert.ok(jsonLines(job.marker).filter(({ method }) => method === "steer").every(
      ({ meta }) => meta.steering.idleBehavior === "promptRequired",
    ));
  });

  test("cancel stays terminal even when the adapter returns end_turn", async (t) => {
    const job = start(t, prompt, { hold: true });
    await waitFor(() => jsonLines(job.marker).some(({ method }) => method === "prompt"), "active prompt");
    const cli = controlCall(job.runDir, "cancel");
    assert.equal(cli.status, 0, cli.stderr);
    const outcome = await job.done;
    assertExit(outcome, 1);
    assert.equal(outcome.result.status, "cancelled");
    assert.equal(outcome.result.ok, false);
    assert.ok(jsonLines(job.marker).some(({ method }) => method === "late_end_turn"));
  });

  test("resume falls back only for unsupported methods and isolates replayed messages", async (t) => {
    for (const [behavior, method] of [["normal", "resume"], ["unsupported", "load"], ["broken", null]]) {
      const job = start(t, [...prompt, "--session-id", sessionId], { resume: behavior });
      const outcome = await job.done;
      assertExit(outcome, method ? 0 : 1);
      assert.equal(outcome.result.sessionOpenMethod, method);
      assert.equal(outcome.result.finalText, method ? "new turn output" : "");
      if (!method) assert.match(outcome.stderr, /model not supported/);
    }
  });

  test("timeout stays terminal and stops the adapter's descendant process", { timeout: 10_000 }, async (t) => {
    const tmp = workspace(t);
    const job = start(t, ["run", "--prompt", "hold", "--timeout", "2.5"], { tree: true }, { tmp });
    const heartbeat = path.join(tmp, "tree-heartbeat");
    await waitFor(() => fs.statSync(heartbeat).size > 1, "live descendant heartbeat");
    const outcome = await job.done;
    assertExit(outcome, 1);
    assert.equal(outcome.result.status, "timeout");
    assert.equal(outcome.result.ok, false);
    assert.equal(outcome.result.cleanupError, undefined);
    assert.equal(progress(job).status, "timeout");
    const stoppedSize = fs.statSync(heartbeat).size;
    await delay(240);
    assert.equal(fs.statSync(heartbeat).size, stoppedSize, "descendant heartbeat should stop");
  });
}
