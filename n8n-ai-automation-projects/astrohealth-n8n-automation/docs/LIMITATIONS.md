# Limitations and Verification Boundaries

[← Back to project README](../README.md)

## What was verified, and how

| Claim | Basis |
|---|---|
| The five exports parse, every connection resolves, every node is reachable, they are inactive and contain no secrets or instance IDs | 87 offline checks (`tests/run-code-node-tests.js`) |
| Validation, error-code mapping, identity checks, fallback and request-ID logic behave as documented | The same checks run the actual Code-node text and Set/IF expressions against synthetic payloads. A deliberate break of two nodes was caught by the suite. |
| Each endpoint the workflows call exists in the backend and behaves as described | Reading `routes/api.js` and `engine_sync_worker.js`; the backend was not run |
| The files are unchanged copies of the source exports | SHA-256 checksums in `tests/SOURCE_SHA256.txt` |

## What was not verified

- Any run inside n8n: importing the files, binding credentials, activating, executing.
- Gemini behavior: whether the model follows the prompts, how often it returns invalid output, whether `models/gemini-3.5-flash-lite` is available to a given key.
- The backend under load or failure: concurrent requests, a lost response after a successful write, database errors, restarts.
- Timing: the 60-second cycle, the 30-second outbox dispatch, the reminder and escalation delays.
- Authentication: the webhook nodes are unauthenticated in the exports.

## Details by workflow

**All workflows.** The backend URL is repeated in 10 nodes. One credential covers every call. Sticky notes inside the exports predate the backend: they describe WF02's endpoints as not implemented and WF03/WF04 integration as pending, and the WF01-WF03 notes call the webhooks "authenticated". The files were kept byte-identical to the source export, so those notes were not edited; changing them is a documentation-only edit that needs the owner's approval.

**WF01.** Safe to repeat because the backend upsert is idempotent per `event_id`. A failure after the backend commits produces a 502, and the backend's dispatcher keeps the outbox row undelivered and tries again (backend source).

**WF02.**
- The evidence check confirms that an `event_id` and a timestamp each exist somewhere in the tool data. It does not check that they belong to the same record, and an `UNKNOWN` reference verifies automatically.
- `health_status`, `severity` and the summary text are not compared with the report, so a model could misstate them in an answer that otherwise validates.
- A `{ statusCode, body }` observation with a JSON-string body is treated as usable but not searched, so its evidence fails closed.
- The backend report endpoint authenticates the service, not the requesting user, and falls back to `ASTRO_01` when `astronaut_id` is missing. Isolation comes from the fixed tool parameter, the prompt and the validator.

**WF03.**
- The transition table is hard-coded in the workflow and must match the backend.
- If the backend commits but the answer is lost, the workflow returns 503 and says to check the incident before retrying "with the same request_id"; per the backend source a reused `request_id` is rejected with 409, so the caller should read the incident status rather than resend.
- The workflow echoes the reviewer but does not authorize the reviewer; that belongs to the backend.

**WF04.** The backend currently returns fixed connection values, so a healthy-looking `IDLE` result says nothing about a real Earth link.

**WF05.**
- No notification is delivered; only backend state advances.
- Shape-only validation: a brief with an unknown evidence reference is rejected by the backend (400), the save node continues, the job remains pending, and the next minute starts another Gemini call.
- `GET /triage/due` does not lock jobs and the save `request_id` contains `Date.now()`, so a slow run can overlap the next tick and the same job can be processed twice; the backend keeps the last brief written.
- If the context request fails, `incident_id` is undefined and the later calls address `/incidents/undefined/...`.
- The job becomes `COMPLETED` even when the saved brief is a fallback; the fallback is visible in the incident's triage status, not the job's.
- The expand nodes assume JSON; a non-JSON `data` string in the triage response would fail the run (the next tick retries).

**Platform context.** The upstream project's own documentation lists further gaps outside this folder (an unauthenticated engine API, dashboard roles that are not clinical identities, synthetic telemetry only). The platform is a research prototype and not a medical device.
