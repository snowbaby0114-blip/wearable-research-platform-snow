# Part 3 — Debugging & Investigation

## Issue A — Sensor Data Missing or Duplicated After Sync

**Likely root causes**

- Missing samples: BLE disconnects mid-transfer and the mobile app doesn't resume from where it
  left off (restarts from "now" instead of the last un-acked reading); ring-side circular buffer
  overwrites unsynced samples before the phone reconnects; a batch is rejected by the API
  (validation error, sensor-not-enabled) and the client silently drops it instead of surfacing the
  failure.
- Duplicated samples: mobile app retries a batch after a timeout, but the first attempt actually
  succeeded server-side (ack lost, not the write) — if `batch_id` isn't stable across retries, or
  the server doesn't actually enforce the idempotency check, the same readings get inserted twice.
  Clock resets on the ring (e.g. after a firmware crash/reboot) can also produce two different
  `batch_id`s covering overlapping timestamp ranges, which looks like a dedupe failure but is
  actually a key-generation problem upstream.

**Debugging process**

1. Reproduce the shape of the problem first: pull the raw readings for one affected session and
   look for gaps (missing) or exact/near-exact duplicate `(timestamp, sensor_type, values)` rows
   (duplicated). This tells you which failure mode you're actually chasing before guessing.
2. Check `batches` records against `readings` counts — does `batch.reading_count` match the actual
   number of rows for that `batch_id`? A mismatch points at a partial-write bug in the ingestion
   transaction, not a client problem.
3. Correlate by `batch_id` and timestamp range across layers: does the mobile app's local sync log
   show it sent this batch (and how many times)? Does the API access log show it was received
   more than once, and what did the server respond each time? If the client shows one send but the
   server has two rows, the bug is server-side; if the client shows two sends, the bug is
   client-side retry logic.
4. Check for clock issues: compare device timestamp ranges against `received_at` — large or
   inconsistent skew across a session suggests the ring's clock isn't reliable, which would also
   explain "duplicates" that are really just overlapping-but-distinct windows.
5. Check whether the dashboard's "missing" is real or a display/query artifact — a query that
   filters by `enabled_sensors` at read time rather than storing what was actually enabled when
   ingested can make legitimately-ingested data disappear from view without any data actually
   being lost.

**Tools**

- Structured request logs (correlate by `batch_id`) with a trace/request ID threaded from mobile
  app → API → DB write.
- DB queries: `GROUP BY batch_id, sensor_type` counts, duplicate-detection queries on
  `(session_id, sensor_type, timestamp, values)`.
