# Wearable Research Platform — Technical Assessment

Written responses for Part 1 (System Architecture) and Part 3 (Debugging & Investigation) are in
[`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) and [`docs/DEBUGGING.md`](docs/DEBUGGING.md). This
README covers Part 2, the coding exercise.

## Stack choice

**Backend**: Node.js + TypeScript + Express. The JD calls out Node/TS specifically and strong
TS skills, so this exercise leans there rather than Python, to demonstrate that directly. Express
was picked over a heavier framework (Nest, etc.) because the scope here — four endpoints, one
domain — doesn't need DI containers or module scaffolding; a senior engineer's job is matching
tool weight to problem size, not reaching for the biggest hammer available.

**Validation**: [zod](https://zod.dev) — schema validation with static type inference, so the
validated shape and the TypeScript type are the same source of truth instead of two things that
can drift apart.

**Storage**: in-memory (`Map`/array-backed), explicitly allowed by the assessment brief. I
initially built this against SQLite (first `better-sqlite3`, then Node's built-in `node:sqlite`)
but hit two environment-specific walls worth naming rather than hiding: `better-sqlite3` needs a
native build toolchain (Visual Studio Build Tools) not present on this machine, and Node's
built-in `node:sqlite` currently has an unresolved compatibility bug with Vite/Vitest's module
resolution (an experimental Node core module not yet in vite-node's builtin allowlist) that broke
the test runner. Rather than spend assessment time patching tooling internals, I moved to the
in-memory store the brief already sanctions, and isolated it behind a `Repository` class
(`src/lib/repository.ts`) — routes never touch storage directly, so swapping in Postgres later is
a contained change to one file, not a rewrite. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
for why Postgres is the right call for actual production use.

**Tests**: [vitest](https://vitest.dev) + [supertest](https://github.com/ladjs/supertest) — HTTP-level
integration tests against the real Express app, no mocking of internals.

## Running it

Requires Node.js 18+.

```bash
npm install
npm run dev       # http://localhost:3000, auto-reload via tsx
```

```bash
npm run build && npm start   # compiled build
```

```bash
npm test          # run the automated test suite (22 tests)
```

Example requests (copy/paste `curl`, or open in the VS Code / JetBrains HTTP client) are in
[`examples/requests.http`](examples/requests.http).

## API shape

| Method | Path                                     | Purpose                                   |
|--------|-------------------------------------------|--------------------------------------------|
| POST   | `/devices`                                 | Register a device                          |
| GET    | `/devices/:deviceId`                       | Fetch a device                             |
| POST   | `/sessions`                                 | Create a study session                     |
| GET    | `/sessions/:sessionId`                     | Fetch a session                            |
| POST   | `/sync/batches`                             | Ingest a batch of sensor readings          |
| GET    | `/sessions/:sessionId/readings`            | Retrieve readings (JSON, optional `?sensor_type=`) |
| GET    | `/sessions/:sessionId/export`              | Export readings as CSV                     |

All error responses share a shape: `{ "code": "SOME_CODE", "message": "...", "details"?: ... }`,
with a matching HTTP status (404 not found, 400 business-rule rejection, 422 malformed payload,
409 conflicting batch id).

### Sample: registering a device

```bash
curl -X POST http://localhost:3000/devices \
  -H "Content-Type: application/json" \
  -d '{
    "id": "ring-0001",
    "firmwareVersion": "1.3.0",
    "hardwareRevision": "rev-c",
    "supportedSensors": ["imu", "ppg", "temperature"]
  }'
```

### Sample: ingesting a batch

```bash
curl -X POST http://localhost:3000/sync/batches \
  -H "Content-Type: application/json" \
  -d '{
    "batchId": "batch-xyz-1",
    "deviceId": "ring-0001",
    "sessionId": "ses-demo-1",
    "readings": [
      { "timestamp": "2026-01-01T12:00:00Z", "sensorType": "imu", "values": { "x": 0.01, "y": 0.02, "z": 0.98 } },
      { "timestamp": "2026-01-01T12:00:01Z", "sensorType": "ppg", "values": { "bpm": 63 }, "qualityFlag": "good" }
    ]
  }'
