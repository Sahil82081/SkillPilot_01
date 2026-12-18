import http from "node:http";

const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    ...extraHeaders,
  });
  res.end(body);
}

function sendEmpty(res, statusCode, extraHeaders = {}) {
  res.writeHead(statusCode, extraHeaders);
  res.end();
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let totalBytes = 0;
    let settled = false;

    req.on("data", (chunk) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        const err = new Error("Request body too large");
        err.statusCode = 413;
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });

    req.on("end", () => {
      if (settled) return;
      settled = true;
      if (totalBytes === 0) {
        const err = new Error("Request body must be valid JSON");
        err.statusCode = 400;
        reject(err);
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        resolve(parsed);
      } catch {
        const err = new Error("Invalid JSON body");
        err.statusCode = 400;
        reject(err);
      }
    });

    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

function validateCreateTodoPayload(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Request body must be a JSON object" };
  }

  if (typeof body.title !== "string" || body.title.trim().length === 0) {
    return { error: "Field 'title' must be a non-empty string" };
  }

  if (body.completed !== undefined && typeof body.completed !== "boolean") {
    return { error: "Field 'completed' must be a boolean" };
  }

  return {
    value: {
      title: body.title.trim(),
      completed: body.completed ?? false,
    },
  };
}

/**
 * Create an HTTP server wired to the given TodoStore.
 *
 * Endpoints:
 *   GET    /todos
 *   POST   /todos
 *   DELETE /todos/:id
 */
export function createServer(store) {
  return http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://localhost");
      const pathname = url.pathname;

      if (pathname === "/todos") {
        if (method === "GET") {
          const todos = await store.list();
          sendJson(res, 200, todos);
          return;
        }

        if (method === "POST") {
          const body = await readJsonBody(req);
          const validation = validateCreateTodoPayload(body);
          if (validation.error) {
            sendJson(res, 400, { error: validation.error });
            return;
          }
          const created = await store.create(validation.value);
          sendJson(res, 201, created, {
            Location: `/todos/${encodeURIComponent(created.id)}`,
          });
          return;
        }

        sendJson(
          res,
          405,
          { error: `Method ${method} not allowed on /todos` },
          { Allow: "GET, POST" }
        );
        return;
      }

      const itemMatch = pathname.match(/^\/todos\/([^/]+)$/);
      if (itemMatch) {
        let id;
        try {
          id = decodeURIComponent(itemMatch[1]);
        } catch {
          sendJson(res, 400, { error: "Invalid todo ID encoding" });
          return;
        }

        if (method === "DELETE") {
          const deleted = await store.delete(id);
          if (!deleted) {
            sendJson(res, 404, { error: "Todo not found" });
            return;
          }
          sendEmpty(res, 204);
          return;
        }

        sendJson(
          res,
          405,
          { error: `Method ${method} not allowed on /todos/:id` },
          { Allow: "DELETE" }
        );
        return;
      }

      sendJson(res, 404, { error: "Route not found" });
    } catch (err) {
      if (err && typeof err.statusCode === "number") {
        sendJson(res, err.statusCode, { error: err.message });
        return;
      }
      console.error("Unhandled server error:", err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: "Internal server error" });
      } else {
        res.end();
      }
    }
  });
}
