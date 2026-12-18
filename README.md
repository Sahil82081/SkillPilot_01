# Todo List Backend

Minimal zero-dependency Node.js REST API implementing:

- `GET /todos` — list all todos
- `POST /todos` — create a todo
- `DELETE /todos/:id` — delete a todo by ID

Data is persisted to a JSON file (`data/todos.json` by default) with serialized atomic writes.

## Requirements

- Node.js >= 20

## Usage

Start the server:

```bash
npm start
```

Run in watch mode during development:

```bash
npm run dev
```

Run the test suite:

```bash
npm test
```

### Environment Variables

| Variable    | Default           | Description                      |
| ----------- | ----------------- | -------------------------------- |
| `PORT`      | `3000`            | Port to listen on                |
| `HOST`      | `127.0.0.1`       | Interface to bind to             |
| `DATA_FILE` | `data/todos.json` | Path to the JSON persistence file |

## API Reference

### `GET /todos`

Returns `200 OK` with a JSON array of todo items:

```json
[
  {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "title": "Buy groceries",
    "completed": false,
    "createdAt": "2026-12-18T17:51:29.000Z"
  }
]
```

### `POST /todos`

Request body:

```json
{
  "title": "Buy groceries",
  "completed": false
}
```

- `title` (required): non-empty string (trimmed before saving).
- `completed` (optional): boolean, defaults to `false`.

Responses:

- `201 Created` — created todo JSON and `Location: /todos/:id` header.
- `400 Bad Request` — invalid JSON or failed field validation.
- `413 Payload Too Large` — request body exceeds 1 MiB.

### `DELETE /todos/:id`

Responses:

- `204 No Content` — todo deleted.
- `404 Not Found` — no todo with the given ID.

### Examples (PowerShell)

```powershell
# List todos
Invoke-RestMethod http://127.0.0.1:3000/todos

# Create a todo
$todo = Invoke-RestMethod -Method Post http://127.0.0.1:3000/todos `
  -ContentType "application/json" `
  -Body '{"title":"Buy groceries"}'

# Delete the todo
Invoke-RestMethod -Method Delete "http://127.0.0.1:3000/todos/$($todo.id)"
```
