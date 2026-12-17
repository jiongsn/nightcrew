import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Crash-safe checkpoint store.
 *
 * State is written atomically (write to a temp file, then rename), so a
 * process killed mid-write never leaves a half-written state file behind.
 * Completed step ids are remembered, which makes every step idempotent:
 * after a restart, finished work is skipped instead of repeated.
 */
export class CheckpointStore {
  #path;
  #state;

  constructor(path) {
    this.#path = path;
    this.#state = { completedSteps: [], results: {}, startedAt: null };
  }

  async load() {
    try {
      const raw = await readFile(this.#path, "utf8");
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.completedSteps) && parsed.results) {
        this.#state = parsed;
      }
    } catch {
      // No checkpoint yet (or unreadable): start fresh.
    }
    if (!this.#state.startedAt) {
      this.#state.startedAt = new Date().toISOString();
    }
    return this.#state;
  }

  isDone(stepId) {
    return this.#state.completedSteps.includes(stepId);
  }

  result(stepId) {
    return this.#state.results[stepId];
  }

  async complete(stepId, result) {
    if (!this.isDone(stepId)) {
      this.#state.completedSteps.push(stepId);
    }
    this.#state.results[stepId] = result;
    await this.#persist();
  }

  snapshot() {
    return structuredClone(this.#state);
  }

  async #persist() {
    await mkdir(dirname(this.#path), { recursive: true });
    const tmp = `${this.#path}.tmp`;
    await writeFile(tmp, JSON.stringify(this.#state, null, 2), "utf8");
    await rename(tmp, this.#path);
  }
}
