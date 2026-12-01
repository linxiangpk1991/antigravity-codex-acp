#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const require = createRequire(import.meta.url);

function dependenciesPresent() {
  try {
    require.resolve("@agentclientprotocol/codex-acp");
    require.resolve("@agentclientprotocol/sdk/unstable");
    return true;
  } catch (error) {
    if (error.code === "MODULE_NOT_FOUND") return false;
    throw error;
  }
}

function installDependencies() {
  const action = fs.existsSync(path.join(root, "package-lock.json")) ? "ci" : "install";
  const options = { cwd: root, stdio: "inherit", windowsHide: true };
  const result = process.platform === "win32"
    ? spawnSync("cmd.exe", ["/d", "/s", "/c", "npm", action], options)
    : spawnSync("npm", [action], options);
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`npm ${action} failed (exit ${result.status ?? result.signal})`);
}

function supportedValues(option) {
  if (option?.type === "boolean") return ["off", "on"];
  return (option?.options ?? []).flatMap((item) => item.options ?? [item]).map(({ value }) => value);
}

function probe() {
  const result = spawnSync(process.execPath, [
    path.join(root, "scripts", "codex-acp-runner.mjs"),
    "probe", "--inspect-only", "--mode", "read-only", "--permission-policy", "deny",
    "--cwd", os.tmpdir(), "--timeout", "30",
  ], {
    cwd: os.tmpdir(), encoding: "utf8", windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  let report;
  try {
    report = JSON.parse(result.stdout);
  } catch {
    throw new Error(result.stderr.trim() || `Probe produced no diagnostic report (exit ${result.status ?? result.signal})`);
  }

  const { protocolVersion, agentInfo, authStatus, configOptions = [], availableModels = [] } = report;
  const model = configOptions.find(({ id, category }) => id === "model" || category === "model");
  const speed = configOptions.find(({ id }) => id === "fast-mode");
  const models = supportedValues(model);
  if (!models.length) models.push(...availableModels.map(({ modelId }) => modelId));
  console.log(protocolVersion == null ? "2. ACP handshake failed" :
    `2. ACP protocol v${protocolVersion}, adapter ${agentInfo?.name ?? "unknown"} ${agentInfo?.version ?? "unknown"}`);
  console.log(authStatus?.authenticated ? `3. Codex signed in (${authStatus.type})` :
    authStatus && !authStatus.error ? "3. Codex sign-in required. Run codex login and rerun setup." :
      "3. Codex sign-in could not be verified");
  console.log(`4. Available models: ${models.join(", ") || "unavailable"}`);
  console.log(`   Speed tiers for ${report.effectiveModel ?? "the current model"}: ${supportedValues(speed).join(", ") || "unadvertised"}`);
  if (report.error) console.error(`Probe: ${report.error}`);
  return result.status === 0 && report.ok && authStatus?.authenticated ? 0 : 1;
}

function main() {
  if (Number(process.versions.node.split(".")[0]) < 22) throw new Error("Node.js 22 or newer is required");
  const { values } = parseArgs({
    options: { reinstall: { type: "boolean" }, "skip-probe": { type: "boolean" } },
  });
  if (values.reinstall || !dependenciesPresent()) installDependencies();
  if (!dependenciesPresent()) throw new Error("ACP dependencies are missing after installation");
  console.log("1. ACP dependencies ready");
  if (values["skip-probe"]) {
    console.log("ACP probe skipped (--skip-probe)");
    return 0;
  }
  return probe();
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(`Setup failed: ${error.message}`);
  process.exitCode = 1;
}
