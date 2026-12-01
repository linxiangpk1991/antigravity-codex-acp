#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

const activeStatuses = ["starting", "running", "waiting_input"];

async function readProgress(file) {
  for (let retry = 0; ; retry += 1) {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"));
    } catch (error) {
      const transient = error instanceof SyntaxError ||
        ["ENOENT", "EPERM", "EBUSY", "EACCES"].includes(error.code);
      if (!transient || retry === 4) throw error;
      await delay(20 * (retry + 1));
    }
  }
}

function parseCommand() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "run-dir": { type: "string" },
      text: { type: "string" },
      "text-file": { type: "string" },
      "input-id": { type: "string" },
      "option-id": { type: "string" },
      decision: { type: "string" },
      action: { type: "string" },
      "content-json": { type: "string" },
      cancel: { type: "boolean" },
    },
  });
  const [action] = positionals;
  if (positionals.length !== 1 || !["status", "steer", "answer", "cancel"].includes(action) ||
    !values["run-dir"]) {
    throw new Error("Usage: node codex-acp-control.mjs <status|steer|answer|cancel> --run-dir <dir>");
  }
  const payload = { type: action };
  if (action === "steer") {
    payload.text = values.text ?? (values["text-file"] ? fs.readFileSync(values["text-file"], "utf8") : "");
    if (!payload.text.trim()) throw new Error("steer requires --text <message> or --text-file <path>");
  }
  if (action === "answer") {
    if (values["option-id"] !== undefined) payload.optionId = values["option-id"];
    if (values.decision !== undefined) payload.decision = values.decision;
    if (values.action !== undefined) payload.action = values.action;
    if (values["content-json"] !== undefined) payload.content = JSON.parse(values["content-json"]);
    if (values.cancel) payload.cancel = true;
  }
  return { action, payload, runDir: path.resolve(values["run-dir"]), inputId: values["input-id"] };
}

async function main() {
  let command;
  try {
    command = parseCommand();
  } catch (error) {
    console.error(`Error: ${error.message}`);
    return 2;
  }

  const { action, payload, runDir, inputId } = command;
  const resultFile = path.join(runDir, "result.json");
  try {
    if (process.platform !== "win32") {
      const info = fs.lstatSync(runDir);
      if (!info.isDirectory() || info.uid !== process.getuid() || (info.mode & 0o022) !== 0) {
        throw new Error("--run-dir must be a non-symlink directory owned by the current user and not writable by group/others");
      }
    }
    const progress = await readProgress(path.join(runDir, "progress.json"));
    const hasResult = fs.existsSync(resultFile);
    if (action === "status") {
      const { toolCalls = [], ...snapshot } = progress;
      console.log(JSON.stringify({
        ...snapshot, ok: true, mode: progress.effectiveMode ?? progress.currentMode,
        recentTools: toolCalls.slice(-8), hasResult, resultFile: hasResult ? resultFile : null,
      }, null, 2));
      return 0;
    }
    if (hasResult || !activeStatuses.includes(progress.status)) {
      throw new Error(`Run has already finished or is inactive (status: '${progress.status}')`);
    }
    if (typeof progress.runId !== "string" || !progress.runId.trim()) {
      throw new Error("progress.json is missing a valid runId");
    }
    if (action === "steer" && progress.status !== "running") {
      throw new Error(`Cannot steer when status is '${progress.status}' (expected 'running')`);
    }
    if (action === "answer") {
      const pendingId = progress.pendingInput?.id;
      if (progress.status !== "waiting_input" || typeof pendingId !== "string" || !pendingId) {
        throw new Error("No active pending input");
      }
      if (inputId !== undefined && inputId !== pendingId) throw new Error("pendingInput.id mismatch");
      payload.inputId = pendingId;
    }

    if (fs.existsSync(resultFile)) throw new Error("Run finished before the command could be queued");
    const ts = new Date().toISOString();
    const sent = { ts, type: action, runId: progress.runId, ...(payload.inputId ? { inputId: payload.inputId } : {}) };
    fs.appendFileSync(path.join(runDir, "commands.jsonl"), `${JSON.stringify({ ...sent, ...payload })}\n`, {
      encoding: "utf8", mode: 0o600,
    });
    console.log(JSON.stringify({ ok: true, queued: true, action, runDir, sent }, null, 2));
    return 0;
  } catch (error) {
    console.error(JSON.stringify({ ok: false, error: error.message }));
    return 1;
  }
}

process.exitCode = await main();