- Mobile-side local sync log (even a simple persisted log of "attempted batch X at time Y, got
  response Z") — without this, client-vs-server attribution is guesswork.

**Design changes to consider**

- Make idempotency enforcement server-side and non-negotiable (already the design here) — never
  trust the client to not double-send.
- Add a per-device monotonic sequence number from firmware if at all possible; it's a far more
  robust dedupe key than a client-generated UUID, since it's tied to the actual data rather than
  the network call.
- Make the mobile app log every batch attempt and response locally and expose it in a debug view —
  "what did we try to send and what did the server say" needs to be answerable without
  reproducing the bug live.
- Reject-and-surface instead of reject-and-drop: if the API rejects a batch, the client must
  persist that failure state and retry/alert rather than discard the local buffer.

## Issue B — Dashboard and Export Performance Degrades With Larger Studies

**Likely bottlenecks**

- Unbounded queries: dashboard and export endpoints likely `SELECT *` all readings for a
  session/study with no pagination, no streaming, and no time-bounding — 7 days × 50 participants
  × multiple sensors at reasonable sample rates is easily tens of millions of rows. Loading the
  whole result set into memory (as JSON, then again as CSV text) doubles/triples memory pressure
  and is a classic source of request timeouts.
- Missing or wrong indexes: if reads aren't indexed on `(session_id, sensor_type, timestamp)` (or
  study-level aggregates aren't indexed at all), every dashboard load does a large sequential
  scan.
- Synchronous export on the request thread: if export generation happens inline in the HTTP
  request handler, it blocks a worker/connection for the entire generation time and is exactly why
  requests fail outright (timeout) rather than just being slow.
- Dashboard computing aggregates (e.g. "readings per day," "coverage per participant") on every
  page load instead of from precomputed/cached summaries.

**Immediate actions**

- Add pagination/time-windowing to the readings endpoint (`?since=&until=&limit=`) so the
  dashboard never has to pull an entire study's data to render a summary view.
- Move export generation off the request path into a background job; the endpoint enqueues the
  job and returns a job ID / polling URL (or a webhook), the actual file gets generated by a
  worker and streamed to storage, and the client downloads it once ready. This alone fixes the
  "export requests fail" symptom, since generation time no longer has an HTTP timeout attached.
- Add the obvious composite index on readings if it's missing, and check `EXPLAIN ANALYZE` on the
  slow queries before guessing further.
- Stream CSV generation (row by row) instead of building the full string in memory.

**Longer-term changes**

- Precompute per-session/per-study summary rows (count, date range, last-sync) updated
  incrementally on ingestion, so the dashboard reads a small summary table instead of aggregating
  raw readings live.
- Partition the readings table by time; old, closed-study data can move to cheaper/slower storage
  without affecting active-study query performance.
- Consider a read replica for dashboard/export queries so they never contend with live ingestion
  writes.
- Revisit raw storage shape for high-volume sensors (IMU especially) — a columnar/time-series
  store or downsampled rollups for dashboard display (full resolution only in the raw export) may
  be worth it once volumes like this are the norm rather than the exception.

## Issue C — Signup or Onboarding Flow Breaks After an Update

**Likely root causes**

- A frontend deploy shipped a breaking change to a form/validation step (field renamed/required
  that the backend doesn't expect, or vice versa) without a corresponding contract test between
  the two.
- A third-party dependency on the signup path (analytics script, CMS plugin update on the
  WordPress side, payment/consent widget) started failing or loading slowly, blocking page
  render or the submit handler.
- A backend API change (validation rules, required fields, auth flow) shipped without keeping the
  old contract compatible for a client still on a cached/older frontend bundle.
- CDN/cache invalidation issue after deploy serving a stale mix of HTML and JS (mismatched
  bundle versions) — well-known cause of both "broken forms" and "slower page loads" appearing
  together.

**Debugging process**

1. Correlate the conversion drop and the slow-load metric to the deploy timestamp precisely — if
   they start at the same minute as the release, that's strong evidence it's the update, not
   coincidental external factors (traffic spike, unrelated outage).
2. Reproduce the flow manually in a browser with devtools open: network tab for failed/slow
   requests, console for JS errors, and check whether the failure is client-side (JS exception
   stopping form submission) or server-side (API returning an error the UI swallows silently).
3. Check error-tracking/logging (e.g. Sentry-equivalent) for a spike in errors starting at deploy
   time — this is usually faster than manual repro if it's already wired up, and a strong argument
   for making sure it *is* wired up before this happens again.
4. Diff the actual deployed change (git diff between the last known-good release and this one) —
   scope the investigation to what changed, not the whole flow.
5. Check whether the issue is universal or segmented (browser, device, region, A/B cohort) — a
   partial failure often points at a specific dependency (e.g. a payment/consent widget that only
   loads for certain locales) rather than a wholesale break.

**Tools**

- Real User Monitoring / error tracking (Sentry or equivalent) tied to release/deploy markers.
- Uptime/synthetic checks on the signup flow specifically (not just "site is up") so a broken
  form is caught by a bot before a real user reports it.
- Browser devtools + a staging environment that mirrors production config closely enough to
  reproduce reliably.
- Analytics funnel breakdown (step-by-step drop-off) to localize exactly where in the flow users
  are getting stuck.

**Design, testing, monitoring, and release-process changes**

- Contract tests between frontend and backend for the signup/onboarding endpoints specifically —
  this flow is revenue/pipeline-critical and deserves tighter coverage than "we'll notice if it
  breaks."
- Feature-flag or canary the release (small % of traffic first) so a regression like this affects
  a fraction of users for a few minutes, not everyone until it's noticed and rolled back.
- Automated smoke test for the signup flow that runs post-deploy, before the release is considered
  complete — fail the deploy (or auto-rollback) if it doesn't pass.
- Alerting on conversion-rate and page-load-time thresholds tied to deploy markers, not just raw
  error rates — a "form now redirects to nowhere" bug may not throw a single exception anywhere.
- Keep API changes backward-compatible for at least one release cycle (additive fields, versioned
  breaking changes) so frontend/backend deploys don't have to be perfectly synchronized.
