<p align="center">
  <img src="assets/portfolio-hero.svg" alt="Omar Ayman — AI Automation Engineering Portfolio" width="100%">
</p>

# Omar Ayman Fathi — AI Automation Engineering Portfolio

**AI Automation Engineer | n8n Workflow Automation | API Integrations**

A curated collection of n8n workflows covering AI agents, RAG, human-in-the-loop approvals, signed-webhook integrations and business-process automation. Each project folder contains the importable workflow export, an architecture diagram and documentation of the design, setup, limitations and status.

[![n8n](https://img.shields.io/badge/n8n-workflow%20automation-EA4B71?style=flat-square)](#) [![AI Agents](https://img.shields.io/badge/AI-agents%20%26%20RAG-1F3A5F?style=flat-square)](#) [![License](https://img.shields.io/badge/license-MIT-lightgrey?style=flat-square)](#)

## About

I am a Computer Science student at Kafr El-Sheikh University (Egypt) and an early-career AI Automation Engineer. I design n8n workflows, integrate REST APIs and business systems, and apply LLMs and AI agents to operational problems. I work as a freelance automation consultant and am an AI Automation trainee and team lead in the Digital Egypt Pioneers Initiative (DEPI).

**Open to:** junior AI automation and n8n developer roles, workflow automation and AI integration positions, technical internships, AI and automation scholarships, and freelance automation projects.

**What this repository shows:** hands-on workflow architecture, AI agent design with prompt-level safeguards **and code that verifies AI output**, human-in-the-loop decisions, webhook security, data-handling logic in JavaScript, and honest documentation of known limitations.

## Technical Skills

| Area                  | Demonstrated in this repository                                                                                                                                                             |
|-----------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Workflow automation   | n8n, schedule and webhook triggers, Google Sheets and Drive triggers, error-handling paths, retries, loops, idempotency keys, typed error responses, centralized error/threshold alerting |
| AI and LLMs           | AI Agent nodes, tool-calling agents, multi-agent (supervisor) design, multi-workflow SQL/RAG orchestration, structured output parsing, evidence & number verification of AI output, bounded corrective retries, deterministic fallback, model fallback, Google Gemini, Groq, OpenRouter, prompt design |
| RAG                   | Supabase vector store (`pgvector`), Gemini embeddings (`768`-dim), owner/shared access-filtered retrieval, Drive & PDF-ingestion pipelines |
| APIs and integrations | Telegram Bot API, Gmail, Google Sheets, Google Drive, Google Calendar, Microsoft Outlook, Airtable, SerpApi, WooCommerce webhooks, Google Apps Script web apps, HMAC signature verification, REST with header authentication, PostgreSQL least-privilege roles |
| Programming           | JavaScript (n8n Code nodes), regular expressions                                                                                                                                            |

Further skills (such as Python) are listed on my CV and are not part of the workflows in this repository.

## Featured Projects

### 1. NEXORA — Talk-to-Your-Data Analyst Agent — Flagship Team Project

> Built by a 6-member team as Capstone Project #14 in the DEPI AI & Automation program (with Abdullah Mohamed Abdullah, Abdalla Mohamed Awad, Amen Reda, Ali Ashour, and Menatalla Ibrahim). The web app, FastAPI proxy, and PostgreSQL schema are team work; **I was responsible for the AI Automation & n8n layer: all eight workflows (`WF-1`–`WF-8`), prompt & validation contracts, SQL Guard logic, and offline workflow tests**. See [Team & Collaboration](nexora-talk-to-your-data-analyst/README.md#6-team--collaboration). It is not presented as individual work.

- **Business problem:** Sales managers need instant answers from real-estate sales data and PDF policy manuals (in English or Arabic) without waiting on an analyst, yet giving an LLM direct database access risks data modification or leaking customer PII.
- **Solution:** An 8-workflow n8n multi-agent automation layer behind a JWT-authenticated FastAPI proxy and web app. `WF-1` validates requests, loads chat memory, classifies intent (`P-CLASSIFY`), and routes to `WF-2 → WF-3 → WF-5` (SQL generation, read-only SQL Guard execution, and grounded business insights with KPI cards & charts) or `WF-4` (owner/shared `pgvector` RAG with page citations), alongside `WF-6` (PDF ingestion), `WF-7` (Monday weekly digest), and `WF-8` (masked error handler & alerts).
- **Key features:** 8 workflows (136 functional nodes); strict separation of duties (the SQL-writing LLM in `WF-2` holds zero DB credentials; `WF-3` is the sole read-only executor); SQL Guard allow-list + `1000`-row cap; bounded corrective retries on invalid JSON/citations/numbers; deterministic digest fallback; Gmail human-escalation alerts; non-blocking `chat_memory` fallback; `INSERT`-only audit logging.
- **Verification:** 38 offline checks (`21` SQL Guard attack/allow cases + `17` workflow retry, memory & wiring tests) running real workflow code and expressions outside n8n (not live executions; 42-case live eval pending).
- **Technologies:** n8n, Groq (`openai/gpt-oss-120b`), Google Gemini (`gemini-3.5-flash-lite`, `gemini-embedding-001`), Supabase PostgreSQL + `pgvector` (6 least-privilege roles), Gmail, JavaScript. Platform context: FastAPI proxy, static HTML/JS + Chart.js web app (team work).

```mermaid
flowchart LR
    A["Web App + FastAPI Proxy<br/>JWT · rate limit"] --> B["WF-1<br/>Orchestrator + Memory"]
    B -->|data| C["WF-2 SQL Analyst<br/>no DB creds"] --> D["WF-3 Safe Executor<br/>SQL Guard + readonly"] --> E["WF-5 Insight Writer<br/>numbers checked"]
    B -->|definition| F["WF-4 Knowledge Agent<br/>pgvector + citations"]
    B -->|escalation| G["Gmail Alert"]
    H["WF-6 Ingestion<br/>PDF → vectors"] -.-> F
    I["WF-7 Monday Digest"] --> D
    B & C & D & E & F & H & I -.->|"on error"| J["WF-8 Error Handler"]
```

[![NEXORA Bilingual Chat with Verified SQL and KPI Cards](nexora-talk-to-your-data-analyst/assets/screenshots/01-chat-arabic-revenue.jpg)](nexora-talk-to-your-data-analyst/assets/screenshots/01-chat-arabic-revenue.jpg)

[**Read the full case study →**](nexora-talk-to-your-data-analyst/README.md) · [Workflow canvases](nexora-talk-to-your-data-analyst/README.md#detailed-workflow-breakdown-with-n8n-canvases) · [Offline tests](nexora-talk-to-your-data-analyst/tests/run-nexora-tests.js)

* * *

### 2. ASTROHEALTH — NASA Space Apps Challenge 2026 — Team Project

> Built by a team for the NASA Space Apps Challenge. The engine, backend and dashboards are team work; **I was responsible for the AI Automation layer: all five n8n workflows and both Gemini agents**. See the [Team & Collaboration](astrohealth-nasa-space-apps/README.md#team--collaboration) section. It is not presented as individual work, and it is not affiliated with or endorsed by NASA.

- **Business problem:** In a crew health-monitoring system, an LLM that invents a number or mixes up two astronauts is unacceptable, yet medical officers still need fast, readable explanations and reliable incident handling.
- **Solution:** An n8n automation layer between a health-intelligence engine and a medical-officer dashboard. It validates engine events into incidents, answers doctor questions with an evidence-verified Gemini assistant, generates AI triage briefs, applies state-checked review decisions and drives escalation timers. Design principle: **the AI explains, it never decides, diagnoses or writes medical state.**
- **Key features:** 5 workflows (46 functional nodes) and 2 Gemini agents; every AI output is checked by code before anyone sees it (evidence verified against the tool trace, astronaut isolation, identity echo, closed output schemas); deterministic fallback when the AI output is malformed; idempotency keys for safe retries; typed success and error responses; header-authenticated REST between n8n and the backend.
- **Result:** 3rd place at our governorate's local NASA Space Apps event, and qualified for the Global round.
- **Verification:** 64 offline logic checks that run the real Code-node source and validation expressions from the exports (not n8n executions; documented honestly in the case study).
- **Technologies:** n8n, Google Gemini, Webhooks, REST (header auth), JavaScript. Platform context: Node.js/SQLite backend, Python engine, React dashboards (team work).

```mermaid
flowchart LR
    A["Engine event<br/>HEALTH_REVIEW_REQUIRED"] --> B["WF01<br/>validate + persist"]
    B --> C["WF05<br/>Gemini triage brief<br/>+ escalation timers"]
    D["Doctor question"] --> E["WF02<br/>Gemini agent<br/>evidence-verified"]
    F["Review action"] --> G["WF03<br/>state-checked<br/>transition"]
    C --> H["Brief saved<br/>or safe fallback"]
    E --> I["Verified answer<br/>or safe error"]
```

[![ASTROHEALTH AI Health Assistant workflow canvas](astrohealth-nasa-space-apps/assets/workflows/wf02.png)](astrohealth-nasa-space-apps/assets/workflows/wf02.png)

[**Read the full case study →**](astrohealth-nasa-space-apps/README.md) · [Demo video](astrohealth-nasa-space-apps/assets/demo.mp4) · [Offline tests](astrohealth-nasa-space-apps/tests/run-code-node-tests.js)

* * *

### 3. Students Booking System

- **Business problem:** A tutoring center handled registrations manually, checking duplicates and group capacity by hand.
- **Solution:** New form responses trigger a workflow that detects duplicates, counts seats against a per-group limit, writes the student to the group roster or a waiting list, and notifies staff on Telegram with a prefilled WhatsApp link.
- **Key features:** duplicate detection by student number, per-group seat limits, waiting list, dynamic sheet routing, retries on reads.
- **Technologies:** n8n, Google Sheets, Telegram Bot API, JavaScript.
- **Production deployment:** 500+ registrations processed; delivered within 30 days *(author-reported)*.

```mermaid
flowchart LR
    A["New form row"] --> B{"Duplicate?"}
    B -- "Yes" --> N["Duplicate alert"]
    B -- "No" --> C{"Group<br/>full?"}
    C -- "Yes" --> W["Waiting list"] --> M["Telegram"]
    C -- "No" --> R["Group roster +<br/>master roster"] --> M
```

[![Students booking workflow canvas](students-booking-system/assets/students-booking-system.png)](students-booking-system/assets/students-booking-system.png)

[**Read the full case study →**](students-booking-system/README.md)

* * *

### 4. Intelligent Invoice Processing System

- **Business problem:** Manual invoice entry is slow, while raw OCR and LLM outputs can contain missing fields, math discrepancies, or duplicates that a model's self-reported confidence does not catch.
- **Solution:** An authenticated webhook accepts PDF or image invoices, extracts the PDF text layer first with OCR.space fallback, normalizes Arabic-Indic/Persian digits, extracts structured fields via Google Gemini, validates totals/dates/source grounding in JavaScript, and pauses flagged records for Gmail human-in-the-loop approval before routing to Google Sheets.
- **Key features:** header-authenticated webhook intake, hybrid PDF/OCR extraction, deterministic validation rules independent of model confidence, Gmail Approve/Reject custom form, status-based ledger routing.
- **Verification:** 10 offline checks covering validation rules, Arabic-digit normalization, human approval routing, and ledger fields (not live n8n executions).
- **Technologies:** n8n, OCR.space, Google Gemini, JavaScript, Gmail, Google Sheets.
- **Context:** built in the DEPI AI Automation track; recorded demo with a scanned test invoice.

```mermaid
flowchart LR
    A["POST /invoice-intake<br/>Header Auth"] --> B["PDF text layer<br/>or OCR.space"] --> C["Normalize digits<br/>+ Gemini JSON"] --> D["JS validation<br/>rules"]
    D -- "Clean" --> E["Auto-approved<br/>ledger"]
    D -- "Flagged" --> F["Gmail Approve/Reject<br/>human review"] --> E
```

[![Invoice processing workflow canvas](invoice-processing-system/assets/n8n-workflow-canvas.png)](invoice-processing-system/assets/n8n-workflow-canvas.png)

[**Read the full case study →**](invoice-processing-system/README.md) · [Offline tests](invoice-processing-system/tests/run-code-node-tests.js)

* * *

### 5. Order Tracking Workflow

- **Business problem:** Small online stores need to send customers a tracking link without exposing their back office, and a public webhook must reject forged requests.
- **Solution:** A WooCommerce webhook triggers an n8n workflow that verifies the HMAC signature, registers the order through a Google Apps Script web app and emails the customer a tracking URL.
- **Key features:** raw-body HMAC verification, topic filtering, input sanitisation, explicit upstream result check, logged failure path with a 401 response.
- **Technologies:** n8n, Webhooks, Crypto (HMAC), Google Apps Script, Google Sheets, Gmail.
- **Context:** built in the DEPI AI Automation track and tested with Postman-simulated webhooks.

```mermaid
flowchart LR
    A["WooCommerce<br/>webhook"] --> B{"Topic =<br/>order.processing?"}
    B -- "No" --> X["Respond: Ignored"]
    B -- "Yes" --> C{"HMAC<br/>valid?"}
    C -- "Yes" --> D["Sanitize and<br/>update sheet"] --> E["Email tracking link"] --> F["200 OK"]
    C -- "No" --> G["Log failure"] --> H["401"]
```

[![Order tracking workflow canvas](order-tracking-workflow/assets/n8n-workflow-canvas.png)](order-tracking-workflow/assets/n8n-workflow-canvas.png)

[**Read the full case study →**](order-tracking-workflow/README.md) · [Demo package (synthetic data)](order-tracking-workflow/samples/README.md)

* * *

### 6. Certificate Automation System — Hybrid V2

- **Business problem:** Issuing course-completion certificates manually causes duplicates and outdated templates, while naive retries after a partial email failure can double-send certificates.
- **Solution:** A 4-lane n8n workflow (form issuance, nightly catch-up, manual template backfill, and weekly XLSX reporting) sharing a single Google Docs → Drive PDF pipeline with delivery-safe ledger transitions (`pending → sending → issued / delivery_unknown`).
- **Key features:** input & score validation before writes, `cert_id` deduplication, delivery-safety `sending` lock before Gmail (`delivery_unknown` instead of blind retries), backfill regeneration without re-emailing, bounded batches (20 rows).
- **Verification:** 32 offline checks verifying Code nodes, state transitions, and workflow wiring (prototype; no live E2E execution log in this repo).
- **Technologies:** n8n, Google Sheets, Google Docs, Google Drive, Gmail, JavaScript.

```mermaid
flowchart LR
    A["Form / Catch-up /<br/>Backfill lanes"] --> B["Validate +<br/>cert_id dedup"] --> C["Google Docs<br/>→ PDF + Drive"] --> D{"Issue mode?"}
    D -- "Yes" --> E["Mark sending<br/>→ Gmail → issued"]
    D -- "Backfill" --> F["Mark regenerated<br/>no email"]
```

[![Certificate automation workflow canvas](certificate-automation-system/assets/demo-4-complete-workflow-v2.png)](certificate-automation-system/assets/demo-4-complete-workflow-v2.png)

[**Read the full case study →**](certificate-automation-system/README.md) · [Offline tests](certificate-automation-system/tests/run-code-node-tests.js)

## Additional Team Projects

### HSE Incident Weekly Analysis — Team Project

> Developed collaboratively by a team (see [Team & Collaboration](hse-incident-weekly-analysis/README.md#team--collaboration)). Included as a documented team project and not presented as individual work; individual member responsibilities are not split because they are not separately recorded in the project files.

- **Business problem:** HSE managers compile weekly incident summaries by hand from notification emails.
- **Solution:** A scheduled n8n workflow reads a week of Outlook incident emails, has an AI agent extract severity, root causes and trends into a validated JSON schema, and emails an HTML report every Monday at 08:00 (Cairo time).
- **Key features:** Gemini primary model with OpenRouter fallback; Outlook tools for the agent; structured output parser; HTML-escaped report; "no incidents" heartbeat email; dedicated error-alert path.
- **Technologies:** n8n, Google Gemini, OpenRouter, Microsoft Outlook, Gmail, JavaScript.

```mermaid
flowchart LR
    A["Schedule<br/>Mon 08:00"] --> B["Outlook<br/>last 7 days"] --> C["Clean and<br/>prepare"] --> D{"Any<br/>incidents?"}
    D -- "No" --> E["No-incidents<br/>email"]
    D -- "Yes" --> F["AI Agent<br/>structured output"] --> G["HTML report"] --> H["Gmail"]
```

[![HSE workflow canvas](hse-incident-weekly-analysis/assets/n8n-workflow-canvas.png)](hse-incident-weekly-analysis/assets/n8n-workflow-canvas.png)

[**Read the full case study →**](hse-incident-weekly-analysis/README.md) · [Sample report (demo data)](hse-incident-weekly-analysis/samples/README.md)

## Project Directory

| # | Project                      | Also known as                                          | Folder                                                                 | What it demonstrates                                                                         | Highlight                                                                     |
|---|------------------------------|--------------------------------------------------------|------------------------------------------------------------------------|----------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------|
| 1 | **NEXORA — Talk-to-Your-Data Analyst Agent** | Capstone Project #14 (DEPI) — Team Project | [nexora-talk-to-your-data-analyst](nexora-talk-to-your-data-analyst) | Multi-workflow SQL + RAG orchestration, SQL Guard, grounded insight verification, bounded retries | **Flagship** · **Team project** · 8 workflows · 136 functional nodes · 38 offline checks |
| 2 | **ASTROHEALTH — AI Automation Layer** | NASA Space Apps Challenge 2026 — Team Project  | [astrohealth-nasa-space-apps](astrohealth-nasa-space-apps)             | Evidence-verified Gemini agents, fail-closed validation, idempotent escalation, typed errors | **Flagship** · **Team project** · Local 3rd place, Global round qualifier · 5 workflows · 2 Gemini agents · 64 offline checks |
| 3 | Students Booking System      | Student Booking Automation System                      | [students-booking-system](students-booking-system)                     | Sheet-driven registration logic, capacity limits, waiting list                               | Production deployment: 500+ registrations processed; delivered within 30 days (author-reported) |
| 4 | Intelligent Invoice Processing | Invoice Processing & Human-in-the-Loop Validation | [invoice-processing-system](invoice-processing-system) | Gemini extraction, JavaScript validation, human approval | DEPI training project · 10 offline checks |
| 5 | Order Tracking Workflow      | Order Tracking Workflow                                | [order-tracking-workflow](order-tracking-workflow)                     | Webhook security (HMAC), Apps Script integration, transactional email                        | HMAC-verified webhook · DEPI project                                          |
| 6 | Certificate Automation System | Hybrid V2 | [certificate-automation-system](certificate-automation-system) | PDF certificate issuing with states `pending → sending → issued / delivery_unknown` | Prototype · 32 offline checks |
| 7 | HSE Incident Weekly Analysis | HSE Incident Weekly Analysis — Team Project            | [hse-incident-weekly-analysis](hse-incident-weekly-analysis)           | Scheduled AI analysis, structured output, model fallback, error handling                     | **Additional Team Project** · AI-generated weekly HTML reports                |
| 8 | AI Recruitment Assistant     | AI-Driven HR Recruitment & Candidate Evaluation System | [automated-HR-recruitment-assistant](automated-HR-recruitment-assistant) | LLM classification, human-in-the-loop via Telegram                                         | Human-in-the-loop approvals via Telegram                                      |
| 9 | Students Booking System V2 | Reliability engineering | [students-booking-system-v2](students-booking-system-v2) | `event_id`, ledger and lock-based duplicate protection in Apps Script | Development and demo version (not the client delivery) · 27 offline checks |
| 10 | Alexa Assistant V2           | Executive AI Assistant                                 | [alexa-assistant-v2](alexa-assistant-v2)                               | Tool-calling agent (Gmail, Calendar, SerpApi, Airtable)                                      | 17 integrated tools                                                           |
| 11 | Supabase RAG AI Agent        | RAG Knowledge Base & AI Chatbot                        | [supabase-rag-ai-agent](supabase-rag-ai-agent)                         | RAG with a Supabase vector store, Drive-triggered ingestion                                  | Vector retrieval pipeline                                                     |
| 12 | Multi-Agent Patterns         | Marketing Intelligence Multi-Agent System              | [multi-agent-patterns](multi-agent-patterns)                           | Supervisor agent with research and analyst sub-agents                                        | Multi-agent orchestration                                                     |

## Engineering Concepts

- **AI that cannot be trusted blindly:** the model explains, code verifies. Evidence is checked against the tool trace and malformed output is replaced by a deterministic fallback (ASTROHEALTH); generated SQL is validated by an allow-list guard in a credential-isolated workflow, and AI numbers/citations are checked against source rows/chunks (NEXORA).
- **Human in the loop:** AI classifies, a person approves (recruitment assistant, ASTROHEALTH incident review, NEXORA escalation).
- **Webhook security:** signature verification on the raw body before any processing (order tracking); constant-time shared secret validation (`NEXORA`); header-authenticated REST between services (ASTROHEALTH).
- **Idempotency and typed errors:** deterministic request keys so retries are safe, and distinct responses for invalid input, conflicts and unavailable dependencies (ASTROHEALTH, NEXORA).
- **Grounded AI:** retrieval-first prompts, "Not specified" for missing data, anti-fabrication instructions (NEXORA, RAG, HSE, multi-agent).
- **Structured output:** JSON schemas and strict output formats with bounded corrective retries so downstream nodes stay predictable.
- **Agent design:** tool-calling agents, supervisor and sub-agent separation of duties, bounded iterations.
- **Resilience:** retries, fallback models, heartbeat emails, non-blocking memory fallbacks and centralized error/threshold alerting (`WF-8`).
- **Data hygiene:** sanitising inputs, escaping HTML, masking PII in audit logs, treating user content as untrusted in prompts.

## Technology Stack

n8n · Google Gemini · Groq · OpenRouter · Supabase (`pgvector` & PostgreSQL) · Telegram Bot API · Gmail · Google Sheets · Google Drive · Google Calendar · Google Apps Script · Microsoft Outlook · Airtable · SerpApi · WooCommerce webhooks · REST APIs · JavaScript

## Repository Structure

```
.
├── README.md
├── LICENSE
├── PROJECTS_INDEX.md
├── README.ar.md                        # Arabic summary
├── scripts/validate-repo.js            # repository checks
├── nexora-talk-to-your-data-analyst/   # flagship team project (8 workflows)
│   ├── workflows/                      # eight importable n8n exports (WF-1..WF-8)
│   ├── tests/                          # offline SQL Guard & workflow retry/memory tests
│   └── assets/                         # web app screenshots and n8n workflow canvases
├── astrohealth-nasa-space-apps/        # flagship team project (5 workflows)
│   ├── workflows/                      # five importable n8n exports
│   ├── tests/                          # offline logic tests for the exports
│   └── assets/                         # screenshots, canvases, demo video
├── hse-incident-weekly-analysis/       # team project
├── order-tracking-workflow/
├── automated-HR-recruitment-assistant/
├── students-booking-system/
├── students-booking-system-v2/
├── certificate-automation-system/
├── invoice-processing-system/
├── alexa-assistant-v2/
├── supabase-rag-ai-agent/
└── multi-agent-patterns/
    └── multi-agent-system/
```

Each project folder contains a `README.md`, the importable workflow export (`workflow.json`, or a `workflows/` folder when a project has several) and an `assets/` folder with screenshots.

## Testing

All tests are offline logic tests that run the real Code-node source or engine logic with synthetic data. They are **not n8n executions**. No dependencies; Node 18+.

| Command | Checks |
|---|---|
| `node scripts/validate-repo.js` | JSON exports, links, secrets scan |
| `node nexora-talk-to-your-data-analyst/tests/run-nexora-tests.js` | 38 (NEXORA: 21 SQL Guard + 17 retry/memory/wiring checks) |
| `node astrohealth-nasa-space-apps/tests/run-code-node-tests.js` | 64 (ASTROHEALTH, five workflows) |
| `node certificate-automation-system/tests/run-code-node-tests.js` | 32 |
| `node invoice-processing-system/tests/run-code-node-tests.js` | 10 |
| `node students-booking-system-v2/tests/run-engine-tests.js` | 27 |

## Setup and Usage

1. Open a project folder and read its README (overview, architecture, limitations).
2. In n8n, choose **Import from File** and select the project's `workflow.json` (for NEXORA and ASTROHEALTH, the files in `workflows/` in the documented import order; for multi-agent patterns, `multi-agent-system/workflow.json`).
3. Create the credentials named in the project README. **No secrets are included in this repository.**
4. Replace placeholder values (`YOUR_...`, `REPLACE_WITH_...`, `example.com` addresses, the default backend URL in ASTROHEALTH) with your own.
5. Run a manual or test execution before activating.

These workflows are exported examples, not packaged products. Each README lists known limitations and the project's status; review them before any real use.

## Contact

- LinkedIn: [linkedin.com/in/omar-ayman-2a2182390](https://www.linkedin.com/in/omar-ayman-2a2182390)
- GitHub: [github.com/Omar-Ayman0](https://github.com/Omar-Ayman0)
- Email: [omarayman.mail@gmail.com](mailto:omarayman.mail@gmail.com)

## License

Released under the [MIT License](LICENSE).
