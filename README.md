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

## Crash-safe by design

Every step is checkpointed to disk with an atomic write
(`.nightcrew/state.json`). Kill the process mid-shift and start it again:
finished steps are loaded and skipped, so the crew carries on from where it
stopped instead of starting over or repeating work. That is the
pull-the-plug test, and it is covered by the test suite.

## Run it

```bash
npm test          # checkpoint resume, triage, dependency grading, report
npm run once      # one cycle, right now
npm start         # real night shift: a cycle every 30 min, 6+ hours, logged
npm run report    # print the latest morning report
```

Demo knobs: `NIGHTCREW_CYCLES` and `NIGHTCREW_INTERVAL_MS` shorten the shift
for recordings. The timestamped run log lands in `runs/night-shift.log`.

## Status

- [x] Core crew: triage, dependency watch, morning report
- [x] Crash-safe checkpointing + resume (pull-the-plug)
- [x] Tests green
- [ ] Omega wiring (`@future-agi/omega-*`) as the agent runtime
- [ ] Tirion build session recorded for the demo video
- [ ] SonarQube Cloud project connected, quality gate green on main
- [ ] 6-hour unattended run log
- [ ] 3-minute demo video + feedback form + submission

## License

MIT
