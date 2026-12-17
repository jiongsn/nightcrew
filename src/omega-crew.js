import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineHarness } from "@future-agi/omega-sdk";
import { CheckpointStore } from "./checkpoint.js";
import { triageIssues, watchDependencies } from "./agents.js";
import { morningReport } from "./report.js";

/**
 * NightCrew on Omega.
 *
 * The crew runs as two Omega agent processes inside one durable harness:
 *
 *   issue-triage      labels new issues, spots duplicates, flags security
 *   dependency-watch  grades outdated packages, parks major updates for humans
 *
 * They are admitted as a governed society ("nightcrew"): every cycle assigns
 * each agent a work item on the society scheduler, moves it
 * assigned -> in_progress -> completed with the agent's artifact as evidence,
 * and records an agent-to-agent hand-off message on the society ledger.
 * Each agent body runs through `harness.defineAgentProcess`, so Omega owns
 * the process table, the scoped memory log and the artifact store under
 * `.nightcrew/omega/`; restarting the harness on the same rootDir reattaches
 * the same roster and continues the ledger instead of starting over.
 *
 * No LLM provider is configured: the agent bodies are the deterministic
 * functions in agents.js, so the shift runs offline with no API key. (The
 * plain `agent`/`runAgent` API would need a provider; the governed-process
 * API used here does not.) Crash safety is layered: Omega persists its
 * process/society/memory state, and NightCrew's own checkpoint store
 * (`.nightcrew/state.json`, shared with the plain CLI) remembers which
 * cycle steps finished, so a killed shift resumes by skipping finished
 * steps instead of repeating them.
 */

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

export const CREW = [
  {
    role: "issue-triage",
    duty: "Label new issues, spot duplicates, flag security first",
    step: "triage",
    fixture: "issues.json",
    run: (input) => triageIssues(input),
    summarize: (decisions) =>
      `triaged ${decisions.length} issue(s), ` +
      `${decisions.filter((d) => d.priority === "high").length} high priority`,
  },
  {
    role: "dependency-watch",
    duty: "Grade outdated packages; propose safe updates, park major ones for a human",
    step: "dependencies",
    fixture: "dependencies.json",
    run: (input) => watchDependencies(input),
    summarize: (watched) =>
      `checked ${watched.length} package(s), ` +
      `${watched.filter((d) => d.action === "needs-human").length} waiting for a human`,
  },
];

function stamp() {
  return new Date().toISOString();
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error("aborted"));
      },
      { once: true },
    );
  });
}

/**
 * Run one night shift on Omega: `cycles` rounds of the two agents, waiting
 * `intervalMs` between rounds (13 cycles x 30 min = the 6+ hour shift).
 * Kill the process at any point and start it again with the same options:
 * finished steps are skipped from the checkpoint, the society roster and
 * ledger are reattached from the harness rootDir, and the log continues.
 */
