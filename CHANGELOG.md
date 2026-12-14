# Changelog

## 2026-12-14 — Featured projects reordered & Additional Team Projects section

- Reordered `README.md` Featured Projects to: (1) NEXORA, (2) ASTROHEALTH, (3) Students Booking System, (4) Intelligent Invoice Processing System, (5) Order Tracking Workflow, (6) Certificate Automation System — Hybrid V2.
- Moved `HSE Incident Weekly Analysis` into a dedicated `Additional Team Projects` section while retaining team collaboration attribution.
- Synced `Project Directory`, `PROJECTS_INDEX.md`, and `README.ar.md` to the new order.

## 2026-12-14 — Portfolio cleanup & polish

- Linked `assets/portfolio-hero.svg` at the top of `README.md` and aligned `Students Booking System` metric phrasing (`author-reported`) with its case study.
- Removed leftover duplicate/internal files: `automated-HR-recruitment-assistant/hr-ai-agent.json`, `invoice-processing-system/PORTFOLIO-ENTRY.md`, and `REPOSITORY_CHANGELOG.md`.
- Removed duplicate trailing `## Architecture Diagram` sections from 9 project READMEs (`alexa-assistant-v2`, `automated-HR-recruitment-assistant`, `certificate-automation-system`, `hse-incident-weekly-analysis`, `invoice-processing-system`, `multi-agent-patterns`, `order-tracking-workflow`, `students-booking-system`, `supabase-rag-ai-agent`), preserving Section 4 (`## 4. System Architecture`) in each.

## 2026-12-14 — NEXORA added

- New flagship team project `nexora-talk-to-your-data-analyst/` (NEXORA — Talk-to-Your-Data Analyst Agent, DEPI Capstone #14; 8 n8n workflows, 136 functional nodes, 38 offline SQL Guard and workflow retry/memory checks, web app & workflow canvas screenshots). Added as project #1 at the top of `README.md`, `PROJECTS_INDEX.md`, and `README.ar.md`.

## 2026-12-03 — ASTROHEALTH added

- New flagship project `astrohealth-nasa-space-apps/` (NASA Space Apps 2026, team project; five n8n workflows, two Gemini agents, 64 offline checks). It is listed in the root README, `PROJECTS_INDEX.md` and `README.ar.md`.
- Root README: removed links to a non-existent root `tests/` folder; the Testing section now lists each project test script; the project directory lists all eleven projects.

## 2026-11-20 — Portfolio v3: cleanup, hardening, checks

**Repository**
- Removed duplicate and internal files: `README_V3.md` (identical copy of the root README), `invoice-processing-system/PORTFOLIO-ENTRY.md` (internal instructions), `automated-HR-recruitment-assistant/hr-ai-agent.json` (second export of the same workflow) and `REPOSITORY_CHANGELOG.md` (merged here).
- Fixed 10 broken links to non-existent `assets/diagrams/*.mmd` files. Diagrams remain embedded as Mermaid in each README.
- Root README reduced to three featured projects (Invoice, Booking V2, Certificate) plus a status-labelled table for the rest.
- Added `README.ar.md` (Arabic summary), `scripts/validate-repo.js` and a GitHub Actions workflow that runs it with the three offline test scripts.

**Workflow changes** (checked structurally only; **not re-run in n8n**)
- `supabase-rag-ai-agent`: `Download file` now uses the file ID from the Drive trigger; added a Recursive Character Text Splitter (1000/150); `source_file` metadata; prompt now refers to Supabase and requires grounded answers; `topK = 4`.
- `alexa-assistant-v2`: added `Authorized User?` allow-list before the agent; reply goes to the sender's chat; prompt gained deletion-confirmation and untrusted-content rules.
- `multi-agent-patterns`: added `Authorized User?` allow-list before the supervisor.
- `automated-HR-recruitment-assistant`: added `Authorized Recruiter?` check on the Telegram button callback.

**Verification run on this revision**
- `scripts/validate-repo.js`: all checks pass (JSON validity, node wiring, placeholder credentials, secret heuristics, relative links).
- Offline tests: Booking V2 27/27, Certificate 32/32, Invoice 10/10. These are local logic tests, not n8n executions.

## 2026-11-19 — Portfolio v2

- Replaced the root landing page with a portfolio-oriented README and navigation.
- Added a project index and contribution guidance.
- Consolidated a nested duplicate repository copy into the canonical structure; original workflow exports preserved.
