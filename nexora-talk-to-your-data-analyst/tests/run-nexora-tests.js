#!/usr/bin/env node
/**
 * Runs both offline NEXORA test suites (SQL Guard + workflow retry/memory checks).
 * No network, no n8n instance, no dependencies; Node 18+.
 */
const { execFileSync } = require("child_process");
const path = require("path");

const testsDir = __dirname;
const workflowsDir = path.join(testsDir, "..", "workflows");
const wf3Path = path.join(workflowsDir, "WF-3_Safe_Executor.json");

console.log("=== 1/2 NEXORA SQL Guard Tests (WF-3) ===");
execFileSync(process.execPath, [path.join(testsDir, "guard_tests.mjs"), wf3Path], {
  stdio: "inherit",
});

console.log("\n=== 2/2 NEXORA Workflow Retry, Memory & Wiring Tests (WF-1..WF-8) ===");
execFileSync(process.execPath, [path.join(testsDir, "workflow_retry_tests.mjs"), workflowsDir], {
  stdio: "inherit",
});
