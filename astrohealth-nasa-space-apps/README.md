<div align="center">

<img src="assets/architecture/banner.svg" alt="ASTROHEALTH — Mission Health Intelligence" width="100%">

# ASTROHEALTH — AI Automation Layer
### NASA Space Apps Challenge 2026 · Team Project · n8n + Google Gemini

![n8n](https://img.shields.io/badge/n8n-5%20workflows-EA4B71?style=flat-square)
![AI](https://img.shields.io/badge/AI-Gemini%20agents%20%26%20guardrails-1F3A5F?style=flat-square)
![Tests](https://img.shields.io/badge/offline%20logic%20checks-64%20passing-2E7D32?style=flat-square)
![Status](https://img.shields.io/badge/status-hackathon%20prototype-orange?style=flat-square)
![Result](https://img.shields.io/badge/NASA%20Space%20Apps-3rd%20place%20(local)%20%C2%B7%20Global%20round-0B3D91?style=flat-square)

</div>

> **Team project.** ASTROHEALTH was built by a team for the NASA Space Apps Challenge. The health-intelligence engine, the backend and the dashboards are shared team work. **This case study documents the n8n AI-automation layer (five workflows), which was my responsibility.** It is not presented as individual work; see [Team & Collaboration](#team--collaboration).

---

## At a Glance

| | |
|---|---|
| **Project** | ASTROHEALTH — orbital crew health monitoring and medical operations prototype |
| **Event** | NASA Space Apps Challenge 2026 (team hackathon project) |
| **Result** | **3rd place at our governorate's local event; qualified for the Global round** |
| **My role** | AI Automation & n8n: owner of all five workflows, the Gemini agents, their prompts and schemas, and the validation logic around them |
| **Scope** | 5 workflows · 46 functional nodes (76 including sticky-note documentation) · 2 Gemini agents · 3 webhooks, 1 scheduler, 1 manual trigger |
| **AI** | Google Gemini through n8n AI Agent nodes: a tool-calling health assistant (WF02) and a structured triage-brief generator (WF05) |
| **Integration** | Webhooks and REST (header-auth) between n8n, a Node.js/SQLite backend and a Python health-intelligence engine |
| **Verification** | 64 offline logic checks that run the real workflow code and validation expressions ([details](#verification)) |
| **Data** | Synthetic only. Research prototype, **not a medical device**; not affiliated with or endorsed by NASA |

---

## The Project in One Minute

ASTROHEALTH connects simulated astronaut telemetry, a personal-baseline anomaly engine, a medical-officer dashboard and an AI assistant into one mission-control experience.

1. A **Health Intelligence Engine** (Python) learns each astronaut's own baseline (circadian rhythm, sleep state, exercise context) and emits explainable events such as `HEALTH_REVIEW_REQUIRED`.
2. A **backend** (Node.js, SQLite) stores incidents, serves the dashboards and keeps the durable state: alert outbox, triage jobs, escalation timers.
3. **Dashboards** (React) let a medical officer monitor the crew, review incidents and ask an AI assistant questions.
4. An **n8n automation layer** turns engine events into validated incidents, produces evidence-grounded AI explanations and triage briefs, applies human-review decisions and drives escalation timers. **This is the part documented here.**

<p align="center">
  <img src="assets/screenshots/03-medical-officer-dashboard.png" alt="ASTROHEALTH medical officer dashboard" width="92%">
</p>

### The design principle behind the automation layer

> **The AI explains. It never decides, diagnoses, or writes medical state.**

The engine is authoritative for what is abnormal. The backend is the source of truth for incidents and review state. n8n sits between them as the layer that validates, orchestrates and, in two places, calls an LLM. Because an LLM that invents a number or confuses two astronauts is unacceptable in this domain, every AI output is verified by code before anyone sees it.

---

## Architecture

```mermaid
flowchart LR
    subgraph TEAM["Built by the team"]
        ENG["Health Intelligence Engine<br/>Python · FastAPI"]
        BE[("Backend<br/>Node.js · SQLite")]
        UI["Dashboards<br/>React"]
    end
    subgraph N8N["AI Automation layer · n8n · my scope"]
        WF01["WF01<br/>Health Alert Orchestrator"]
        WF02["WF02<br/>AI Health Assistant"]
        WF03["WF03<br/>Incident Review"]
        WF04["WF04<br/>Connection Monitor"]
        WF05["WF05<br/>Triage and Escalation Watcher"]
    end
    GEM{{"Google Gemini"}}

    ENG -- "event feed, polled 5 s" --> BE
    BE -- "alert outbox, retried 30 s" --> WF01
    WF01 -- "incident upsert + ACK" --> BE
    UI -- "question" --> BE
    BE -- "webhook" --> WF02
    WF02 -- "read-only tools" --> BE
    WF02 <--> GEM
    UI -- "review action" --> BE
    BE -- "webhook" --> WF03
    WF03 -- "status transition" --> BE
    WF04 -. "manual snapshot" .-> BE
    WF05 -- "poll 60 s" --> BE
    WF05 <--> GEM
    BE --> UI

    classDef mine fill:#1f3a5f,stroke:#4db9b0,color:#fff;
    class WF01,WF02,WF03,WF04,WF05 mine;
```

### Who owns what

| Layer | Owner | Responsibility |
|---|---|---|
| Health Intelligence Engine | Team | Personal baselines, anomaly and trend detection, events, report contract |
| Backend (Node.js, SQLite) | Team | Incidents, review state, alert outbox, triage jobs, escalation timers, API-key auth |
| Dashboards (React) | Team | Medical-officer and astronaut views, workflow demo panel |
| **n8n automation layer (WF01–WF05)** | **Me** | **Event validation and ACKs, Gemini agents, AI output verification, review-action validation, triage and escalation scheduling** |

The boundary is deliberate: **n8n never owns durable state.** Jobs, due times, idempotency records and acknowledgement-driven cancellation live in the backend, so n8n can be restarted at any time without losing or duplicating work.

---

## The Five Workflows

| # | Workflow | Trigger | Backend endpoints used | AI | Success / failure responses |
|---|---|---|---|---|---|
| 01 | [Health Alert Orchestrator](workflows/01-health-alert-orchestrator.json) | Webhook `POST /health-alert` | `POST /api/v1/incidents/upsert` | — | `200` ACK · `400` invalid event · `502` persistence not confirmed |
| 02 | [AI Health Assistant](workflows/02-ai-health-assistant.json) | Webhook `POST /health-assistant` | `GET /api/v1/report`, `GET /api/v1/events?review_only=true` | Gemini agent with 2 tools and a structured-output parser | `200` verified answer · `400` · `502` rejected AI output · `503` data or AI unavailable |
| 03 | [Incident Review & Acknowledgment](workflows/03-incident-review.json) | Webhook `POST /incident-review` | `POST /api/v1/incidents/:id/actions` | — | `200` ACK · `400` `403` `404` `409` `502` `503` typed errors |
| 04 | [Mission Connection Monitor](workflows/04-sync-monitoring.json) | Manual | `GET /api/v1/mission/connection` | — | Read-only snapshot, `UNKNOWN` on any failure |
| 05 | [Smart Triage & Escalation Watcher](workflows/05-smart-triage-escalation-watcher.json) | Schedule, every 60 s | `triage/due` · `triage-context` · `triage-brief` · `escalations/due` · `escalations/:id/advance` | Gemini agent with a closed output schema and a deterministic fallback | Saved brief (`COMPLETED` or `FALLBACK`) · idempotent escalation advance |

How the flagship loop fits together:

```mermaid
flowchart LR
    A["Engine event<br/>HEALTH_REVIEW_REQUIRED"] --> B["Backend<br/>alert outbox"] --> C["WF01<br/>validate + ACK"]
    B --> D["WF05<br/>AI triage brief<br/>+ escalation timer"]
    E["Doctor question"] --> F["WF02<br/>Gemini agent<br/>evidence-verified"]
    G["Review action"] --> H["WF03<br/>state-checked<br/>transition"]
    C --> I["Incident persisted"]
    D --> J["Brief saved<br/>or fallback"]
    F --> K["Structured answer<br/>or safe error"]
    H --> L["Persisted ACK"]
```

---

## Workflow 01 — Health Alert Orchestrator

- **Business problem:** engine alerts must reach the incident system reliably, without malformed or duplicated events creating false incidents, and the sender must know for certain that an alert was stored.
- **Solution:** the backend queues every `HEALTH_REVIEW_REQUIRED` event in an outbox and delivers it to this webhook. The workflow validates the full engine envelope, persists the incident through the backend, and answers with an ACK that echoes the delivery identity plus the backend `incident_id`.
- **Key features:** strict envelope validation (event type, schema version, matching IDs, `run` and `sequence` integers, anomaly score in `0..1`, parseable timestamps, `needs_human_review === true`) · the original envelope is preserved and forwarded untouched · the success ACK is built only after the backend confirms `200/201` **and** returns a matching `event_id` and `astronaut_id` · no mock IDs are ever generated.
- **Technologies:** n8n Webhook, Set, IF, HTTP Request (Header Auth), Respond to Webhook, JavaScript expressions.

```mermaid
flowchart LR
    A["Webhook<br/>POST /health-alert"] --> B["Normalize<br/>envelope"] --> C{"Valid HEALTH_REVIEW_REQUIRED?<br/>ids · run/sequence · score 0-1 · timestamps"}
    C -- "No" --> X["400 INVALID_REVIEW_EVENT<br/>no backend call"]
    C -- "Yes" --> D["POST /incidents/upsert<br/>header auth"] --> E{"200/201 and identity<br/>matches request?"}
    E -- "Yes" --> F["200 ACK + incident_id"]
    E -- "No / error" --> G["502 BACKEND_UPSERT_FAILED<br/>no success ACK"]
```

<p align="center">
  <img src="assets/workflows/wf01.png" alt="WF01 workflow canvas" width="95%"><br>
  <sub>Canvas capture from an earlier iteration; sticky-note status text on the image is historical. The current export is in <code>workflows/</code>.</sub>
</p>

**Why it is built this way**

- **Effectively-once processing.** The backend retries the outbox every 30 s until the ACK it receives has `accepted: true` and the same `event_id`. The outbox insert, the incident upsert (keyed on `event_id`) and the triage/escalation task creation are all idempotent, so redelivery after a timeout is safe.
- **A success ACK is a claim.** It is only produced after the backend's answer is verified, never before. The ACK is explicitly a *delivery* acknowledgement, not an Earth-side receipt.
- **Invalid events never reach the backend,** so a malformed event cannot create or overwrite an incident.

---

## Workflow 02 — AI Health Assistant

This is the AI centrepiece of the project.

- **Business problem:** medical staff want plain-language answers about an astronaut's current state ("give me a briefing", "how has sleep trended?"), but an LLM that fabricates a reading, cites an event that does not exist, or answers with another astronaut's data is dangerous.
- **Solution:** a Gemini tool-calling agent that can only call two read-only backend tools, bound to one astronaut for the whole execution. Its structured answer is then **verified against the actual tool responses** by a Code node before it is returned. Anything that cannot be verified is rejected, not softened.
- **Key features:** request gate (schema, IDs, request type, question length) · `HEALTH_BRIEFING` and `QUESTION` modes · tool calling with `get_health_report` and `get_review_events` · closed output schema · intermediate-step trace used as the ground truth for validation · evidence verification · authorised-astronaut isolation · explicit `SUCCESS / PARTIAL / UNAVAILABLE / OUT_OF_SCOPE` statuses · safe error path that states core monitoring is independent of the assistant.
- **Technologies:** n8n AI Agent, Google Gemini chat model (`temperature 0.2`, max 5 iterations), HTTP Request Tool ×2, Structured Output Parser, Code node, Webhook, Respond to Webhook.

```mermaid
flowchart LR
    A["Webhook<br/>POST /health-assistant"] --> B{"Request valid?<br/>schema · ids · type · question"}
    B -- "No" --> X["400 rejected"]
    B -- "Yes" --> C["AI Agent · Gemini<br/>tools: get_health_report<br/>get_review_events"]
    C --> D{"Validate and Build Response<br/>identity echo · tool trace · evidence"}
    D -- "Pass" --> E["200 structured explanation"]
    D -- "Fail" --> F["502 INVALID_AI_RESPONSE<br/>503 HEALTH_DATA_UNAVAILABLE"]
    C -- "AI error" --> G["503 AI_ASSISTANT_UNAVAILABLE"]
```

<p align="center">
  <img src="assets/workflows/wf02.png" alt="WF02 workflow canvas" width="95%"><br>
  <sub>Canvas capture from an earlier iteration; sticky-note status text on the image is historical.</sub>
</p>

### Defence in depth: prompt rules *and* code that does not trust the model

The agent runs on a long, sectioned system prompt (about 29,000 characters, 18 sections: operating principles, immutable request identity, astronaut data isolation, tool selection, tool-result validation, engine authority, timestamp and freshness semantics, evidence rules, response contracts, safety, and a final self-check). A prompt alone is not a control, so each rule that matters is **also enforced in code**:

| Risk | Prompt-level control | Code-level control (`Validate & Build Response`) |
|---|---|---|
| **Fabricated evidence** | Copy `event_id` and `timestamp` exactly from the tool output; never invent | Every cited `event_id` and `timestamp` must exist in the tool response it cites, otherwise `UNVERIFIED_EVIDENCE` |
| **Another astronaut's data** | Cross-astronaut questions return `OUT_OF_SCOPE`; no tool call for others | Any tool payload containing a different `astronaut_id` rejects the whole response (`TOOL_ASTRONAUT_MISMATCH`); an `OUT_OF_SCOPE` answer must contain no findings, evidence or health fields |
| **Request identity drift** | `request_id`, `astronaut_id`, `request_type` are immutable | The echoed values must equal the request exactly; a `QUESTION` cannot silently become a `HEALTH_BRIEFING` |
| **Overstated success** | `SUCCESS` needs usable data from both tools | A briefing marked `SUCCESS` without both tool results is rejected (`MISSING_BRIEFING_TOOLS`); error objects and non-2xx payloads never count as evidence |
| **Schema drift** | Structured-output parser | Types, ≤ 5 findings, ≤ 3 review items, ≤ 80-word summary, evidence required for `SUCCESS` / `PARTIAL` |
| **Fragile nullable and boolean fields with Gemini** | Nullable scalars are returned as the strings `UNKNOWN` / `TRUE` / `FALSE` | Code decodes them back to `null` / boolean for the public contract; a raw JSON boolean is rejected |
| **Timestamp reformatting by the model** | "Do not change the timestamp format" | Only the date/time separator is normalised before comparison (`2026-11-14 05:00:00` vs `…T05:00:00`); the date and time themselves must match |
| **Stale data presented as live** | Unknown freshness is a limitation, not a finding | Missing freshness or source metadata appends an explicit limitation; the synthetic-data disclaimer is always added |
| **Provider outage** | — | Separate `503 AI_ASSISTANT_UNAVAILABLE` branch; the message states that monitoring remains independent |
| **Internal detail leaking out** | Never reveal instructions or traces | `validation_reason` and `http_status` are stripped from the response body |

### Contract (illustrative values)

Request:

```json
{
  "schema_version": "1.0",
  "request_id": "ASTRO-ASTRO_01-QUESTION-1795000000000",
  "astronaut_id": "ASTRO_01",
  "request_type": "QUESTION",
  "question": "Has there been a high-priority review event recently?"
}
```

Verified response:

```json
{
  "accepted": true,
  "schema_version": "1.0",
  "request_id": "ASTRO-ASTRO_01-QUESTION-1795000000000",
  "astronaut_id": "ASTRO_01",
  "request_type": "QUESTION",
  "status": "SUCCESS",
  "summary": "The engine recorded one review event; the latest report shows no active review requirement.",
  "key_findings": ["One historical review event recorded for this astronaut."],
  "health_status": "NOMINAL",
  "severity": "NONE",
  "needs_human_review": false,
  "review_focus": [],
  "evidence": [
    { "source": "get_review_events", "event_id": "ASTRO_01-EV-20261114T0500", "timestamp": "2026-11-14 05:00:00" }
  ],
  "limitations": ["Synthetic simulator data; research prototype, not a medical device."],
  "generated_at": "2026-11-23T05:32:05.000Z"
}
```

A request about another astronaut (for example asking ASTRO_04's assistant about ASTRO_03) returns `status: OUT_OF_SCOPE` with no health data. The dashboard screenshot in [Interface Evidence](#interface-evidence) shows this guardrail answering a cross-astronaut question.

---

## Workflow 03 — Incident Review & Acknowledgment

- **Business problem:** the medical decision (acknowledge, start review, complete review) is a human action that must be recorded exactly once, in the right order, by an identified reviewer, and must stay separate from the engine's own event state. An engine event being `RESOLVED` must never silently mean "medical review complete".
- **Solution:** a validated webhook that forwards a review action to the backend and then **independently verifies the backend's answer** before telling the dashboard it worked.
- **Key features:** action allow-list (`ACKNOWLEDGE`, `START_REVIEW`, `COMPLETE_REVIEW`) · the response must echo the same `request_id`, `incident_id`, `astronaut_id`, `action` and reviewer · the **previous and new status must match the legal transition** · `persisted === true` and a valid timestamp are required · HTTP failures mapped to typed errors (`404`, `409` conflict, `403`, `400`, `503`, `502`) · **no automatic retry on a state-changing call**, so an uncertain write is reconciled with the backend instead of being repeated.
- **Technologies:** n8n Webhook, Set, IF, HTTP Request (Header Auth), Code, Respond to Webhook.

```mermaid
flowchart LR
    A["Webhook<br/>POST /incident-review"] --> B{"Valid action?<br/>ACKNOWLEDGE · START_REVIEW<br/>COMPLETE_REVIEW"}
    B -- "No" --> X["400 INVALID_REVIEW_ACTION"]
    B -- "Yes" --> C["POST /incidents/:id/actions<br/>no auto-retry"] --> D{"Verify response<br/>ids · action · actor<br/>previous to new status · persisted"}
    D -- "Confirmed" --> E["200 Review ACK"]
    D -- "Mismatch / HTTP error" --> F["Typed error<br/>403 · 404 · 409 · 502 · 503"]
    C -- "Unreachable" --> G["503 INCIDENT_SERVICE_UNAVAILABLE"]
```

```mermaid
stateDiagram-v2
    [*] --> PENDING_MEDICAL_REVIEW
    PENDING_MEDICAL_REVIEW --> ACKNOWLEDGED: ACKNOWLEDGE
    ACKNOWLEDGED --> IN_REVIEW: START_REVIEW
    IN_REVIEW --> REVIEW_COMPLETED: COMPLETE_REVIEW
```

<p align="center">
  <img src="assets/workflows/wf03.png" alt="WF03 workflow canvas" width="95%"><br>
  <sub>Canvas capture from an earlier iteration; sticky-note status text on the image is historical.</sub>
</p>

**Why it is built this way**

- **Verify, don't assume.** A `200` from the backend is not enough: the workflow checks identity, action, reviewer, status transition and `persisted`. A mismatch becomes an explicit error (`PREVIOUS_STATUS_MISMATCH`, `REVIEWER_MISMATCH`, `UPDATE_NOT_CONFIRMED`, …) instead of a false success.
- **Idempotency by `request_id`.** The backend applies each action inside a transaction and answers `409` for a reused `request_id` or an invalid transition; the workflow maps that to `REVIEW_ACTION_CONFLICT`, with guidance to check the incident before retrying with the same ID.
- **Acknowledging an incident cancels its active escalation** in the backend, which closes the loop with Workflow 05 (visible in the incident screenshot below).

---

## Workflow 04 — Mission Connection Monitor

- **Business problem:** operators need to know whether mission monitoring is connected and whether anything is waiting to sync, without the monitor claiming more than it knows.
- **Solution:** a manual, read-only snapshot of the backend's mission-connection status, translated into `IDLE`, `PENDING` or `PAUSED`.
- **Key features:** strict response validation (`CONNECTED`/`DISCONNECTED`, non-negative integer `pending_sync`, valid or null `last_sync_at`) · **every failure is reported as `UNKNOWN`, never as "OK"** (`CHECK_FAILED`, `INVALID_STATUS_RESPONSE`) · explicitly leaves dispatch, retry and acknowledgement ownership with the backend.
- **Technologies:** n8n Manual Trigger, HTTP Request (Header Auth), Set (JSON expression).

```mermaid
flowchart LR
    A["Manual trigger"] --> B["GET /mission/connection"] --> C{"Valid response?"}
    C -- "Yes" --> D["Snapshot<br/>IDLE · PENDING · PAUSED"]
    C -- "No" --> E["CHECK_FAILED / INVALID_STATUS_RESPONSE<br/>reported as UNKNOWN, never assumed OK"]
    B -- "Unreachable" --> E
```

<p align="center">
  <img src="assets/workflows/wf04.png" alt="WF04 workflow canvas" width="95%"><br>
  <sub>Canvas capture from the team's n8n instance; the sticky-note text is the working status note at capture time. The backend URL shown on the node is blurred.</sub>
</p>

This is the smallest workflow and an intentional one: it shows the same "unknown is not healthy" principle applied to infrastructure status. See [Status and limitations](#status-and-limitations) for what the backend endpoint currently returns.

---

## Workflow 05 — Smart Triage & Escalation Watcher

- **Business problem:** when an incident needs human review, a doctor should open it and already have a short, evidence-grounded brief, and an unacknowledged incident must not sit unnoticed.
- **Solution:** a scheduler that runs every 60 seconds on two independent paths. The **triage path** asks Gemini for a structured brief using only the incident context supplied by the backend, falls back to a deterministic brief if the AI is unavailable or invalid, and saves the result. The **escalation path** advances due escalation records through the backend using stable, idempotent request IDs.
- **Key features:** the model sees **only** the incident context (event payload, engine report, engine events, and the list of allowed `evidence_refs`) · closed JSON schema (`additionalProperties: false`, `confidence` in `0..1`, bounded array sizes) · prompt forbids diagnosis, treatment and invented facts and requires exact evidence-reference reuse · **deterministic fallback brief** (`confidence 0`, status `FALLBACK`, built only from stored incident metadata and context references) so the pipeline never stalls on an AI failure · **second, independent validation in the backend**, which rejects any `evidence_ref` that is not in the incident context · deterministic `request_id` per escalation stage (`escalation-<id>-<STAGE>`) so repeated calls cannot advance a record twice · every HTTP node has a 15 s timeout and continues on error.
- **Technologies:** n8n Schedule Trigger, AI Agent, Google Gemini chat model (`temperature 0.2`), Structured Output Parser, HTTP Request (Header Auth), Code, Sticky Notes.

<p align="center">
  <img src="assets/workflows/wf05.png" alt="WF05 workflow canvas: AI triage path and escalation path" width="95%"><br>
  <sub>Canvas capture from the team's n8n instance. Top: the AI triage path (Gemini, structured output, validation or deterministic fallback, save). Bottom: the independent escalation path. The backend URLs on the nodes are blurred.</sub>
</p>

```mermaid
flowchart TD
    T["Schedule<br/>every 60 s"] --> A["GET /triage/due"]
    T --> E["GET /escalations/due"]
    subgraph TRIAGE["AI triage path"]
        A --> B["Expand jobs"] --> C["GET triage-context<br/>incident + engine report + events<br/>+ allowed evidence_refs"]
        C --> D["Gemini agent<br/>structured brief"] --> V{"Valid shape?"}
        V -- "Yes" --> S["POST triage-brief"]
        V -- "No / AI failed" --> F["Deterministic fallback<br/>confidence 0 · FALLBACK"] --> S
        S --> BV["Backend re-checks every evidence_ref<br/>COMPLETED or FALLBACK"]
    end
    subgraph ESC["Escalation path"]
        E --> X["Expand due rows"] --> N["Build notification object<br/>request_id = escalation-ID-STAGE"] --> R["POST escalations/:id/advance<br/>REMINDER_1, ESCALATED, closed"]
    end
```

Triage brief schema produced by the agent:

```json
{
  "summary": "string",
  "findings": ["max 4 items"],
  "evidence_refs": ["max 6 items, each copied exactly from the supplied list"],
  "suggested_checks": ["max 3 items"],
  "confidence": 0.0,
  "limitations": ["must include: AI-generated summary for human medical review; not a diagnosis."]
}
```

**Why it is built this way**

- **Two independent validators.** The workflow checks shape and falls back; the backend independently checks that every evidence reference exists in the incident context. Neither trusts the other, and neither trusts the model.
- **Graceful degradation is a feature.** A fallback brief is clearly labelled (`FALLBACK`, confidence `0`) and says that human review is required, so a model outage degrades the brief, not the safety process.
- **n8n stays stateless.** The backend owns jobs, due times, idempotency and cancellation, so restarting n8n loses nothing and replaying a tick cannot double-escalate.

---

## Engineering Concepts Demonstrated

- **AI output verification:** model answers are checked against the data the model actually retrieved, not against the model's own claims.
- **Defence in depth:** prompt rules plus code enforcement plus a second validator in the backend.
- **Fail-closed design:** unknown, malformed or unverifiable input produces an explicit error or an `UNKNOWN`, never an optimistic default.
- **Data isolation:** one authorised astronaut per execution, enforced in the prompt, in the tool wiring and in the response validator.
- **Idempotency and acknowledgements:** outbox delivery with ACK echo, deterministic request IDs, no blind retry of state-changing calls.
- **Contract-first integration:** versioned (`schema_version: "1.0"`) request and response contracts, typed error codes, strict identity matching.
- **Graceful degradation:** deterministic fallback brief, independent AI-outage path, monitoring that does not depend on the assistant.
- **Human in the loop:** AI explains and summarises; medical review state changes only through an explicit, validated human action.
- **Provider-specific hardening:** string-encoded nullable scalars to work reliably with Gemini structured output, decoded back to the public contract in code.

---

## Interface Evidence

The dashboards were built by teammates; these captures show the platform the automation layer plugs into.

<p align="center">
  <img src="assets/screenshots/06-ai-health-assistant.png" alt="AI Health Assistant answering a cross-astronaut question with OUT_OF_SCOPE" width="92%"><br>
  <sub><b>WF02 in use.</b> The assistant for ASTRO_01 is asked about another astronaut and returns <code>OUT OF SCOPE</code> with no health data, the isolation guardrail working as designed.</sub>
</p>

<p align="center">
  <img src="assets/screenshots/07-incident-review.png" alt="Medical incidents with review status, AI triage and escalation state" width="92%"><br>
  <sub><b>WF03 and WF05 state in the incident list.</b> Engine event status and medical review status are shown separately; an acknowledged incident shows its WF05 escalation as cancelled; AI triage state (<code>PENDING</code>, <code>NOT_CREATED</code>) is tracked per incident.</sub>
</p>

<p align="center">
  <img src="assets/screenshots/05-medical-engine-analysis.png" alt="Medical engine analysis view" width="92%"><br>
  <sub><b>The data the workflows consume.</b> Engine assessment, anomaly information and trend context.</sub>
</p>

<details>
<summary><b>More screenshots</b></summary>

<br>

![Mission login](assets/screenshots/01-login.png)

![Workspace selection](assets/screenshots/02-workspace-selection.png)

![Astronaut dashboard](assets/screenshots/04-astronaut-dashboard.png)

</details>

**Demo video:** [`assets/demo.mp4`](assets/demo.mp4), a 55-second team demonstration recorded with an earlier version of the interface. Near the end, the AI assistant returns its evidence and the limitation lines (synthetic-data notice, missing freshness metadata, Earth-sync caveat) that the WF02 validation node appends.

---

## Verification

The workflows ship with an offline test harness that extracts the **real Code-node source and the real validation expressions** from the exported JSON and runs them in a Node `vm` sandbox with a minimal mock of the n8n runtime and synthetic data.

```bash
node tests/run-code-node-tests.js     # from this folder; no dependencies, Node 18+
# 64 passed, 0 failed
```

| Area | What is checked |
|---|---|
| All five exports | Inactive, no pinned data, no credential or instance IDs, every connection targets an existing node, one trigger per workflow, backend calls use the shared Header Auth credential |
| WF01 | Accepts a complete envelope; rejects wrong event type, mismatched IDs, score outside `0..1`, `needs_human_review` not true, bad `run` / `sequence`, padded IDs, bad timestamps; backend response accepted only with `200/201` and matching identity |
| WF02 request gate | Valid briefing and question; rejects empty questions, unknown request types, wrong schema version, padded or oversize IDs and questions |
| WF02 response validator | Fabricated `event_id`, fabricated timestamp, identity mismatches, wrong-astronaut tool data, one-tool `SUCCESS`, error payloads as evidence, missing evidence, summary and array limits, boolean-vs-string encoding, unparseable output, `OUT_OF_SCOPE` leakage, `UNAVAILABLE` mapping, stripped internal fields, AI-error branch |
| WF03 | Action allow-list; all three legal transitions; an illegal transition; `persisted`, timestamp and every identity field; all HTTP status mappings; no retry on the write node |
| WF04 | `IDLE`, `PENDING`, `PAUSED`; `CHECK_FAILED` and `INVALID_STATUS_RESPONSE` report `UNKNOWN` |
| WF05 | Valid brief passes through; malformed or missing AI output becomes a `FALLBACK` brief that only cites supplied references; tolerant job and escalation parsing; deterministic escalation `request_id`; prompt forbids diagnosis; output schema is closed |

To confirm the checks are meaningful, I also broke two validators on purpose in a scratch copy (disabling the evidence check and the `persisted` check); four tests failed, as they should.

**What this is not.** These are logic tests of the workflow code, not n8n executions. They do not call Gemini, the backend or any webhook, and they do not test the model's behaviour. A live end-to-end regression (see below) is still the right next step.

---

## Status and Limitations

This is a **hackathon prototype**, documented honestly:

- **Data and scope:** all data is synthetic. The system explains deviations from a personal baseline and routes them for human review; it does not diagnose, prescribe or replace medical judgement. Not affiliated with or endorsed by NASA.
- **Live testing:** the workflows were built and iterated against the team's running n8n instance (the exports were refreshed from it), and the screenshots and demo video show the platform in use. A formal end-to-end regression (live Gemini, backend downtime, replayed requests, concurrent escalations) was not completed; the offline checks above do not replace it. The sticky notes inside WF01–WF03 keep an integration checklist and recommend keeping those workflows inactive until it passes.
- **Inbound webhook authentication is not configured** on WF01–WF03 in the exports. The backend already sends an `x-api-key` header to the alert and review webhooks, but the Webhook nodes do not yet validate it. Add n8n Header Auth on the Webhook nodes and restrict network access before any exposure. Outbound calls from n8n to the backend do use a Header Auth credential.
- **WF05 does not deliver notifications.** It builds a notification object and advances the backend escalation state; it does not send email, SMS or push messages. It should not be described as a notification-delivery workflow until a delivery channel is added and tested.
- **WF04 reflects a prototype endpoint.** The backend's mission-connection endpoint currently returns fixed values (`ONLINE`, `CONNECTED`, `0`, `null`), so the snapshot demonstrates the validation logic rather than real link detection.
- **Gemini availability:** both agents use the model configured in their Gemini node (`models/gemini-3.5-flash-lite` in these exports); change it if your API key does not offer it. The assistant is an optional layer: core monitoring does not depend on it.
- **Environment:** exports use `http://host.docker.internal:4000` as the backend URL (Linux Docker needs `extra_hosts: ["host.docker.internal:host-gateway"]`). The canvas images of WF01–WF03 in `assets/workflows/` are from an earlier iteration; WF04 and WF05 are recent captures.

---

## Setup

1. **Import** the five files from [`workflows/`](workflows) into n8n (*Import from File*). Exports are inactive and contain no credential IDs.
2. **Create credentials:**
   - `ASTROHEALTH Backend Auth`, type *HTTP Header Auth*: header `x-api-key`, value equal to the backend's `API_KEY`. Assign it to every backend HTTP node.
   - A *Google Gemini (PaLM) API* credential for WF02 and WF05.
3. **Point the backend URL** at an address reachable from n8n. Default: `http://host.docker.internal:4000`. For example, for n8n running natively:
   ```bash
   sed -i 's#http://host.docker.internal:4000#http://127.0.0.1:4000#g' workflows/*.json
   ```
4. **Configure the backend** with the webhook URLs shown by n8n (production URLs): `HEALTH_ALERT_WEBHOOK_URL` (WF01), `HEALTH_ASSISTANT_WEBHOOK_URL` (WF02), `INCIDENT_REVIEW_WEBHOOK_URL` (WF03), and the same `API_KEY`. Optional timers: `WF05_REMINDER_DELAY_MINUTES` and `WF05_ESCALATION_DELAY_MINUTES` (default 5 each).
5. **Test with synthetic data only.** The dashboard's *Workflow Demo* panel can send a synthetic WF01 event, ask the assistant a question and run WF05 triage for a selected incident.
6. **Activate** WF01, WF02, WF03 and WF05 once credentials and failure paths are verified. WF04 stays manual.

> The full platform (engine, backend, dashboards) is the team's repository; these workflows depend on its backend contract, summarised in the table of workflows above.

---

## Team & Collaboration

ASTROHEALTH is a team project built for the NASA Space Apps Challenge 2026.

**My contribution (AI Automation & n8n)**

- Designed and built the five n8n workflows (WF01–WF05) and their request, response and error contracts.
- Designed both Gemini agents: system prompts, tool wiring, structured-output schemas, and the Gemini-specific encoding of nullable fields.
- Wrote the validation layer around the AI: evidence verification against the tool trace, astronaut isolation, identity echo checks, status-transition checks, deterministic fallback.
- Designed the failure paths, idempotency keys and the n8n/backend responsibility boundary.
- Wrote the offline test harness in this folder and this case study.

**Team contribution (not mine)**

- **Backend** (Node.js, SQLite): incidents, outbox, triage jobs, escalation timers, API (Abdelrahman Walid).
- **Dashboard** (React): medical-officer and astronaut interfaces (Ahmed).
- **Health Intelligence Engine** (Python): baselines, anomaly detection, event contract, synthetic telemetry (Mustafa Mohamed and the team).

The workflows were built against the contracts the team agreed; where the backend or engine behaviour matters, this document says so rather than claiming it.

---

## License

Released under the [MIT License](../LICENSE).
