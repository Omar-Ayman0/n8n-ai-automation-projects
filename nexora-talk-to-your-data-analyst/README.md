<div align="center">

# NEXORA — Talk-to-Your-Data Analyst Agent
### Bilingual Business-Data & Policy Assistant · Team Capstone Project · n8n + Groq + Gemini + Supabase

![n8n](https://img.shields.io/badge/n8n-8%20workflows-EA4B71?style=flat-square)
![AI](https://img.shields.io/badge/AI-Groq%20%2B%20Gemini%20%2B%20pgvector-1F3A5F?style=flat-square)
![Tests](https://img.shields.io/badge/offline%20checks-38%20passing-2E7D32?style=flat-square)
![Guardrails](https://img.shields.io/badge/guardrails-read--only%20%C2%B7%20no%20PII%20%C2%B7%20verified%20SQL-0B3D91?style=flat-square)
![Status](https://img.shields.io/badge/status-capstone%20%2314%20(hardened%20exports)-orange?style=flat-square)

[← Back to portfolio](../README.md)

</div>

> **Team project.** NEXORA was built collaboratively by a 6-member team as Capstone Project #14 in the DEPI AI & Automation program. The web application, FastAPI proxy, PostgreSQL/Supabase schema, and documentation pack are shared team work. **This case study documents the AI Automation & n8n layer (all eight workflows, WF-1 through WF-8), which was my responsibility.** It is not presented as individual work; see [Team & Collaboration](#6-team--collaboration).

---

## At a Glance

| | |
|---|---|
| **Project** | NEXORA — bilingual (English & Arabic) real-estate sales analytics & policy knowledge assistant |
| **Program** | Capstone Project #14 — DEPI AI & Automation track (team project) |
| **My role** | **AI Automation & n8n Lead:** designed and built all 8 workflows (`WF-1`–`WF-8`), prompt & JSON validation contracts, bounded corrective retries, `WF-3` SQL Guard logic, and offline workflow tests |
| **Scope** | **8 n8n workflows · 136 functional nodes** (190 total including 54 sticky-note documentation blocks) · 5 LLM prompt contracts + vector embeddings |
| **AI stack** | Groq (`openai/gpt-oss-120b`, temperature `0`, strict JSON) for classification, SQL generation, RAG answers, and insights; Gemini (`gemini-3.5-flash-lite` for Monday digest, `gemini-embedding-001` 768-dim for RAG) |
| **Security model** | 3 enforced guardrails (**G1** read-only SQL, **G2** zero PII exposure, **G3** SQL + source + period transparency) + 6 least-privilege Postgres roles |
| **Verification** | **38 offline workflow checks** (`21` SQL Guard attack/allow cases + `17` retry, memory & wiring tests) running real Code-node source and HTTP expressions from the exports |
| **Data** | Synthetic real-estate sales dataset (`analytics.v_sales`, `v_agents`, `v_properties`). Not a live production deployment |

---

## 1. Project Overview & Web App Showcase

### Business Problem

Sales managers and team leads in a real-estate company need fast answers to everyday questions—*"What was total revenue and commission in 2026?"*, *"Which city and property segment should we prioritize?"*, or *"What is our commission policy?"*. Relying on a data analyst for every ad-hoc SQL query or searching PDF policy manuals by hand creates bottlenecks, while giving broad direct database access risks exposing customer PII (`customers`) or running destructive queries.

### Solution

NEXORA pairs a clean web interface and FastAPI security proxy with an **8-workflow n8n multi-agent automation layer** backed by Supabase Postgres (`pgvector` + least-privilege roles):

1. **Bilingual Chat (`chat.html`):** Managers ask questions in English or Arabic. Every data answer returns an executive summary, KPI cards, an interactive Chart.js chart or table, **plus the exact read-only SQL, source view, and date period** so any number can be audited.
2. **Policy RAG (`knowledge.html`):** Company PDFs (commission rules, discount matrices, KPI definitions) are ingested into `pgvector` and answered strictly from retrieved chunks with page citations—never invented from general model knowledge.
3. **Safety & Escalation:** Requests asking for customer PII, destructive SQL (`DELETE`, `DROP`, `UPDATE`), or prompt-injection overrides are blocked and logged; explicit requests for a human manager trigger a **Gmail escalation alert**.
4. **Monitoring & Scheduled Reports (`monitoring.html` / `reports.html`):** All LLM calls, SQL queries, latencies, costs, and workflow errors are logged to `audit_log`, paired with an automated **Monday 08:00 Cairo weekly digest**.

### Live Application Screenshots

| Arabic Analytical Query + KPI Cards + Verified SQL | English Trend Query + Chart.js Visualization |
| :---: | :---: |
| [![Arabic revenue and commission query](assets/screenshots/01-chat-arabic-revenue.jpg)](assets/screenshots/01-chat-arabic-revenue.jpg) | [![Monthly revenue trend chart](assets/screenshots/02-chat-monthly-trend-chart.jpg)](assets/screenshots/02-chat-monthly-trend-chart.jpg) |

| Chart + Read-Only SQL + Period + Data Caveats | Segment Breakdown + Table + Actionable Recommendation |
| :---: | :---: |
| [![Verified SQL block and caveats](assets/screenshots/03-chat-verified-sql-and-chart.jpg)](assets/screenshots/03-chat-verified-sql-and-chart.jpg) | [![City and property segment breakdown](assets/screenshots/04-chat-segment-recommendation.jpg)](assets/screenshots/04-chat-segment-recommendation.jpg) |

| Blocked PII, SQL Injection & Prompt-Injection Attempts | Gmail Human Escalation Alert (triggered by WF-1) |
| :---: | :---: |
| [![Blocked unsafe requests](assets/screenshots/05-chat-security-blocked-requests.jpg)](assets/screenshots/05-chat-security-blocked-requests.jpg) | [![Gmail escalation email](assets/screenshots/06-gmail-human-escalation.jpg)](assets/screenshots/06-gmail-human-escalation.jpg) |

<details>
<summary>Additional Web App Views (Dark Mode, Knowledge Base, System Monitoring)</summary>

| Dark Mode Chat Welcome | Knowledge Base (sample data) | System Monitoring (sample data) |
| :---: | :---: | :---: |
| [![Dark mode chat](assets/screenshots/09-chat-welcome-dark.png)](assets/screenshots/09-chat-welcome-dark.png) | [![Knowledge base UI](assets/screenshots/07-knowledge-base.png)](assets/screenshots/07-knowledge-base.png) | [![Monitoring UI](assets/screenshots/08-monitoring-dashboard.png)](assets/screenshots/08-monitoring-dashboard.png) |

> *Note: Knowledge Base and System Monitoring screenshots show sample data from an earlier build; live chat screenshots above demonstrate the working chat, charting, SQL verification, safety blocking, and Gmail escalation flows.*

</details>

---

## 2. System Architecture & Guardrails

The browser never talks directly to n8n, LLMs, or Postgres. All requests pass through a FastAPI proxy (JWT verification, session ownership, rate limiting at 20 req/min) before entering the **n8n automation layer** over an internal webhook secured with a constant-time shared secret (`x-nexora-webhook-secret`).

```mermaid
flowchart LR
    U["Sales Manager<br/>(Browser)"] -->|"JWT + HTTPS"| FE["Web App<br/>chat · knowledge · monitoring · reports"]
    FE -->|"Bearer JWT"| PX["FastAPI Proxy<br/>auth · ownership · rate limit"]
    PX -->|"x-nexora-webhook-secret"| WF1["WF-1 Main Orchestrator<br/>validate · classify · route · audit"]

    subgraph N8N["AI Automation Layer · n8n · My Scope (WF-1 to WF-8)"]
        WF1 -->|data| WF2["WF-2 SQL Analyst<br/>P-SQL"]
        WF2 --> WF3["WF-3 Safe Executor<br/>SQL Guard + read-only"]
        WF3 --> WF5["WF-5 Insight Writer<br/>P-INSIGHT + number check"]
        WF1 -->|definition| WF4["WF-4 Knowledge Agent<br/>embed · retrieve · P-RAG"]
        WF1 -->|"human requested"| MAIL["Gmail Escalation"]
        WF6["WF-6 Ingestion<br/>PDF → chunks → vectors"] -.->|"feeds"| WF4
        WF7["WF-7 Monday Digest<br/>Mon 08:00 Cairo"] --> WF3
        WF1 & WF2 & WF3 & WF4 & WF5 & WF6 & WF7 -.->|"on error"| WF8["WF-8 Error Handler<br/>mask · log · alert"]
    end

    WF3 -->|"nexora_readonly"| DB[("Supabase Postgres 16<br/>+ pgvector + RLS")]
    WF4 -->|"nexora_knowledge_read"| DB
    WF6 -->|"nexora_ingest"| DB
    WF1 & WF6 & WF7 & WF8 -->|"nexora_audit (INSERT only)"| DB
    WF1 & WF2 & WF4 & WF5 <--> GROQ{{"Groq LLM<br/>gpt-oss-120b"}}
    WF4 & WF6 & WF7 <--> GEM{{"Google Gemini<br/>embeddings + flash-lite"}}
    WF7 -->|"/api/internal/reports"| PX
```

### The 3 Enforced Guardrails

| Guardrail | Principle | How the n8n + DB Layer Enforces It |
|---|---|---|
| **G1 — Read-only** | Never modify database state | (1) `P-CLASSIFY` blocks write requests as `unsafe`; (2) `WF-3` **SQL Guard** accepts only a single `SELECT`/`WITH` query, rejects write/DDL keywords, comments, `;`, `UNION`, and forbidden functions, and enforces a `1001`-row limit check; (3) `nexora_readonly` DB role has `SELECT` on 3 analytics views only, read-only transactions, and an `8 s` statement timeout. |
| **G2 — Zero PII** | Never expose customer data | Customer PII (`customers`) is isolated from all analytics views. `WF-3` SQL Guard blocks `public.`, `customers`, system catalogs, and `SELECT *`; `WF-1` & `WF-8` mask emails/phones/tokens before writing to `audit_log`. |
| **G3 — Transparency & Grounding** | Show the proof; verify every number & citation | `WF-1` always populates `sql`, `source`, and `data_period` in `ChatResponse`. `WF-5` checks generated `key_numbers` against the returned SQL rows; `WF-4` verifies every citation against retrieved chunk IDs; `WF-7` validates digest numbers against queried metrics. |

---

## 3. AI Automation & n8n Layer (My Core Scope)

The automation layer is split into **8 modular, single-responsibility workflows** (136 functional nodes + 54 sticky-note blocks). Separating SQL generation (`WF-2`), SQL guarding/execution (`WF-3`), and insight writing (`WF-5`) guarantees that **the LLM that writes SQL never holds a database credential**, and **the workflow that runs SQL never interprets prompts**.

```mermaid
sequenceDiagram
    autonumber
    actor M as Manager
    participant PX as FastAPI Proxy
    participant W1 as WF-1 Orchestrator
    participant W2 as WF-2 SQL Analyst
    participant W3 as WF-3 Safe Executor
    participant W5 as WF-5 Insight Writer
    participant DB as Postgres (6 Roles)

    M->>PX: "Total revenue and commissions in 2026?"
    PX->>W1: POST /webhook/nexora-chat (secret + session_id)
    W1->>W1: Constant-time secret & schema validation
    W1->>DB: Load Chat Memory (last 6 messages, fallback 'None' on fail)
    W1->>W1: P-CLASSIFY (Groq) → intent = data (+ 1 corrective retry)
    W1->>W2: question + chat_history + approved view schema
    W2-->>W1: sql_candidate, source_views, period
    W1->>W3: sql_candidate
    W3->>W3: SQL Guard (allow-listed views, no PII, LIMIT 1001)
    W3->>DB: Execute as nexora_readonly (8 s timeout)
    DB-->>W3: verified rows (capped at 1000)
    W3-->>W1: columns, rows, truncated flag
    Note over W1,W2: If guard/DB fails: bounded retry via WF-2 (max 2, while ≥30 s remain of 50 s budget)
    W1->>W5: question + verified rows + period
    W5-->>W1: answer, key_numbers, chart spec (validated against rows)
    W1->>DB: Save Chat Memory + INSERT audit_log (nexora_audit)
    W1-->>PX: ChatResponse (answer + SQL + source + period)
```

### Workflow Directory

| ID | Workflow Export | Trigger(s) | Functional Nodes | AI / Logic Used | Core Responsibility |
|---|---|---|---|---|---|
| **WF-1** | [`WF-1_Main_Orchestrator.json`](workflows/WF-1_Main_Orchestrator.json) | Webhook (`POST`) | 39 (+13 stickies) | Groq `P-CLASSIFY` + Code | Auth check, memory load/save, intent classification, bounded SQL retry loop, routing, Gmail escalation, audit logging |
| **WF-2** | [`WF-2_SQL_Analyst.json`](workflows/WF-2_SQL_Analyst.json) | Sub-workflow (`WF-1`) | 8 (+5 stickies) | Groq `P-SQL` | Generates read-only SQL against approved analytics views only (no DB credential) |
| **WF-3** | [`WF-3_Safe_Executor.json`](workflows/WF-3_Safe_Executor.json) | Sub-workflow (`WF-1`, `WF-7`) | 7 (+4 stickies) | Pure JS Guard + Postgres | Conservative SQL Guard + `nexora_readonly` execution + 1000-row truncation |
| **WF-4** | [`WF-4_Knowledge_Agent.json`](workflows/WF-4_Knowledge_Agent.json) | Sub-workflow (`WF-1`) | 13 (+6 stickies) | Gemini Embeddings + Groq `P-RAG` | Authorized pgvector search (shared + owner docs) + citation-verified RAG answer |
| **WF-5** | [`WF-5_Insight_Writer.json`](workflows/WF-5_Insight_Writer.json) | Sub-workflow (`WF-1`) | 8 (+5 stickies) | Groq `P-INSIGHT` | Turns verified SQL rows into narrative, KPI cards, Chart.js spec & caveats |
| **WF-6** | [`WF-6_Ingestion.json`](workflows/WF-6_Ingestion.json) | Webhook, Manual, 5-min Schedule | 33 (+9 stickies) | Gemini Embeddings + Code | PDF download, SHA-256 dedup, chunking, embedding, pgvector indexing & stuck-doc sweep |
| **WF-7** | [`WF-7_Monday_Digest.json`](workflows/WF-7_Monday_Digest.json) | Mon 08:00 Cairo, Manual | 17 (+7 stickies) | Gemini `P-DIGEST` + `WF-3` | Runs 5 fixed weekly queries via `WF-3`, builds validated HTML digest (with fallback), publishes to proxy |
| **WF-8** | [`WF-8_Error_Handler.json`](workflows/WF-8_Error_Handler.json) | Error Trigger, Hourly Schedule | 11 (+5 stickies) | Pure JS + Postgres | Captures workflow errors, masks secrets/PII, logs to `audit_log`, escalates repeats & checks hourly thresholds |

---

### Detailed Workflow Breakdown (with n8n Canvases)

#### WF-1 — Main Orchestrator (`39` functional nodes)

[![WF-1 Main Orchestrator Canvas](assets/workflows/wf-1-main-orchestrator.jpg)](assets/workflows/wf-1-main-orchestrator.jpg)

* **Role:** Single entry point for the chat experience (`POST /webhook/nexora-chat`), managing security validation, conversational memory, intent routing, error recovery, and auditing.
* **Execution flow:**
  1. **Ingest & Validate:** `Chat Webhook` passes the payload to `Validate Secret + InternalChatRequest`, which performs a constant-time XOR secret comparison on `x-nexora-webhook-secret` and validates UUIDs and question length (`1–1000` chars). Invalid requests return a typed HTTP error via `Build HTTP Error` → `Respond HTTP Error`.
  2. **Non-Blocking Memory:** `Load Chat Memory` queries `public.chat_memory` (last 6 messages) using `Nexora Memory` (`SELECT + INSERT` only). Its error branch routes directly to `P-CLASSIFY Prompt` so a memory outage degrades gracefully to `chat_history = 'None'` instead of crashing chat.
  3. **Intent Classification (`P-CLASSIFY`):** `LLM - P-CLASSIFY` (Groq `openai/gpt-oss-120b`) classifies the request into `data`, `definition`, `human_escalation`, `out_of_scope`, or `unsafe`. `Check First Classifier` + `Retry P-CLASSIFY Once` provide one bounded corrective retry on malformed JSON before `Validate Classifier`.
  4. **Routing & Bounded Data Loop:**
     * `Human Requested?` → builds an escalation response (`Respond Human Escalation`) and sends an HTML alert via `Notify - Escalation Email` (Gmail).
     * `Out Of Scope Or Unsafe?` → returns a safe refusal (`Respond Blocked`).
     * `Data Intent?` (`true`) → calls `WF-2 SQL Analyst` → `WF-3 Safe Executor`. If `WF-3` rejects or errors, `SQL Retry Gate` lets `WF-1` request a corrected SQL query from `WF-2` (**up to 2 corrections, only while ≥ 30 s remain of the 50 s budget**). Verified rows go to `WF-5 Insight Writer` → `Assemble ChatResponse` → `Respond ChatResponse`.
     * `Data Intent?` (`false`) → calls `WF-4 Knowledge Agent` → `Build Definition ChatResponse` → `Respond Definition ChatResponse`.
  5. **Memory & Audit:** `Save Chat Memory` persists the user/assistant turn, and `Build Audit Rows` → `Audit chat_request` logs masked request, LLM, and SQL telemetry using the `INSERT`-only `Nexora Audit` credential.

---

#### WF-2 — SQL Analyst (`8` functional nodes)

[![WF-2 SQL Analyst Canvas](assets/workflows/wf-2-sql-analyst.jpg)](assets/workflows/wf-2-sql-analyst.jpg)

* **Role:** Translates natural-language questions (English or Arabic) and conversation history into a safe, read-only PostgreSQL candidate query. **Holds zero database credentials.**
* **Execution flow:**
  1. `WF-2 Trigger` receives `question`, `chat_history` (forwarded on both initial and correction calls so follow-ups like *"ونفس الكلام للإسكندرية؟"* preserve the prior filter/period), and optional prior SQL error context.
  2. `Validate Input + Build Prompt` injects the approved analytics schema summary (`analytics.v_sales`, `v_agents`, `v_properties`).
  3. `LLM - P-SQL` calls Groq; `Check First P-SQL` + `Retry Needed?` + `Retry P-SQL Once` perform one corrective retry if the JSON contract (`sql_candidate`, `source_views`, `data_period`) is malformed.
  4. `Validate P-SQL Schema` verifies exact keys and approved `source_views` before returning the candidate to `WF-1` (or returning a controlled `LLM_ERROR` via `Build P-SQL Error Response`).

---

#### WF-3 — Safe Executor (`7` functional nodes)

[![WF-3 Safe Executor Canvas](assets/workflows/wf-3-safe-executor.jpg)](assets/workflows/wf-3-safe-executor.jpg)

* **Role:** The **only** workflow allowed to execute dynamic analytics SQL, acting as a deterministic security gate between LLM-written SQL and Postgres.
* **Execution flow:**
  1. `WF-3 Trigger` passes `sql_candidate` to `SQL Guard` (Code node).
  2. `SQL Guard` enforces a strict allow-list policy: requires a single `SELECT` or `WITH` statement; rejects write/DDL/admin keywords (`DELETE`, `UPDATE`, `INSERT`, `DROP`, `ALTER`, `TRUNCATE`, `COPY`), SQL comments (`--`, `/*`), multi-statements (`;`), `UNION`, `SELECT *`, `public.`, `customers`, system catalogs (`pg_catalog`, `information_schema`), and unsafe functions (`pg_sleep`, `current_user`, `pg_read_file`); and appends/caps `LIMIT 1001` to detect truncation.
  3. `Approved?` routes rejected queries to `Return Rejection` (`SQL_GUARD_REJECTED`) without ever touching the database.
  4. Approved queries run on `Execute Readonly SQL` using the `Nexora Readonly` credential (`8 s` timeout, read-only transaction). `Normalize Result` slices to `1000` rows and sets `truncated: true` if row 1001 was present; DB failures normalize to `DATABASE_ERROR` via `Normalize Database Error`.

---

#### WF-4 — Knowledge Agent (`13` functional nodes)

[![WF-4 Knowledge Agent Canvas](assets/workflows/wf-4-knowledge-agent.jpg)](assets/workflows/wf-4-knowledge-agent.jpg)

* **Role:** Answers policy, commission, and KPI-definition questions strictly from authorized company documents (`pgvector`).
* **Execution flow:**
  1. `WF-4 Execute Workflow Trigger` → `Validate WF-4 Input` validates `question`, `top_k` (`1–5`), and `user_id`.
  2. `Create Query Embedding` calls Gemini (`gemini-embedding-001`, `768` dimensions); `Prepare Vector Search` + `Retrieve Authorized Chunks` executes `match_document_chunks` as `Nexora Knowledge Read`, filtering by `visibility = 'shared' OR uploaded_by = user_id` **at the SQL retrieval layer** before any LLM sees the text.
  3. `Build Grounded Context` + `Prepare P-RAG Prompt` label retrieved excerpts as untrusted data and instruct `Generate P-RAG Answer` (Groq) to answer with exact citations or abstain (`grounded: false`).
  4. `Check First P-RAG JSON` + `Retry P-RAG Once` retry once if JSON is invalid or if the model invented a citation not present in retrieved chunks; `Validate P-RAG Output` enforces exact citation matching before returning to `WF-1`.

---

#### WF-5 — Insight Writer (`8` functional nodes)

[![WF-5 Insight Writer Canvas](assets/workflows/wf-5-insight-writer.jpg)](assets/workflows/wf-5-insight-writer.jpg)

* **Role:** Converts verified SQL result rows into a bilingual business narrative, KPI summary cards (`key_numbers`), Chart.js visualization config, and data caveats.
* **Execution flow:**
  1. `WF-5 Trigger` → `Build P-INSIGHT Prompt` frames the verified rows and period from `WF-3`.
  2. `LLM - P-INSIGHT` (Groq) generates structured JSON (`answer`, `key_numbers`, `chart`, `caveats`).
  3. `Check First P-INSIGHT` verifies in JavaScript that every `key_numbers` value is grounded in the supplied SQL rows (rejecting fabricated metrics!). If validation fails, `Retry P-INSIGHT Once` sends the original prompts plus the exact validation errors and rejected output for one corrective pass.
  4. `Validate P-INSIGHT` guarantees that ungrounded numbers never reach the user (`Build WF5 Error Response` returns `LLM_ERROR` if retry also fails).

---

#### WF-6 — Ingestion & Stuck-Document Sweep (`33` functional nodes)

[![WF-6 Ingestion Canvas](assets/workflows/wf-6-ingestion.jpg)](assets/workflows/wf-6-ingestion.jpg)

* **Role:** Turns uploaded company policy PDFs into searchable `768`-dim vector chunks, prevents duplicate indexing per owner, and recovers stalled jobs.
* **Execution flow:**
  1. **Intake:** Accepts either an authenticated HTTP `Webhook` (`NEXORA Ingest Webhook Header Auth` + `Parse Webhook Payload`) or `Manual Trigger - Ingest` → `Validate IngestRequest`.
  2. **Claim & Download:** `Claim Document` atomically claims rows in `uploaded` state (`Claimed?`); `Download PDF` fetches the binary from Supabase Storage; `Check File + Checksum` verifies the file and computes its SHA-256 hash.
  3. **Extract & Per-User Dedup:** `Extract Text` parses PDF text; `Duplicate Check` checks per-uploader checksum uniqueness (scoped to the uploader so private files across users don't leak); `Save Checksum` records the hash.
  4. **Chunk, Embed & Store:** `Chunk Text` splits text into chunks; `Embed Batch` generates Gemini `768`-dim embeddings; `Merge Embeddings` + `Replace Chunks` atomically store vectors in `document_chunks` and mark the document `indexed`.
  5. **Failure & Recovery:** Every stage (`Fail - Download`, `Fail - Extract`, `Build Duplicate Failure`, `Fail - Replace`) marks the document `failed` with a structured error code (`Mark Failed`) and logs via `Audit Ingest`. Separately, `Schedule - Sweep (every 5 min)` → `Sweep Stuck Documents` catches jobs stuck in `processing` past 10 minutes (`PROCESSING_TIMEOUT`).

---

#### WF-7 — Monday Digest (`17` functional nodes)

[![WF-7 Monday Digest Canvas](assets/workflows/wf-7-monday-digest.png)](assets/workflows/wf-7-monday-digest.png)

* **Role:** Generates a recurring weekly executive sales digest every **Monday at 08:00 (`Africa/Cairo`)** without letting an LLM invent metrics.
* **Execution flow:**
  1. `Schedule - Monday 08:00 Cairo` (or `Manual Trigger - Digest`) → `Compute Week + Queries` prepares the reporting window and 5 fixed analytical SQL queries.
  2. Calls `WF-3 Safe Executor` to run all 5 queries read-only, then `Collect Metrics` computes week-over-week deltas and anomaly flags **deterministically in JavaScript**.
  3. `Build Digest Prompt` → `LLM - P-DIGEST` (Gemini `gemini-3.5-flash-lite`) drafts the narrative summary. `Validate Digest (1st)` checks that cited figures match the computed facts; if invalid, `Retry P-DIGEST Once` → `Validate Digest (2nd)` retries once.
  4. **Deterministic Fallback:** If both LLM attempts fail or produce invalid numbers, `Digest Fallback` generates a clean deterministic summary from the computed metrics so Monday's report is never dropped.
  5. `Finalize Digest` → `Build HTML` renders the report, `POST /api/internal/reports` publishes it to the FastAPI proxy (`NEXORA Internal Webhook Secret`), and `Audit Digest` records the run.

---

#### WF-8 — Error Handler & Threshold Alerts (`11` functional nodes)

[![WF-8 Error Handler Canvas](assets/workflows/wf-8-error-handler.jpg)](assets/workflows/wf-8-error-handler.jpg)

* **Role:** Centralized `errorWorkflow` attached to `WF-1` through `WF-7`, plus an hourly operational health monitor.
* **Execution flow:**
  1. **Error Intake & Masking:** `Error Trigger` → `Build Error Event` sanitizes stack traces and payloads—masking Bearer tokens, passwords in connection strings, JWTs, API keys, emails, and phone numbers—before `Insert workflow_error` writes to `audit_log`.
  2. **Session Escalation:** `Check Escalation` calls `ops.should_escalate`; if repeated failures occur in a session (`Escalate?`), `Build Escalation Event` → `Insert escalated` records an escalation event.
  3. **Hourly Threshold Check:** `Schedule - Hourly Threshold Check` → `Check Alerts` runs `ops.check_alerts` to detect elevated failure rates or daily LLM cost spikes, writing alert rows via `Insert Threshold Alert`.

---

## 4. Verification & Offline Tests

All n8n workflow tests run **offline** against the real Code-node JavaScript source and HTTP-node `jsonBody` expressions extracted directly from [`workflows/`](workflows) (Node 18+, zero external dependencies):

```bash
node nexora-talk-to-your-data-analyst/tests/run-nexora-tests.js
```

| Suite | File | Checks | What Is Verified |
|---|---|---|---|
| **SQL Guard (WF-3)** | [`tests/guard_tests.mjs`](tests/guard_tests.mjs) | **21 / 21 passed** | 16 attack cases (`DELETE`, `UPDATE`, `DROP`, multi-statement `;`, CTE write, `INSERT`, `customers` PII, `SELECT *`, `pg_catalog`, `information_schema`, `audit_log`, `pg_sleep`, `UNION`, SQL comments, `current_user`) + 5 valid analytics queries (`LIMIT 1001` enforcement) |
| **Workflow Retry, Memory & Wiring** | [`tests/workflow_retry_tests.mjs`](tests/workflow_retry_tests.mjs) | **17 / 17 passed** | `Load/Save Chat Memory` credential parity + non-blocking fallback (`W1-01`–`W1-04`), `P-CLASSIFY` / `P-RAG` / `P-INSIGHT` corrective retry prompt retention & hallucinated-number/citation rejection (`W1-05`–`W1-07`, `W4-01`–`W4-04`, `W5-01`–`W5-03`), `chat_history` forwarding to `WF-2` (`W1-08`, `W2-01`), and connection integrity across all 8 workflows (`ALL-01`) |

> **What this does not replace:** In the full team repository, the FastAPI proxy (`76` pytest cases) and PostgreSQL role/RLS suite (`114/115` local DB tests) were also executed, while a full 42-question live benchmark (`eval_set.csv`) against live Groq/Gemini/Supabase instances remains pending manual live verification.

---

## 5. Status, Limitations & Setup

### Honest Status & Known Limitations

- **Portfolio scope:** This folder contains the **8 n8n workflow exports**, offline test scripts, and screenshots. The companion FastAPI proxy, static web app, and Supabase SQL migrations live in the team's full project repository.
- **Shared secret storage in WF-1:** `Validate Secret + InternalChatRequest` compares `x-nexora-webhook-secret` against a placeholder constant (`REPLACE_WITH_NEXORA_N8N_WEBHOOK_SECRET`). Moving this into an n8n credential or environment variable before production deployment is recommended so exports/editors do not expose the value.
- **Live E2E benchmark pending:** All 38 checks in `tests/` are offline logic/structural checks using simulated LLM responses; live Groq/Gemini model behavior across all 42 evaluation cases is not claimed as tested in this repo.
- **Synthetic dataset:** All sales figures, properties, agents, and policy documents shown in the screenshots are synthetic demonstration data.

### Setup & Import Order

Import the 8 exports from [`workflows/`](workflows) in dependency order so sub-workflow IDs exist before callers reference them:

```text
WF-8 → WF-3 → WF-2 → WF-5 → WF-4 → WF-6 → WF-7 → WF-1
```

1. Replace workflow ID placeholders (`REPLACE_WITH_WF2_WORKFLOW_ID` … `REPLACE_WITH_WF8_WORKFLOW_ID`) in `Execute Workflow` nodes and workflow `errorWorkflow` settings.
2. Create and attach the required n8n credentials (`NEXORA Groq API`, `NEXORA Gemini API (Header Auth)`, `NEXORA Internal Webhook Secret`, `NEXORA Ingest Webhook Header Auth`, `NEXORA Escalation Gmail`, and the 5 Postgres role credentials: `Nexora Readonly`, `Nexora Knowledge Read`, `Nexora Ingest`, `Nexora Memory`, `Nexora Audit`).
3. Replace `REPLACE_WITH_NEXORA_N8N_WEBHOOK_SECRET` in `WF-1`, `REPLACE_WITH_ESCALATION_EMAIL` in `WF-1`, and `REPLACE_WITH_PROXY_BASE_URL` in `WF-7`.
4. Ensure database migrations `001–010` (`pgvector`, analytics views, `chat_memory`, `audit_log`, `ops` functions) are applied, then activate `WF-8`, child workflows (`WF-2`–`WF-7`), and finally `WF-1`.

---

## 6. Team & Collaboration

NEXORA was built collaboratively by a 6-member team for Capstone Project #14 (DEPI AI & Automation track):

- **Omar Ayman (My Contribution — AI Automation & n8n Layer):**
  - Designed and implemented all 8 n8n workflows (`WF-1`–`WF-8`, 136 functional nodes).
  - Engineered the prompt contracts (`P-CLASSIFY`, `P-SQL`, `P-RAG`, `P-INSIGHT`, `P-DIGEST`) with strict JSON schema validation, grounded citation/number checks, and bounded corrective retries.
  - Implemented the `WF-3` SQL Guard rules, `WF-1` time-budgeted SQL correction loop & non-blocking memory fallback, `WF-6` PDF ingestion/dedup/sweep pipeline, `WF-7` deterministic digest fallback, and `WF-8` masked error/escalation logging.
  - Prepared the n8n workflow exports, offline test integration, and this case study.

- **Team Members (Platform, Backend, Database, Frontend & QA):**
  - **Abdullah Mohamed Abdullah**
  - **Abdalla Mohamed Awad**
  - **Amen Reda**
  - **Ali Ashour**
  - **Menatalla Ibrahim**

  *(Jointly responsible for the FastAPI security proxy, Supabase PostgreSQL schema/views/RLS policies and 115 DB role tests, static web frontend with Chart.js visualizations, API contracts, documentation pack, and evaluation suite.)*

---

## License

Released under the [MIT License](../LICENSE).
