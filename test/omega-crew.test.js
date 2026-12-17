import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { CREW, runOmegaShift } from "../src/omega-crew.js";

const fixturesDir = join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures");

async function tempShift() {
  const root = await mkdtemp(join(tmpdir(), "nightcrew-omega-"));
  return {
    root,
    statePath: join(root, ".nightcrew", "state.json"),
    harnessRoot: join(root, ".nightcrew", "omega"),
    runsDir: join(root, "runs"),
    fixturesDir,
    echo: false,
  };
}

test("crew is two Omega agents with distinct duties", () => {
  assert.deepEqual(
    CREW.map((member) => member.role),
    ["issue-triage", "dependency-watch"],
  );
});

test("omega shift runs both agents, checkpoints, and hands off", async () => {
  const options = await tempShift();
  const { report, ledgerEvents } = await runOmegaShift({ ...options, cycles: 2 });

  assert.match(report, /Triaged 6 issue\(s\)/);
  assert.match(report, /Waiting for you: react/);
  assert.ok(ledgerEvents > 0, "society ledger recorded events");

  const log = await readFile(join(options.runsDir, "omega-night-shift.log"), "utf8");
  assert.match(log, /clocking in on Omega/);
  assert.match(log, /Cycle 1: issue-triage assigned nightcrew-work-1/);
  assert.match(log, /Cycle 2: dependency-watch assigned nightcrew-work-4/);
  assert.match(log, /hand-off recorded on the society ledger/);
  assert.match(log, /Morning report written/);

  const state = JSON.parse(await readFile(options.statePath, "utf8"));
  assert.deepEqual(state.completedSteps.sort(), [
    "cycle-1:dependencies",
    "cycle-1:triage",
    "cycle-2:dependencies",
    "cycle-2:triage",
  ]);
});

test("omega shift resumes after restart without redoing finished steps", async () => {
  const options = await tempShift();
  await runOmegaShift({ ...options, cycles: 2 });
  const logPath = join(options.runsDir, "omega-night-shift.log");
  const assignmentsBefore = (await readFile(logPath, "utf8")).match(/assigned nightcrew-work/g)
    .length;

  // Second boot on the same state + harness rootDir, one more cycle: the
  // finished cycles are skipped from the checkpoint, only cycle 3 runs.
  const { report } = await runOmegaShift({ ...options, cycles: 3 });
  assert.match(report, /Triaged 6 issue\(s\)/);

  const log = await readFile(logPath, "utf8");
  assert.match(log, /Cycle 1: issue-triage already done before restart, skipping/);
  assert.match(log, /Cycle 3: issue-triage assigned nightcrew-work-5/);
  const assignmentsAfter = log.match(/assigned nightcrew-work/g).length;
  assert.equal(assignmentsAfter, assignmentsBefore + 2);
});
