# NightCrew

A small crew of AI agents that takes the night shift on boring developer
chores, and leaves an honest morning report.

Built for the **Night Shift** hackathon (WeMakeDevs x Sonar x Future AGI):
build it with Tirion, run it on Omega, prove it worked unattended for 6+
hours, and pass the pull-the-plug test.

## The crew

| Agent | Night job | Hand-off |
| --- | --- | --- |
| Issue triage | Labels new issues, spots duplicates, flags security first | Decisions go into the checkpoint + morning report |
| Dependency watch | Flags outdated packages, grades patch/minor/major risk | Safe updates are *proposed*, major updates wait for a human; nothing merges without a passing SonarQube quality gate |
| Morning report | Compiles what was done, what failed, and what needs you | `runs/morning-report.md` |

## Running on Omega

`npm run omega` runs the same shift as two Omega agent processes
(`@future-agi/omega-sdk` 1.4.2) inside one durable harness
(`src/omega-crew.js`):

- `defineHarness({ name: "nightcrew", rootDir: ".nightcrew/omega" })` boots
  Omega's process table, memory log, artifact store and society ledger on
  disk; a restart on the same rootDir reattaches them.
- `harness.defineSociety` admits `issue-triage` and `dependency-watch` as a
  governed crew. Each cycle assigns each agent a work item
  (assigned -> in_progress -> completed, with the agent's JSON artifact as
  evidence) and records an agent-to-agent hand-off message on the society
  ledger.
- Each agent body runs through `harness.defineAgentProcess` with a governed
  context (`ctx.log`, `ctx.memory.append`, `ctx.artifacts.put`).

The agent bodies are deterministic and offline, so no LLM provider or API
key is needed. The timestamped log lands in `runs/omega-night-shift.log`;
`runs/omega-smoke.log` is a recorded kill-and-resume smoke run.

## Crash-safe by design

Every step is checkpointed to disk with an atomic write
(`.nightcrew/state.json`). Kill the process mid-shift and start it again:
finished steps are loaded and skipped, so the crew carries on from where it
stopped instead of starting over or repeating work. That is the
pull-the-plug test, and it is covered by the test suite. On Omega the
society roster, work-item numbering and ledger also survive the restart.

## Run it

```bash
npm test          # checkpoint resume, triage, dependency grading, report, Omega crew
npm run once      # one cycle, right now (plain runtime)
npm run omega:once  # one cycle on Omega
npm run omega     # real night shift on Omega: a cycle every 30 min, 6+ hours, logged
npm start         # same shift on the plain runtime
npm run report    # print the latest morning report
```

Demo knobs: `NIGHTCREW_CYCLES` and `NIGHTCREW_INTERVAL_MS` shorten the shift
for recordings. The timestamped run log lands in `runs/night-shift.log`.

## Status

- [x] Core crew: triage, dependency watch, morning report
- [x] Crash-safe checkpointing + resume (pull-the-plug)
- [x] Tests green
- [x] Omega wiring (`@future-agi/omega-sdk`): two agent processes in a governed society, kill-and-resume smoke run recorded in `runs/omega-smoke.log`
- [ ] Tirion build session recorded for the demo video
- [x] SonarQube Cloud connected with Automatic Analysis on (project `jiongsn_nightcrew`; first analysis: 0 issues)
- [x] 6-hour unattended Omega run completed: 14 cycles, 2026-12-17 19:03 – 2026-12-18 01:17 (CST), full log in `runs/omega-night-shift.log`, morning report in `runs/morning-report.md` (survived restarts via checkpoint resume, see the skip records in the log)
- [ ] 3-minute demo video + feedback form + submission

## License

MIT