export async function runOmegaShift({
  cycles = 1,
  intervalMs = 0,
  root = projectRoot,
  statePath = join(root, ".nightcrew", "state.json"),
  harnessRoot = join(root, ".nightcrew", "omega"),
  runsDir = join(root, "runs"),
  fixturesDir = join(root, "fixtures"),
  logFile = "omega-night-shift.log",
  echo = true,
} = {}) {
  const logPath = join(runsDir, logFile);
  async function log(line) {
    const entry = `[${stamp()}] ${line}`;
    if (echo) console.log(entry);
    await mkdir(runsDir, { recursive: true });
    await appendFile(logPath, `${entry}\n`, "utf8");
  }

  const store = new CheckpointStore(statePath);
  await store.load();

  const harness = await defineHarness({ name: "nightcrew", rootDir: harnessRoot }).start();
  try {
    const society = harness.defineSociety({
      name: "nightcrew",
      members: CREW.map((member) => ({
        name: member.role,
        duty: member.duty,
        // One open assignment per cycle at most; headroom covers a work item
        // left in_progress by a crash between checkpoint and completion.
        capacity: Math.max(cycles + 2, 4),
      })),
    });
    const scheduler = harness.os.society("nightcrew");
    const memberId = (role) =>
      society.roster().find((member) => member.role === role)?.process.id;

    await log(
      `NightCrew clocking in on Omega (harness root ${harnessRoot}, ` +
        `roster: ${society.roster().map((m) => m.role).join(", ")}).`,
    );

    for (let cycle = 1; cycle <= cycles; cycle += 1) {
      let ranThisCycle = false;
      for (const member of CREW) {
        const stepId = `cycle-${cycle}:${member.step}`;
        if (store.isDone(stepId)) {
          await log(
            `Cycle ${cycle}: ${member.role} already done before restart, skipping (checkpoint).`,
          );
          continue;
        }

        const { workItemId } = society.assign(
          { description: `cycle ${cycle}: ${member.duty}` },
          { memberId: memberId(member.role) },
        );
        scheduler.startAssignment(workItemId);
        await log(`Cycle ${cycle}: ${member.role} assigned ${workItemId}, starting.`);

        const input = await readJson(join(fixturesDir, member.fixture));
        const agent = harness.defineAgentProcess({
          name: member.role,
          duty: member.duty,
          societyId: "nightcrew",
          main: async (ctx) => {
            const result = member.run(input);
            const summary = member.summarize(result);
            ctx.log(summary, { cycle, workItemId });
            ctx.memory.append(
              { text: `cycle ${cycle}: ${summary}`, data: { cycle, workItemId } },
              { kind: "observe", tags: [member.role] },
            );
            const artifact = await ctx.artifacts.put(JSON.stringify(result, null, 2), {
              kind: "json",
              label: `${member.step}-cycle-${cycle}`,
            });
            return { result, summary, artifactId: artifact.id };
          },
        });
        const outcome = await agent.start();
        if (outcome.record.status !== "stopped" || !outcome.value) {
          throw new Error(
            `${member.role} cycle ${cycle} ended as ${outcome.record.status}` +
              (outcome.error ? `: ${outcome.error.message ?? outcome.error}` : ""),
          );
        }

        // Checkpoint first, then close the society work item: a crash in
        // between resumes by skipping this step, never by redoing it.
        ranThisCycle = true;
        await store.complete(stepId, outcome.value.result);
        society.complete(workItemId, { evidenceRefs: [outcome.value.artifactId] });
        await log(
          `Cycle ${cycle}: ${member.role} ${outcome.value.summary} ` +
            `(artifact ${outcome.value.artifactId.slice(0, 19)}..., checkpointed).`,
        );
      }

      // Hand-off on the durable society ledger: triage tells dependency-watch
      // what needs a human, so the exchange survives a restart. Skipped
      // cycles already handed off before the crash; do not record it twice.
      if (!ranThisCycle) {
        // Fully checkpointed cycle: no hand-off, and no interval wait either,
        // so a late restart catches up to the current cycle immediately.
        continue;
      }
      const triage = store.result(`cycle-${cycle}:triage`) ?? [];
      const high = triage.filter((d) => d.priority === "high").map((d) => `#${d.issueId}`);
      scheduler.recordMessage({
        sender: { id: memberId("issue-triage") },
        recipients: [{ id: memberId("dependency-watch") }],
        summary:
          `cycle ${cycle} hand-off: triage done` +
          (high.length > 0 ? `, security first: ${high.join(", ")}` : ", nothing urgent"),
        payload: { cycle, highPriority: high },
      });
      await log(`Cycle ${cycle}: hand-off recorded on the society ledger.`);

      if (intervalMs > 0 && cycle < cycles) {
        await log(`Cycle ${cycle}: heartbeat ok, next cycle in ${intervalMs}ms.`);
        await sleep(intervalMs);
      }
    }

    const report = morningReport({
      triage: store.result(`cycle-${cycles}:triage`) ?? [],
      dependencies: store.result(`cycle-${cycles}:dependencies`) ?? [],
    });
    await mkdir(runsDir, { recursive: true });
    await writeFile(join(runsDir, "morning-report.md"), report, "utf8");
    await log(
      `Morning report written to runs/morning-report.md ` +
        `(society ledger: ${society.ledger().length} events). Clocking out.`,
    );
    return { report, ledgerEvents: society.ledger().length };
  } finally {
    await harness.stop();
  }
}
