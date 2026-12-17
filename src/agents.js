/**
 * The night crew: three small agents with clear hand-offs.
 *
 * 1. Triage agent      - labels new issues and spots duplicates.
 * 2. Dependency agent  - flags outdated packages and grades the risk.
 * 3. Report agent      - writes the honest morning report (see report.js).
 *
 * The agents are deliberately deterministic and offline-friendly: the same
 * input always produces the same decision, so a restarted run can prove it
 * did not redo or contradict finished work. An LLM can be plugged in behind
 * the same interfaces later; the checkpoint/log contract stays identical.
 */

const LABEL_RULES = [
  { label: "bug", keywords: ["crash", "error", "broken", "fails", "exception", "bug"] },
  { label: "security", keywords: ["security", "vulnerability", "cve", "xss", "injection", "auth bypass"] },
  { label: "performance", keywords: ["slow", "timeout", "latency", "memory leak", "performance"] },
  { label: "docs", keywords: ["docs", "documentation", "readme", "typo", "example"] },
  { label: "enhancement", keywords: ["feature", "request", "support for", "add", "wish"] },
];

function tokens(text) {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .filter((word) => word.length > 2)
      // Crude stemming so "crashes" and "crash" count as the same word.
      .map((word) => word.replace(/(es|s)$/, "")),
  );
}

function similarity(a, b) {
  const left = tokens(a);
  const right = tokens(b);
  if (left.size === 0 || right.size === 0) return 0;
  let shared = 0;
  for (const word of left) {
    if (right.has(word)) shared += 1;
  }
  return shared / Math.max(left.size, right.size);
}

export function triageIssues(issues) {
  const decisions = [];
  for (const issue of issues) {
    const haystack = `${issue.title} ${issue.body ?? ""}`.toLowerCase();
    const labels = LABEL_RULES.filter((rule) =>
      rule.keywords.some((keyword) => haystack.includes(keyword)),
    ).map((rule) => rule.label);

    let duplicateOf = null;
    let bestScore = 0;
    for (const other of issues) {
      if (other.id === issue.id || other.id > issue.id) continue;
      const score = similarity(issue.title, other.title);
      if (score > bestScore) {
        bestScore = score;
        duplicateOf = other.id;
      }
    }
    if (bestScore < 0.6) duplicateOf = null;

    decisions.push({
      issueId: issue.id,
      labels: labels.length > 0 ? labels : ["needs-triage"],
      duplicateOf,
      priority: labels.includes("security")
        ? "high"
        : labels.includes("bug")
          ? "medium"
          : "low",
    });
  }
  return decisions;
}

function parseVersion(version) {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version).replace(/^[\^~>=<\s]+/, ""));
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function classifyUpdate(current, latest) {
  const from = parseVersion(current);
  const to = parseVersion(latest);
  if (!from || !to) return "unknown";
  if (to[0] !== from[0]) return "major";
  if (to[1] !== from[1]) return "minor";
  if (to[2] !== from[2]) return "patch";
  return "current";
}

export function watchDependencies(packages) {
  return packages.map((pkg) => {
    const kind = classifyUpdate(pkg.current, pkg.latest);
    return {
      name: pkg.name,
      current: pkg.current,
      latest: pkg.latest,
      kind,
      // The crew never merges on its own: patch/minor updates are proposed,
      // major updates always wait for a human in the morning.
      action:
        kind === "current"
          ? "none"
          : kind === "major" || kind === "unknown"
            ? "needs-human"
            : "propose-update",
    };
  });
}
