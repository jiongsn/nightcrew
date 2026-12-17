import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CheckpointStore } from "./checkpoint.js";
import { triageIssues, watchDependencies } from "./agents.js";
import { morningReport } from "./report.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const statePath = join(root, ".nightcrew", "state.json");
const runsDir = join(root, "runs");

function stamp() {
  return new Date().toISOString();
}

async function log(line) {
  const entry = `[${stamp()}] ${line}`;
  console.log(entry);
  await mkdir(runsDir, { recursive: true });
  await appendFile(join(runsDir, "night-shift.log"), `${entry}\n`, "utf8");
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

/**
 * One night shift, as checkpointed steps. Kill the process at any point and
 * start it again: finished steps are loaded from the checkpoint and skipped,
 * so the crew carries on from where it stopped instead of starting over.
 */
export async function runShift({ cycles = 1, intervalMs = 0 } = {}) {
  const store = new CheckpointStore(statePath);
  await store.load();
  await log("NightCrew clocking in.");

  for (let cycle = 1; cycle <= cycles; cycle += 1) {
    const triageId = `cycle-${cycle}:triage`;
    if (store.isDone(triageId)) {
      await log(`Cycle ${cycle}: triage already done before restart, skipping.`);
    } else {
      const issues = await readJson(join(root, "fixtures", "issues.json"));
      const decisions = triageIssues(issues);
      await store.complete(triageId, decisions);
      await log(`Cycle ${cycle}: triaged ${decisions.length} issue(s).`);
    }

    const depsId = `cycle-${cycle}:dependencies`;
    if (store.isDone(depsId)) {
      await log(`Cycle ${cycle}: dependency watch already done before restart, skipping.`);
    } else {
      const packages = await readJson(join(root, "fixtures", "dependencies.json"));
      const watched = watchDependencies(packages);
      await store.complete(depsId, watched);
      await log(`Cycle ${cycle}: checked ${watched.length} package(s).`);
    }

    if (intervalMs > 0 && cycle < cycles) {
      await log(`Cycle ${cycle}: heartbeat ok, next cycle in ${intervalMs}ms.`);
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
  }

  const report = morningReport({
    triage: store.result(`cycle-${cycles}:triage`) ?? [],
    dependencies: store.result(`cycle-${cycles}:dependencies`) ?? [],
  });
  await mkdir(runsDir, { recursive: true });
  await writeFile(join(runsDir, "morning-report.md"), report, "utf8");
  await log("Morning report written to runs/morning-report.md. Clocking out.");
  return report;
}

const args = process.argv.slice(2);
if (args[0] === "report") {
  const store = new CheckpointStore(statePath);
  const state = await store.load();
  const cycles = Object.keys(state.results)
    .filter((key) => key.endsWith(":triage"))
    .map((key) => Number(key.split("-")[1].split(":")[0]));
  const last = cycles.length > 0 ? Math.max(...cycles) : 1;
  console.log(
    morningReport({
      triage: store.result(`cycle-${last}:triage`) ?? [],
      dependencies: store.result(`cycle-${last}:dependencies`) ?? [],
    }),
  );
} else if (args[0] === "omega") {
  // Same shift, run as Omega agent processes in a governed society
  // (src/omega-crew.js). --once does a single cycle for demos.
  const { runOmegaShift } = await import("./omega-crew.js");
  if (args.includes("--once")) {
    await runOmegaShift({ cycles: 1 });
  } else {
    const cycles = Number(process.env.NIGHTCREW_CYCLES ?? 13);
    const intervalMs = Number(process.env.NIGHTCREW_INTERVAL_MS ?? 30 * 60 * 1000);
    await runOmegaShift({ cycles, intervalMs });
  }
} else if (args.includes("--once")) {
  await runShift({ cycles: 1 });
} else {
  // Real night shift: one cycle every 30 minutes for 6+ hours, with a
  // timestamped log the whole way. Override with NIGHTCREW_CYCLES /
  // NIGHTCREW_INTERVAL_MS for demos.
  const cycles = Number(process.env.NIGHTCREW_CYCLES ?? 13);
  const intervalMs = Number(process.env.NIGHTCREW_INTERVAL_MS ?? 30 * 60 * 1000);
  await runShift({ cycles, intervalMs });
}
