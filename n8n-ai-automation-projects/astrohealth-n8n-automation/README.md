# ASTROHEALTH — Medical Alert Automation Layer (n8n)

> **Team project.** ASTROHEALTH is a multi-component platform; this entry documents only its **n8n automation layer**. See [Team & Collaboration](#team--collaboration). The engine, backend and dashboard are not presented as part of this repository.

[← Back to portfolio](../README.md)

## 1. Project Overview

Five n8n workflows that connect a crew-health monitoring platform to human medical review: they confirm that anomaly alerts raised by the health engine were delivered and stored, let a medical officer move an incident through a controlled review process, produce evidence-checked AI explanations and triage briefs, and push unacknowledged incidents through reminder and escalation stages on a timer.

The design principle is that **n8n never owns the data**. The Node.js backend keeps incidents, review state, triage jobs and escalation timers; the workflows validate, orchestrate and check every response from it. A workflow only reports success after the backend has confirmed the change, and every AI answer is validated before it reaches a user. The platform runs on synthetic data and is a research prototype, not a medical device.

![WF01 Health Alert Orchestrator canvas](assets/canvas-wf01-health-alert-orchestrator.png)

## 2. Business Problem

In a remote-health setting such as a crew mission, an anomaly detected by software is only useful if a person actually reviews it, and several things can go wrong between detection and review:

- **Lost or unconfirmed alerts.** A webhook that returns "OK" before the incident is stored gives a false sense of delivery.
- **Unclear ownership of the review.** If anyone can set an incident to any status, there is no reliable record of who acknowledged what and in which order.
- **Alerts that nobody acts on.** An unacknowledged incident needs a timed reminder and a visible escalation, and the timers must survive restarts.
- **AI that sounds confident but is not grounded.** An assistant that mixes up crew members, invents readings or cites events that do not exist is worse than no assistant in a medical setting.

## 3. Proposed Solution

Five workflows, each with one responsibility and a strict contract with the backend:

1. **WF01 Health Alert Orchestrator** receives an alert from the backend's outbox, validates the complete envelope, asks the backend to create or update the incident (a repeat of an upsert the backend already holds is idempotent) and returns an acknowledgement only if the backend confirms the same event and astronaut.
2. **WF02 AI Health Assistant** lets a Gemini agent answer health questions through two read-only tools, then validates identity, astronaut isolation, evidence references and output shape before returning anything.
3. **WF03 Incident Review** applies the medical-review actions `ACKNOWLEDGE`, `START_REVIEW` and `COMPLETE_REVIEW` through the backend and re-checks that the backend's answer matches the request, the transition and the reviewer.
4. **WF04 Mission Connection Monitor** reads the backend's connection status on demand and reports it without claiming anything it cannot see.
5. **WF05 Smart Triage & Escalation Watcher** runs every minute: it generates an evidence-grounded triage brief for new incidents (with a deterministic fallback) and advances due escalation timers with idempotent request IDs.

## 4. System Architecture

The backend is the source of truth. The dashboard and the engine talk only to the backend; the backend hands work to the n8n webhooks (WF01, WF02, WF03), and the schedule-driven and manual workflows (WF05, WF04) call the backend directly. Every exchange is verified by the workflow.

```mermaid
flowchart TB
    ENG["Health Intelligence Engine"] -->|"events (backend sync worker)"| BE
    UI["Medical dashboard (React)"] <-->|"API"| BE
    BE[("ASTROHEALTH backend (Node.js + SQLite)<br/>source of truth: incidents, review actions,<br/>alert outbox, triage jobs, escalation timers")]
    BE <-->|"outbox dispatch / upsert incident"| WF01["WF01<br/>Alert Orchestrator"]
    BE <-->|"assistant request / read report, events"| WF02["WF02<br/>AI Health Assistant"]
    BE <-->|"review action / apply action"| WF03["WF03<br/>Incident Review"]
    WF04["WF04<br/>Connection Monitor (manual)"] -->|"read status"| BE
    BE <-->|"due jobs, context, brief, escalation advance"| WF05["WF05<br/>Triage and Escalation (60 s)"]
    WF02 --- G1(["Gemini"])
    WF05 --- G2(["Gemini"])
```

**Incident lifecycle across the workflows**

```mermaid
sequenceDiagram
    autonumber
    participant E as Engine
    participant B as Backend
    participant W1 as WF01
    participant W5 as WF05
    participant D as Medical officer (dashboard)
    participant W3 as WF03
    E->>B: HEALTH_REVIEW_REQUIRED event (backend sync worker)
    B->>B: store incident, queue alert, create triage job and escalation
    B->>W1: POST /health-alert (outbox dispatch, repeated until ACK)
    W1->>B: POST /incidents/upsert (same envelope)
    B-->>W1: incident_id, same event_id
    W1-->>B: ACK (accepted, incident_id)
    Note over B: only now is the outbox row marked delivered
    loop every 60 s
        W5->>B: due triage jobs and escalations
    end
    W5->>B: save AI brief (or fallback)
    W5->>B: advance escalation REMINDER_1 to ESCALATED
    D->>B: ACKNOWLEDGE (dashboard)
    B->>W3: POST /incident-review
    W3->>B: POST /incidents/:id/actions
    B-->>W3: new_status ACKNOWLEDGED, persisted
    W3-->>B: validated ACK
    Note over B: backend cancels the active escalation
```

The queueing, the outbox rule in step 6 and the escalation cancellation are behaviors of the backend, read from its source (`routes/api.js`, `engine_sync_worker.js`), not of the workflows. The workflows are designed to cooperate with them; none of this was observed in a live run.

## 5. Key Features

**Delivery you can trust**
- WF01 returns `accepted: true` only when the backend answers 200/201 with an `incident_id` and the *same* `event_id` and `astronaut_id` as the alert. Anything else becomes a 502 with no success acknowledgement. The backend's dispatcher also ignores any acknowledgement whose `event_id` does not match.
- The alert gate applies more than 20 field checks (schema version, event type, identity fields, integer `run` and `sequence`, parseable timestamps, matching event and astronaut ids, `needs_human_review === true`, anomaly score between 0 and 1, non-blank severity and explanation). Invalid input gets a 400 and never reaches the backend.
- The original engine envelope is forwarded unchanged to the backend; normalized fields are used only for validation and the reply.

**Human-led review, enforced twice**
- WF03 accepts exactly three actions and a fixed set of identifiers. After the backend answers, it still verifies the incident, astronaut, request ID, action, reviewer, previous status, new status, `persisted: true` and a valid timestamp, and it maps every failure to a specific error code (18 distinct error codes in the validation node, including 11 for a 200 response that disagrees with the request).
- The state-changing call is never retried automatically and never follows redirects, so an uncertain write is reconciled by a person, not repeated blindly.

**AI answers that are checked, not trusted**
- WF02 gives the model two read-only tools and a strict output schema, then a Code node verifies the result against the tool trace: identity fields echoed exactly, every tool payload belongs to the requested astronaut, every cited `event_id` and timestamp exists in what the tools returned, `OUT_OF_SCOPE` answers carry no health data, summaries stay under 80 words, and disclaimers and data-freshness limitations are added.
- If the model or the validation fails, the caller gets a clean 502/503 error. Core monitoring does not depend on the assistant.

**Triage and escalation that survive restarts**
- WF05 builds a triage brief from the incident context with Gemini at temperature 0.2 and a fixed JSON schema, and falls back to a deterministic metadata-only brief when the AI output is missing or malformed. The backend independently validates the brief and its evidence references.
- Escalation advances use a deterministic request ID (`escalation-<id>-<stage>`), so the backend can treat a repeated call as idempotent. Timers live in the backend database, not in n8n.

**Safe to publish**
- The exports are inactive, contain no credential IDs, instance IDs, secrets or private URLs, and reference one shared credential by name.

## 6. Technology Stack

| Tool | Used for |
|---|---|
| n8n | Webhook, Schedule and Manual triggers; Set, IF and Code nodes; HTTP Request; Respond to Webhook |
| n8n AI Agent (LangChain nodes) | Tool-calling agent, HTTP Request tools, structured output parser |
| Google Gemini (`models/gemini-3.5-flash-lite`) | WF02 health explanations and WF05 triage briefs |
| JavaScript | Validation and response-building logic in Code nodes; Node.js offline tests |
| ASTROHEALTH backend (Node.js, Express, SQLite) | Source of truth the workflows talk to (not part of this folder) |
| ASTROHEALTH engine (Python, FastAPI) | Produces health reports and events (not part of this folder) |

## 7. Workflow Execution

### WF01: Health Alert Orchestrator

`Webhook (POST /health-alert)` → `Normalize Alert` → `Validate Review Event` → `Backend Incident Upsert` → `Validate Backend Response` → `Build ACK` → `Return Success ACK`

| Outcome | HTTP | Body |
|---|---|---|
| Stored and confirmed | 200 | `accepted: true`, `event_id`, `emission_id`, `engine_instance_id`, `incident_id`, `astronaut_id`, `run`, `sequence`, `processing: "completed"` |
| Malformed or ineligible event | 400 | `INVALID_REVIEW_EVENT` (backend not called) |
| Backend error, bad response or identity mismatch | 502 | `BACKEND_UPSERT_FAILED` (no success ACK) |

### WF02: AI Health Assistant

```mermaid
flowchart TD
    A["Webhook<br/>POST /health-assistant"] --> B["Normalize Request"] --> C{"Validate<br/>Health Request"}
    C -->|"invalid"| X["400 INVALID_HEALTH_REQUEST"]
    C -->|"valid"| D["AI Health Agent<br/>Gemini + 2 read-only tools"]
    D --> T1["get_health_report<br/>GET /api/v1/report"]
    D --> T2["get_review_events<br/>GET /api/v1/events"]
    D -->|"output + tool trace"| V["Validate and Build Response<br/>(Code)"]
    D -->|"error"| E["Build AI Error Response<br/>503"]
    V -->|"valid"| R["Return Health Explanation"]
    V -->|"error output"| E
    E --> R
```

Requests are `HEALTH_BRIEFING` or `QUESTION` (a question is required for `QUESTION`; request ID up to 128 characters, astronaut ID up to 64, question up to 2000). The validator returns, in order of checks: parse the tool trace, reject any tool payload that mentions another astronaut, decode the model's safe scalars (`UNKNOWN` → `null`, `TRUE`/`FALSE` → boolean), check the echoed identity and request type, check status, structure, types and size limits, require evidence for `SUCCESS`/`PARTIAL`, require both tools for a successful `HEALTH_BRIEFING`, verify every evidence reference against the tool data (timestamps compared after normalizing the `T` separator), and require `OUT_OF_SCOPE` answers to carry no health data. `UNAVAILABLE` becomes a 503, and every success carries the synthetic-data disclaimer and freshness limitations.

### WF03: Incident Review & Acknowledgment

```mermaid
stateDiagram-v2
    direction LR
    [*] --> PENDING_MEDICAL_REVIEW
    PENDING_MEDICAL_REVIEW --> ACKNOWLEDGED: ACKNOWLEDGE
    ACKNOWLEDGED --> IN_REVIEW: START_REVIEW
    IN_REVIEW --> REVIEW_COMPLETED: COMPLETE_REVIEW
```

`Webhook (POST /incident-review)` → `Normalize Action` → `Validate Review Action` → `Update Incident Status` (POST to the backend) → `Validate Backend Response` → `Return Review ACK`.

| Backend answer | Workflow response |
|---|---|
| 200 matching request, action, reviewer, transition, `persisted: true` | 200 `accepted: true` with `previous_status`, `new_status`, `updated_at` |
| 404 / 409 / 401 or 403 / 400 or 422 | 404 `INCIDENT_NOT_FOUND` / 409 `REVIEW_ACTION_CONFLICT` / 403 `REVIEW_ACTION_FORBIDDEN` / 400 `BACKEND_VALIDATION_ERROR` |
| 429 or 5xx, or no response | 503 `BACKEND_UNAVAILABLE` / `INCIDENT_SERVICE_UNAVAILABLE` |
| 200 but any field disagrees | 502 with a specific code (`IDENTITY_MISMATCH`, `REQUEST_ID_MISMATCH`, `ACTION_MISMATCH`, `REVIEWER_MISMATCH`, `STATUS_MISMATCH`, `PREVIOUS_STATUS_MISMATCH`, `INCONSISTENT_STATUS`, `UPDATE_NOT_CONFIRMED`, `INVALID_ACTION_TIMESTAMP`, and others) |

### WF04: Mission Connection Monitor

`Manual Trigger` → `Check Earth Connection` (GET `/api/v1/mission/connection`) → `Build Sync Summary`, or `Backend Unreachable` on error. The summary is one of `IDLE`, `PENDING`, `PAUSED`, `CHECK_FAILED` or `INVALID_STATUS_RESPONSE`, derived from `earth_connection`, `pending_sync` and `last_sync_at`. It is a read-only snapshot and never claims delivery.

### WF05: Smart Triage & Escalation Watcher

```mermaid
flowchart LR
    S["Every 60 Seconds"] --> T1["Get Due Triage Jobs"]
    S --> E1["Get Due Escalations"]
    T1 --> T2["Expand Triage Jobs"] --> T3["Get Triage Context"] --> T4["Generate AI Triage Brief<br/>Gemini + JSON schema"]
    T4 --> T5["Validate Brief or<br/>Build Fallback"] --> T6["Save Triage Brief<br/>POST /triage-brief"]
    E1 --> E2["Expand Due Escalations"] --> E3["Build Escalation<br/>Notification"] --> E4["Record Escalation Advance<br/>POST /escalations/:id/advance"]
```

- **Triage lane:** the brief must contain a summary, findings, evidence references, suggested checks, a 0–1 confidence and limitations. The model is told to use only the supplied context, never diagnose, and copy evidence references exactly. If the output is invalid or the model call fails, a fallback brief with `confidence: 0`, the engine severity, the astronaut ID and the first two available references is saved with status `FALLBACK`.
- **Escalation lane:** the request ID `escalation-<id>-<stage>` is deterministic. According to the backend source, `REMINDER_1` advances to `ESCALATED` and the next due stage completes the escalation; a doctor's acknowledgement cancels the active escalation.
- **Notifications:** this workflow does **not** send an email, SMS or push message. It builds a notification object and advances backend state only. A test asserts that the export contains no delivery node.

## 8. Project Structure

```text
astrohealth-n8n-automation/
├── README.md
├── UPSTREAM_LICENSE                       # MIT license text of the ASTROHEALTH repository
├── workflows/
│   ├── 01-health-alert-orchestrator.json
│   ├── 02-ai-health-assistant.json
│   ├── 03-incident-review.json
│   ├── 04-sync-monitoring.json
│   └── 05-smart-triage-escalation-watcher.json
├── scripts/
│   └── set-backend-url.js                 # rewrites the backend URL into workflows.configured/
├── docs/
│   ├── WORKFLOW_REFERENCE.md              # endpoint contracts, error codes, validation rules
│   ├── SETUP.md                           # credentials, backend variables, test order
│   └── LIMITATIONS.md                     # detailed limitations and what is untested
├── tests/
│   ├── run-code-node-tests.js             # 87 offline checks
│   ├── OFFLINE_TEST_REPORT.md
│   └── SOURCE_SHA256.txt                  # checksums of the exports as received
└── assets/                                # canvas and dashboard screenshots
```

The five workflow files are unmodified copies of the exports in the ASTROHEALTH repository (`automation/workflows/`); a test compares their SHA-256 checksums with `tests/SOURCE_SHA256.txt`.

## 9. Installation & Configuration

**Requirements:** an n8n instance (self-hosted or cloud), a running ASTROHEALTH backend, and a Google Gemini API key for WF02 and WF05. WF01, WF03 and WF04 do not need Gemini.

| Item | Where | Notes |
|---|---|---|
| Backend base URL | every HTTP Request node (10 nodes) | Exports use `http://host.docker.internal:4000`. Run `node scripts/set-backend-url.js <url>` to write corrected copies to `workflows.configured/`. |
| Credential `ASTROHEALTH Backend Auth` | all 10 HTTP nodes | n8n **Header Auth** credential: header `x-api-key`, value equal to the backend `API_KEY`. Create it once and assign it to every backend HTTP node. |
| Credential `Google Gemini(PaLM) Api account` | WF02 and WF05 Gemini nodes | Check that your key can use `models/gemini-3.5-flash-lite`, otherwise pick another model in both nodes. |
| Webhook authentication | Webhook nodes of WF01–WF03 | **Not configured in the exports.** Add Header Auth (the backend already sends `x-api-key` when it calls them) before exposing a URL. |
| Backend variables | backend `.env` | `API_KEY`, `HEALTH_ALERT_WEBHOOK_URL` (WF01 URL), `HEALTH_ASSISTANT_WEBHOOK_URL` (WF02), `INCIDENT_REVIEW_WEBHOOK_URL` (WF03); optional `WF05_REMINDER_DELAY_MINUTES` and `WF05_ESCALATION_DELAY_MINUTES` (default 5 each). |

Steps: import the five JSON files (they import inactive), create the two credentials, assign them, set the backend URL, secure the three webhooks, run each workflow with a test incident, and activate only what passes. Details and a suggested test order are in [docs/SETUP.md](docs/SETUP.md). On Linux Docker, `host.docker.internal` needs `extra_hosts: ["host.docker.internal:host-gateway"]`.

## 10. Screenshots & Demonstrations

All data in the platform is synthetic. Canvas captures are of the n8n editor, not of executions.

**WF01: Health Alert Orchestrator**

![WF01 canvas](assets/canvas-wf01-health-alert-orchestrator.png)

**WF02: AI Health Assistant** (Gemini agent with two tools and a structured output parser)

![WF02 canvas](assets/canvas-wf02-ai-health-assistant.png)

**WF03: Incident Review & Acknowledgment**

![WF03 canvas](assets/canvas-wf03-incident-review.png)

The sticky-note status lines inside these captures (for example "live test pending" and "endpoints not yet implemented") are the notes saved in the export and are older than the backend; the backend source does contain every endpoint the workflows call. WF04 and WF05 have no canvas capture; their structure is shown by the diagrams in section 7.

**The dashboard these workflows serve.** The medical-incident view shows engine event status and medical-review status side by side, the AI triage state, and escalation stage. In this capture the triage panels read `NOT_CREATED` and `PENDING`, so it shows the interface, not a completed WF05 run.

![Medical incidents view](assets/ui-incident-review.png)

The assistant panel below shows an `OUT OF SCOPE` answer when a question about a different astronaut is asked from another astronaut's view. That status vocabulary matches WF02's output contract, but the screenshot alone does not show which service produced the answer.

![AI health assistant panel](assets/ui-ai-assistant.png)

**Offline logic tests.** `node tests/run-code-node-tests.js` runs the Code nodes, Set/IF expressions and node graphs of all five exports with synthetic payloads: 87 checks, report in [tests/OFFLINE_TEST_REPORT.md](tests/OFFLINE_TEST_REPORT.md). They cover validation boundaries, every error-code path of WF03, the AI validator's identity, isolation and evidence rules, the fallback brief, escalation request IDs and graph wiring. They are **not** n8n executions: no webhook is called, no HTTP request is made, Gemini is never invoked and the backend is not running.

## 11. Limitations & Future Improvements

These come from reading the exports and the backend source. None has been observed in a live run.

| Area | Limitation | Improvement |
|---|---|---|
| Webhook security | WF01–WF03 webhooks have no authentication configured in the export, and the exports' sticky notes say "authenticated". | Enable Header Auth on the Webhook nodes (the backend already sends `x-api-key`). |
| WF05 notifications | It advances escalation state but sends nothing to a doctor. | Add a delivery channel once its contract is agreed. |
| WF05 invalid references | The Code node checks only the brief's shape. If the model cites an evidence reference that is not in the context, the backend rejects it (HTTP 400) and the workflow has no fallback for that case, so the job stays pending and a new Gemini call is made every minute. | Validate references in n8n against `context.evidence_refs`, or fall back after a failed save. |
| WF05 job handling | The backend returns due jobs without locking them, and the save request ID embeds `Date.now()`, so overlapping runs could process the same job twice (last write wins). If the context call fails, the incident ID is lost (`triage-undefined-…`). | Claim jobs in the backend, use a job-based request ID, stop the lane when context is missing. |
| WF02 validation depth | References are checked for existence, not as event-and-timestamp pairs; an `UNKNOWN` reference always verifies; `health_status`, `severity` and the prose are not cross-checked against the report. | Verify pairs and compare engine values with the report. |
| WF02 authorization | Astronaut isolation rests on the prompt, the fixed tool parameter and the validator. The backend report endpoint trusts the service API key rather than a per-user identity. | Enforce astronaut scope in the backend. |
| WF03 retries | A response lost after a successful write leaves the caller to reconcile. The backend rejects a reused `request_id` with 409, so retrying the same ID conflicts. The transition table is hard-coded in the workflow. | Add a status lookup and read the table from the backend. |
| WF04 | The backend's connection endpoint currently returns fixed values, so the monitor reports `IDLE` until real state is implemented. | Implement real connection tracking in the backend. |
| Operations | The backend URL is repeated in every node; Gemini availability depends on the key; one shared credential covers all calls. | Use an environment variable for the URL and scoped credentials. |
| Evidence | No execution logs, delivered-alert proof or timing data are included. | Record a run per workflow and add the screenshots. |

More detail, including what was and was not verified, is in [docs/LIMITATIONS.md](docs/LIMITATIONS.md).

## 12. Project Status

**Portfolio and research prototype, not a medical device.** The five exports are inactive and sanitized. According to the project changelog they were refreshed from a running n8n instance; this repository contains no execution logs, so end-to-end behavior is **not demonstrated here**. What is verified: the export structure and credentials, 87 offline logic checks, and the existence and behavior of each backend endpoint the workflows call, read from the backend source. Not verified: live n8n runs, Gemini behavior, concurrent requests, backend downtime and the escalation timeline.

## Team & Collaboration

ASTROHEALTH is a multi-component project (health-intelligence engine, Node.js backend, React dashboard and n8n automation) whose research notes refer to the NASA Space Apps Challenge 2026. It is presented here as a team project. The workflows documented in this folder are the automation layer only, and the engine, backend and dashboard are not presented as part of this repository.

Team members and individual responsibilities are not recorded in the files this documentation was built from, so they are not described here.

<!-- TODO(owner): add the real team member names and your own contribution to the automation layer, then remove this comment. -->

**Source and license.** The workflow exports come from the ASTROHEALTH repository, released under the MIT License (copyright line in [UPSTREAM_LICENSE](UPSTREAM_LICENSE)). The documentation, tests and helper script in this folder were written for this portfolio.
