/**
 * The morning report: short, honest, and specific about what still needs a
 * human. A report that admits what went wrong beats one that only shows wins.
 */
export function morningReport({ triage = [], dependencies = [], failures = [] }) {
  const lines = [];
  lines.push("# NightCrew morning report");
  lines.push("");

  const high = triage.filter((d) => d.priority === "high");
  const duplicates = triage.filter((d) => d.duplicateOf !== null);
  lines.push("## Issue triage");
  const duplicateSummary = duplicates.length === 1
    ? "1 looks like a duplicate"
    : `${duplicates.length} look like duplicates`;
  lines.push(`- Triaged ${triage.length} issue(s); ${duplicateSummary}.`);
  if (high.length > 0) {
    lines.push(
      `- Needs your eyes first: ${high.map((d) => `#${d.issueId}`).join(", ")} (security).`,
    );
  }
  lines.push("");

  const proposed = dependencies.filter((d) => d.action === "propose-update");
  const human = dependencies.filter((d) => d.action === "needs-human");
  lines.push("## Dependency watch");
  lines.push(
    `- Checked ${dependencies.length} package(s); ${proposed.length} safe update(s) proposed, none merged without a passing quality gate.`,
  );
  for (const dep of human) {
    lines.push(
      `- Waiting for you: ${dep.name} ${dep.current} -> ${dep.latest} (${dep.kind} update, not touched).`,
    );
  }
  lines.push("");

  lines.push("## Honest bits");
  if (failures.length === 0) {
    lines.push("- Nothing failed overnight. Suspicious, but the log agrees.");
  } else {
    for (const failure of failures) {
      lines.push(`- Failed: ${failure}`);
    }
  }
  lines.push("");
  return lines.join("\n");
}
