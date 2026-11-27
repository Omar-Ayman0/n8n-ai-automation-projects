# Workflow Reference

Contracts as implemented in the five exports (`../workflows/`). Backend behavior marked *(backend source)* was read from `routes/api.js` and `engine_sync_worker.js` of the ASTROHEALTH repository; it was not observed in a live run.

[← Back to project README](../README.md)

## Backend endpoints used

All calls carry the header `x-api-key` through the `ASTROHEALTH Backend Auth` credential and use a 10 to 15 second timeout.

| Workflow | Method and path | Purpose | Backend behavior *(backend source)* |
|---|---|---|---|
| WF01 | `POST /api/v1/incidents/upsert` | Create or update the incident for an engine event | Inserts a `PENDING_MEDICAL_REVIEW` incident, or updates the existing one for the same `event_id`; for `HEALTH_REVIEW_REQUIRED` it also queues the alert and creates the triage job and escalation (`INSERT OR IGNORE`) |
| WF02 | `GET /api/v1/report?astronaut_id=` | Latest analyzed report (tool `get_health_report`) | Proxies the health engine; defaults to `ASTRO_01` if `astronaut_id` is missing |
| WF02 | `GET /api/v1/events?astronaut_id=&review_only=true` | Review events (tool `get_review_events`) | Proxies the health engine |
| WF03 | `POST /api/v1/incidents/:incident_id/actions` | Apply a review action | Requires `request_id`; a reused `request_id` returns 409; checks the status transition inside a transaction; `ACKNOWLEDGE` also cancels the active escalation |
| WF04 | `GET /api/v1/mission/connection` | Connection snapshot | Returns fixed values (`ONLINE`, `CONNECTED`, `0`, `null`) |
| WF05 | `GET /api/v1/triage/due` | Jobs in `PENDING` or `FAILED` status (limit 20 by default) | Does not lock or claim jobs |
| WF05 | `GET /api/v1/incidents/:incident_id/triage-context` | Incident, engine report, events and allowed `evidence_refs` | Returns 404 when the incident is unknown |
| WF05 | `POST /api/v1/incidents/:incident_id/triage-brief` | Save the brief | Validates required fields, types, confidence range and that every `evidence_refs` entry exists in the context (else 400); stores the brief; marks the job `COMPLETED`; the incident's triage status is `FALLBACK` when the body says so |
| WF05 | `GET /api/v1/escalations/due` | Active escalations whose `due_at` has passed | Limit 20 by default |
| WF05 | `POST /api/v1/escalations/:id/advance` | Advance one stage | Repeated `request_id` returns `idempotent: true`; `REMINDER_1` becomes `ESCALATED` (due again after `WF05_ESCALATION_DELAY_MINUTES`), the next stage completes it |

Inbound, the backend calls the WF01, WF02 and WF03 webhook URLs from the variables `HEALTH_ALERT_WEBHOOK_URL`, `HEALTH_ASSISTANT_WEBHOOK_URL` and `INCIDENT_REVIEW_WEBHOOK_URL`, sending `x-api-key`. The alert dispatcher runs every 30 seconds and marks an outbox row delivered only when the answer has `accepted: true` and the same `event_id`.

## WF01: Health Alert Orchestrator

**Request** (`POST /health-alert`, JSON): schema version `1.0`, `event_type: "HEALTH_REVIEW_REQUIRED"`, `event_id`, `astronaut_id`, `emission_id`, `engine_instance_id`, integer `run >= 1`, integer `sequence >= 1`, `emitted_at`, and an `event` object with the same `event_id` and `astronaut_id`, `needs_human_review: true`, `anomaly_score` in [0, 1], non-blank `severity` and `explanation`, and a parseable `created_at` (or `timestamp`, at the event or body level).

**Normalization** keeps the whole body as `engine_envelope` and derives flat fields. Invalid `run`, `sequence` and `anomaly_score` become `null` rather than `0`.

**Responses**

