import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { CheckpointStore } from "../src/checkpoint.js";
import { classifyUpdate, triageIssues, watchDependencies } from "../src/agents.js";
import { morningReport } from "../src/report.js";

test("checkpoint survives a restart and skips finished steps", async () => {
  const dir = await mkdtemp(join(tmpdir(), "nightcrew-"));
  const path = join(dir, "state.json");

  const first = new CheckpointStore(path);
  await first.load();
  await first.complete("cycle-1:triage", [{ issueId: 1 }]);

  // Simulate the pull-the-plug test: a brand new process, same state file.
  const restarted = new CheckpointStore(path);
  await restarted.load();
  assert.equal(restarted.isDone("cycle-1:triage"), true);
  assert.deepEqual(restarted.result("cycle-1:triage"), [{ issueId: 1 }]);
  assert.equal(restarted.isDone("cycle-1:dependencies"), false);
});

test("triage labels, prioritises security, and spots duplicates", () => {
  const decisions = triageIssues([
    { id: 1, title: "App crashes on login", body: "exception" },
    { id: 2, title: "App crash on login page", body: "" },
    { id: 3, title: "XSS security vulnerability", body: "" },
  ]);
  assert.equal(decisions[0].labels.includes("bug"), true);
  assert.equal(decisions[1].duplicateOf, 1);
  assert.equal(decisions[2].priority, "high");
});

test("dependency watch proposes safe updates, parks major ones for humans", () => {
  assert.equal(classifyUpdate("1.2.3", "1.2.4"), "patch");
  assert.equal(classifyUpdate("1.2.3", "2.0.0"), "major");
  const watched = watchDependencies([
    { name: "a", current: "1.0.0", latest: "1.0.1" },
    { name: "b", current: "1.0.0", latest: "2.0.0" },
    { name: "c", current: "1.0.0", latest: "1.0.0" },
  ]);
  assert.deepEqual(
    watched.map((d) => d.action),
    ["propose-update", "needs-human", "none"],
  );
});

test("morning report is honest about failures and human follow-ups", () => {
  const report = morningReport({
    triage: [{ issueId: 9, priority: "high", duplicateOf: null }],
    dependencies: [
      { name: "react", current: "18.0.0", latest: "19.0.0", kind: "major", action: "needs-human" },
    ],
    failures: ["demo video render timed out"],
  });
  assert.match(report, /#9/);
  assert.match(report, /Waiting for you: react/);
  assert.match(report, /Failed: demo video render timed out/);
});
