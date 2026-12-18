import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { createServer } from "../src/app.js";
import { TodoStore } from "../src/store.js";

async function startTestServer(dataFile) {
  const store = new TodoStore(dataFile);
  const server = createServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  return {
    baseUrl,
    close: () => new Promise((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))),
  };
}

describe("Todo List API", () => {
  let tmpDir;
  let dataFile;
  let app;

  beforeEach(async () => {
    tmpDir = await mkdtemp(path.join(os.tmpdir(), "todo-api-test-"));
    dataFile = path.join(tmpDir, "todos.json");
    app = await startTestServer(dataFile);
  });

  afterEach(async () => {
    await app.close();
    await rm(tmpDir, { recursive: true, force: true });
  });

  it("GET /todos returns an empty array initially", async () => {
    const res = await fetch(`${app.baseUrl}/todos`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /application\/json/);
    assert.deepEqual(await res.json(), []);
  });

  it("POST /todos creates a todo and returns 201 with Location header", async () => {
    const res = await fetch(`${app.baseUrl}/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "  Buy groceries  " }),
    });

    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(typeof created.id, "string");
    assert.ok(created.id.length > 0);
    assert.equal(created.title, "Buy groceries");
    assert.equal(created.completed, false);
    assert.ok(!Number.isNaN(Date.parse(created.createdAt)));
    assert.equal(res.headers.get("location"), `/todos/${created.id}`);

    const listRes = await fetch(`${app.baseUrl}/todos`);
    assert.deepEqual(await listRes.json(), [created]);
  });

  it("POST /todos accepts an explicit boolean completed field", async () => {
    const res = await fetch(`${app.baseUrl}/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: "Done task", completed: true }),
    });

    assert.equal(res.status, 201);
    const created = await res.json();
    assert.equal(created.completed, true);
  });

  it("POST /todos validates payloads and rejects invalid JSON", async () => {
    const cases = [
      { body: "", label: "empty body" },
      { body: "{not json", label: "malformed JSON" },
      { body: JSON.stringify(["a"]), label: "JSON array" },
      { body: JSON.stringify({}), label: "missing title" },
      { body: JSON.stringify({ title: "   " }), label: "blank title" },
      { body: JSON.stringify({ title: 123 }), label: "non-string title" },
      {
        body: JSON.stringify({ title: "Valid", completed: "yes" }),
        label: "non-boolean completed",
      },
    ];

    for (const { body, label } of cases) {
      const res = await fetch(`${app.baseUrl}/todos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      assert.equal(res.status, 400, `Expected 400 for ${label}`);
      const payload = await res.json();
      assert.equal(typeof payload.error, "string");
    }
  });

  it("POST /todos rejects bodies larger than 1 MiB with 413", async () => {
    const oversized = JSON.stringify({ title: "a".repeat(1024 * 1024 + 10) });
    const res = await fetch(`${app.baseUrl}/todos`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: oversized,
    });
    assert.equal(res.status, 413);
  });

  it("DELETE /todos/:id deletes only the matching todo and returns 204", async () => {
    const createTodo = async (title) => {
      const res = await fetch(`${app.baseUrl}/todos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title }),
      });
      return res.json();
    };

    const first = await createTodo("First");
    const second = await createTodo("Second");

    const delRes = await fetch(`${app.baseUrl}/todos/${first.id}`, {
      method: "DELETE",
    });
    assert.equal(delRes.status, 204);
    assert.equal(await delRes.text(), "");

    const listRes = await fetch(`${app.baseUrl}/todos`);
    assert.deepEqual(await listRes.json(), [second]);

    const delAgain = await fetch(`${app.baseUrl}/todos/${first.id}`, {
      method: "DELETE",
    });
    assert.equal(delAgain.status, 404);
  });

  it("DELETE /todos/:id returns 404 for unknown id", async () => {
    const res = await fetch(`${app.baseUrl}/todos/does-not-exist`, {
      method: "DELETE",
    });
    assert.equal(res.status, 404);
    const payload = await res.json();
    assert.equal(payload.error, "Todo not found");
  });

  it("persists todos across server restarts and handles concurrent writes", async () => {
    const created = await Promise.all(
      ["One", "Two", "Three", "Four", "Five"].map((title) =>
        fetch(`${app.baseUrl}/todos`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title }),
        }).then((r) => r.json())
      )
    );

    assert.equal(created.length, 5);
    await app.close();

    app = await startTestServer(dataFile);
    const listRes = await fetch(`${app.baseUrl}/todos`);
    const items = await listRes.json();
    assert.equal(items.length, 5);
    assert.deepEqual(
      items.map((t) => t.title).sort(),
      ["Five", "Four", "One", "Three", "Two"]
    );
  });

  it("returns 405 with Allow header for unsupported methods and 404 for unknown routes", async () => {
    const methodOnCollection = await fetch(`${app.baseUrl}/todos`, {
      method: "PUT",
    });
    assert.equal(methodOnCollection.status, 405);
    assert.equal(methodOnCollection.headers.get("allow"), "GET, POST");

    const methodOnItem = await fetch(`${app.baseUrl}/todos/123`, {
      method: "GET",
    });
    assert.equal(methodOnItem.status, 405);
    assert.equal(methodOnItem.headers.get("allow"), "DELETE");

    const unknownRoute = await fetch(`${app.baseUrl}/unknown`);
    assert.equal(unknownRoute.status, 404);

    const badEncoding = await fetch(`${app.baseUrl}/todos/%E0%A4%A`, {
      method: "DELETE",
    });
    assert.equal(badEncoding.status, 400);
  });
});