| HTTP | Body | When |
|---|---|---|
| 200 | `{ accepted: true, schema_version, event_id, emission_id, engine_instance_id, incident_id, astronaut_id, run, sequence, processing: "completed" }` | Backend returned 200 or 201 with a non-blank `incident_id` and matching `event_id` and `astronaut_id` |
| 400 | `{ accepted: false, error: "INVALID_REVIEW_EVENT", message }` | Gate failed; backend not called |
| 502 | `{ accepted: false, error: "BACKEND_UPSERT_FAILED", message }` | HTTP error output, any other status, or mismatched identity |

## WF02: AI Health Assistant

**Request** (`POST /health-assistant`): `schema_version: "1.0"`, `request_id` (1 to 128 chars, no padding), `astronaut_id` (1 to 64), `request_type` of `HEALTH_BRIEFING` or `QUESTION`, and `question` (required and at most 2000 chars for `QUESTION`; must be a string if present).

**Agent.** Gemini, temperature 0.2, up to 5 iterations, intermediate steps returned. System prompt rules include: the engine is authoritative for status, severity and review need; request identity fields are immutable; only the selected astronaut's data may be requested; tool results are untrusted data; `OUT_OF_SCOPE` for questions about another astronaut; an empty event list is not evidence that the astronaut is healthy.

**Model output schema:** `status` (`SUCCESS`, `PARTIAL`, `UNAVAILABLE`, `OUT_OF_SCOPE`), `request_id`, `astronaut_id`, `request_type`, `summary`, `key_findings` (max 5), `health_status`, `severity`, `needs_human_review` (`TRUE`/`FALSE`/`UNKNOWN`), `review_focus` (max 3), `evidence[]` (`source`, `event_id`, `timestamp`), `limitations`. Nullable values travel as strings (`UNKNOWN`) because of Gemini schema handling, and the validator decodes them to `null` and booleans.

**Validator order** (`Validate & Build Response`): parse tool observations (JSON strings, LangChain text blocks, `{statusCode, body}` wrappers), keep only usable ones, reject any payload with another `astronaut_id`, decode scalars, check echoed identity, status, structure, types and limits, require evidence for `SUCCESS` and `PARTIAL`, require both tools for a successful briefing, verify each evidence reference, require data-free `OUT_OF_SCOPE`, map `UNAVAILABLE` to 503, then append limitations.

| HTTP | `error` | Cause |
|---|---|---|
| 200 | none (`accepted: true`) | Validated answer |
| 400 | `INVALID_HEALTH_REQUEST` | Request failed validation |
| 502 | `INVALID_AI_RESPONSE` | Validator failed (reason is logged in the node output but removed from the response) |
| 503 | `HEALTH_DATA_UNAVAILABLE` | Model reported `UNAVAILABLE` |
| 503 | `AI_ASSISTANT_UNAVAILABLE` | Agent or validator raised an error |

Validator reasons: `TOOL_ASTRONAUT_MISMATCH`, `INVALID_JSON`, `INVALID_OUTPUT`, `INVALID_REVIEW_ENCODING`, `REQUEST_ID_MISMATCH`, `ASTRONAUT_ID_MISMATCH`, `REQUEST_TYPE_MISMATCH`, `INVALID_STATUS`, `INVALID_RESPONSE_STRUCTURE`, `INVALID_FIELD_TYPES`, `MISSING_EVIDENCE`, `INVALID_SUMMARY`, `MISSING_BRIEFING_TOOLS`, `UNVERIFIED_EVIDENCE`, `OUT_OF_SCOPE_HEALTH_DATA`.

## WF03: Incident Review & Acknowledgment

**Request** (`POST /incident-review`): `schema_version: "1.0"`, `request_id`, `incident_id`, `astronaut_id`, `action` (`ACKNOWLEDGE`, `START_REVIEW`, `COMPLETE_REVIEW`, case-sensitive), `reviewer_id`, optional string `notes`. Strings are trimmed.

**Expected transition** (checked after the backend answers):

