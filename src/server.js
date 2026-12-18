import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "./app.js";
import { TodoStore } from "./store.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number.parseInt(process.env.PORT ?? "3000", 10);
const HOST = process.env.HOST ?? "127.0.0.1";
const DATA_FILE =
  process.env.DATA_FILE ?? path.join(__dirname, "..", "data", "todos.json");

const store = new TodoStore(DATA_FILE);
const server = createServer(store);

server.listen(PORT, HOST, () => {
  console.log(`Todo API listening on http://${HOST}:${PORT}`);
  console.log(`Data file: ${DATA_FILE}`);
});

function shutdown(signal) {
  console.log(`Received ${signal}, shutting down...`);
  server.close((err) => {
    if (err) {
      console.error("Error closing server:", err);
      process.exitCode = 1;
    }
    process.exit();
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