```

More examples (unknown device/session, disabled sensor, malformed payload, duplicate batch,
CSV export) are in [`examples/requests.http`](examples/requests.http).

## Design notes / trade-offs

- **A batch can mix sensor types.** The example reading payload in the brief includes
  `sensor_type` on each reading, not on the batch as a whole — this reflects how a real sync
  actually works (IMU + PPG + temperature flushed together in one round trip), so batches accept
  a heterogeneous `readings[]` array rather than being pinned to one sensor type each.
- **A batch is atomic.** If any reading in a batch uses a sensor type not enabled for the session,
  the whole batch is rejected (400 `SENSOR_NOT_ENABLED`) rather than partially inserted — a
  partially-applied batch is a worse failure mode than a fully-rejected one, since the client can
  unambiguously retry a full rejection.
- **Duplicate `batch_id` is a success, not an error.** Resubmitting the same `batch_id` for the
  same device/session returns `200` with `duplicate: true` and the original result, rather than
  erroring — the sync client's failure mode is "ack didn't arrive," and idempotent replay is the
  correct response to that, not a 409. A `batch_id` reused across a *different* device/session
  does return `409 BATCH_ID_CONFLICT`, since that's a real integrity problem, not a benign retry.
- **A session's `enabledSensors` must be a subset of the device's `supportedSensors`** — enforced
  at session creation (400 `SENSOR_NOT_SUPPORTED`), not deferred to ingestion time, so a
  misconfigured session is caught before any sync client tries to push data into it.
- **IDs**: device IDs and session IDs can be supplied by the caller (serial number / researcher-
  chosen session ID) or omitted, in which case the server generates one. `batch_id` is always
  caller-supplied, since it only functions as an idempotency key if the client controls it. All
  identifiers (`id`, `deviceId`, `sessionId`, `batchId`) are restricted to
  `[A-Za-z0-9_.:-]`, starting with a letter or digit (422 `INVALID_*_PAYLOAD` otherwise) — these
  are opaque tokens, not free text, and the constraint also means a crafted ID can't break the
  `Content-Disposition` filename on export or smuggle a CSV-formula prefix.
- **Registering a device/session id that already exists is a conflict, not a validation error** —
  `409 DEVICE_EXISTS` / `409 SESSION_EXISTS`, distinct from `422` (malformed payload) and from the
  idempotent-replay `200` on a duplicate `batch_id` above. Three different "this already happened"
  situations, three different, deliberately distinct responses.
- **CSV export neutralizes formula-injection payloads.** `quality_flag` is free-form text supplied
  by the device/sync client and lands directly in the export a researcher opens in Excel/Sheets.
  A value starting with `=`, `+`, `-`, `@`, or a tab is prefixed with `'` before quoting, the
  standard mitigation for CSV/spreadsheet formula injection (OWASP-listed) — otherwise a
  compromised or buggy firmware could get arbitrary formulas evaluated on a researcher's machine.
- **Readings are indexed per session** (`Map<sessionId, SensorReading[]>`), not scanned from one
  global array, so `GET /sessions/:id/readings` and `/export` cost is proportional to that
  session's own reading count, not the size of the entire dataset across all studies.

## Assumptions

- Devices, sessions, and batches are looked up by exact ID match; no fuzzy/serial-prefix lookup.
- One session has exactly one assigned device at a time; a batch's `deviceId` must match the
  session's assigned device or it's rejected (`DEVICE_SESSION_MISMATCH`) — this is the one
  cross-entity integrity rule enforced beyond what the brief listed explicitly, because without it
  a batch could silently attach itself to the wrong participant's session.
- No authentication/authorization is implemented (explicitly out of scope per the brief) — every
  endpoint is open. Production would add per-device API keys for `/sync/*` and session-based auth
  for researcher-facing endpoints, as described in `docs/ARCHITECTURE.md`.
- Timestamps are required to be ISO-8601 with an explicit offset (`Z` or `+HH:MM`); a bare
  timestamp without timezone is treated as malformed, since ambiguous device-local time is exactly
  the kind of thing that causes the sync bugs described in `docs/DEBUGGING.md` Issue A.

## Limitations / what I'd improve next

- The in-memory store means data doesn't survive a restart and there's no concurrency control
  beyond Node's single-threaded event loop — fine for this exercise, not for production (see
  Stack choice above for the Postgres migration path already designed around).
- No pagination on `GET /sessions/:id/readings` — fine at exercise scale, would need
  `?since=&until=&limit=` before this could handle a real multi-day study (see
  `docs/DEBUGGING.md` Issue B).
- CSV export builds the full string in memory rather than streaming — same scaling caveat.
- No rate limiting or payload-size enforcement beyond a flat 5MB JSON body cap.
- `GET /sessions/:sessionId/export` only supports CSV; JSON export is already available via the
  `readings` endpoint, so a dedicated `/export?format=json` was left out to stay within scope.

## AI tool use

Built with Claude (Anthropic's Claude Code), used for scaffolding boilerplate, iterating on API
design, and drafting/refining the written documentation. All architectural decisions, trade-offs,
and the debugging analysis reflect my own judgment; I reviewed and tested the generated code
directly rather than accepting it uncritically (the SQLite→in-memory pivot documented above is a
concrete example of a decision made after actually running into a real tooling limitation, not
something guessed at upfront).
