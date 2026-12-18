import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * File-backed Todo store with lazy initialization and serialized atomic writes.
 */
export class TodoStore {
  /**
   * @param {string} filePath Path to the JSON file used for persistence.
   */
  constructor(filePath) {
    this.filePath = filePath;
    this._todos = null;
    this._initPromise = null;
    this._writeChain = Promise.resolve();
  }

  async _ensureLoaded() {
    if (this._todos !== null) return;
    if (!this._initPromise) {
      this._initPromise = (async () => {
        try {
          const raw = await readFile(this.filePath, "utf8");
          const parsed = JSON.parse(raw);
          if (!Array.isArray(parsed)) {
            throw new Error(`Expected JSON array in ${this.filePath}`);
          }
          this._todos = parsed;
        } catch (err) {
          if (err && err.code === "ENOENT") {
            this._todos = [];
          } else {
            this._initPromise = null;
            throw err;
          }
        }
      })();
    }
    await this._initPromise;
  }

  _enqueue(task) {
    const run = this._writeChain.then(task, task);
    this._writeChain = run.catch(() => {});
    return run;
  }

  async _writeSnapshot(snapshot) {
    const dir = path.dirname(this.filePath);
    const tmpFile = `${this.filePath}.${process.pid}.${randomUUID()}.tmp`;
    const payload = JSON.stringify(snapshot, null, 2) + "\n";

    await mkdir(dir, { recursive: true });
    try {
      await writeFile(tmpFile, payload, "utf8");
      await rename(tmpFile, this.filePath);
    } catch (err) {
      await unlink(tmpFile).catch(() => {});
      throw err;
    }
  }

  async list() {
    await this._ensureLoaded();
    return this._todos.map((todo) => ({ ...todo }));
  }

  create({ title, completed = false }) {
    return this._enqueue(async () => {
      await this._ensureLoaded();
      const todo = {
        id: randomUUID(),
        title,
        completed,
        createdAt: new Date().toISOString(),
      };
      const next = [...this._todos, todo];
      await this._writeSnapshot(next);
      this._todos = next;
      return { ...todo };
    });
  }

  delete(id) {
    return this._enqueue(async () => {
      await this._ensureLoaded();
      const index = this._todos.findIndex((todo) => todo.id === id);
      if (index === -1) {
        return false;
      }
      const next = [
        ...this._todos.slice(0, index),
        ...this._todos.slice(index + 1),
      ];
      await this._writeSnapshot(next);
      this._todos = next;
      return true;
    });
  }
}