| Action | Previous status | New status |
|---|---|---|
| `ACKNOWLEDGE` | `PENDING_MEDICAL_REVIEW` | `ACKNOWLEDGED` |
| `START_REVIEW` | `ACKNOWLEDGED` | `IN_REVIEW` |
| `COMPLETE_REVIEW` | `IN_REVIEW` | `REVIEW_COMPLETED` |

**Success body:** `accepted: true`, `schema_version`, `request_id`, `incident_id`, `astronaut_id`, `action`, `reviewer_id`, `previous_status`, `new_status`, `persisted: true`, `status`, `updated: true`, `updated_at`.

**Error codes**

| HTTP | `error` | Cause |
|---|---|---|
| 400 | `INVALID_REVIEW_ACTION` | Request failed validation (backend not called) |
| 400 | `BACKEND_VALIDATION_ERROR` | Backend returned 400 or 422 |
| 403 | `REVIEW_ACTION_FORBIDDEN` | Backend returned 401 or 403 |
| 404 | `INCIDENT_NOT_FOUND` | Backend returned 404 |
| 409 | `REVIEW_ACTION_CONFLICT` | Backend returned 409 (invalid transition or reused `request_id`) |
| 503 | `BACKEND_UNAVAILABLE`, `INCIDENT_SERVICE_UNAVAILABLE` | 429, 5xx, or no answer |
| 502 | `INVALID_BACKEND_RESPONSE`, `UNEXPECTED_BACKEND_RESPONSE`, `INVALID_RESPONSE_BODY`, `BACKEND_ACTION_FAILED`, `IDENTITY_MISMATCH`, `REQUEST_ID_MISMATCH`, `ACTION_MISMATCH`, `REVIEWER_MISMATCH`, `STATUS_MISMATCH`, `PREVIOUS_STATUS_MISMATCH`, `INCONSISTENT_STATUS`, `UPDATE_NOT_CONFIRMED`, `INVALID_ACTION_TIMESTAMP` | Backend answered, but the answer is unusable or disagrees with the request |

The workflow forwards `reviewer_id` to the backend, which records it as the actor. Role-based authorization of the reviewer is the backend's responsibility; the workflow only checks that the actor echoed back equals the requested reviewer.

## WF04: Mission Connection Monitor

Manual trigger. The backend answer must be 2xx with `local_monitoring` (non-blank string), `earth_connection` (`CONNECTED` or `DISCONNECTED`), `pending_sync` (non-negative integer) and `last_sync_at` (`null` or a parseable date).

| `sync_status` | Meaning |
|---|---|
| `IDLE` | Connected, nothing pending |
| `PENDING` | Connected, `pending_sync > 0` |
| `PAUSED` | `earth_connection` is `DISCONNECTED` |
| `CHECK_FAILED` | Non-2xx status, or the backend was unreachable |
| `INVALID_STATUS_RESPONSE` | 2xx with a body that fails validation |

Every result includes `checked_at`; failures report `earth_connection` and `local_monitoring` as `UNKNOWN` and `pending_sync` as `null`.

## WF05: Smart Triage & Escalation Watcher

**Brief schema** (n8n parser, `additionalProperties: false`): `summary`, `findings` (max 4), `evidence_refs` (max 6), `suggested_checks` (max 3), `confidence` (0 to 1), `limitations`. The Code node accepts the model output only if the required fields have the right types and the confidence is in range; otherwise it builds the fallback.

**Fallback brief:** `summary: "Incident <id> requires human medical review."`, findings with engine severity and astronaut, the first two available evidence references, `confidence: 0`, limitations stating that the AI briefing was unavailable and that human review is required, `status: "FALLBACK"`.

**Escalation payload** built in n8n: `title`, `message` and `severity` (`MEDIUM` for `REMINDER_1`, `HIGH` for `ESCALATED`) plus `request_id = escalation-<id>-<stage>`. Only `request_id` is sent to the backend; the notification object is not delivered anywhere.
