# Setup

[← Back to project README](../README.md)

These steps describe how the exports are meant to be configured. They have not been executed against a live n8n instance in this repository.

## 1. Prerequisites

- n8n (self-hosted or cloud). The exports use the AI Agent, Google Gemini, Structured Output Parser and HTTP Request Tool nodes, so use a recent n8n version that includes them.
- The ASTROHEALTH backend, reachable from n8n, with `API_KEY` set.
- A Google Gemini API key (WF02, WF05).

## 2. Credentials

| Credential name | Type | Configuration |
|---|---|---|
| `ASTROHEALTH Backend Auth` | HTTP Header Auth | Name `x-api-key`, value equal to the backend `API_KEY`. Assign to all 10 backend HTTP Request nodes (including the two tool nodes in WF02). |
| `Google Gemini(PaLM) Api account` | Google Gemini (PaLM) API | Your Gemini API key. Assign to the Gemini Chat Model nodes of WF02 and WF05. |

Do not commit these values. The exports contain only the credential names.

## 3. Backend address

The exports call `http://host.docker.internal:4000`. If n8n runs natively next to the backend use `http://127.0.0.1:4000`; on a server, use the public backend URL.

```bash
node scripts/set-backend-url.js http://127.0.0.1:4000   # writes workflows.configured/ (git-ignored)
```

On Linux Docker, add `extra_hosts: ["host.docker.internal:host-gateway"]` to the n8n container if you keep the default.

## 4. Import

Import the five files from `workflows/` (or `workflows.configured/`). They are inactive. Check the model name `models/gemini-3.5-flash-lite` in both Gemini nodes and change it if your key does not offer it.

## 5. Secure the webhooks

WF01, WF02 and WF03 expose webhook URLs and the exports configure **no authentication**. Before exposing a URL, set the Webhook nodes to Header Auth with the same secret the backend sends in `x-api-key`, then set the backend variables:

```text
HEALTH_ALERT_WEBHOOK_URL=<production URL of WF01>      # .../webhook/health-alert
HEALTH_ASSISTANT_WEBHOOK_URL=<production URL of WF02>  # .../webhook/health-assistant
INCIDENT_REVIEW_WEBHOOK_URL=<production URL of WF03>   # .../webhook/incident-review
API_KEY=<same secret as the n8n credential>
```

Optional: `WF05_REMINDER_DELAY_MINUTES` (first reminder, default 5) and `WF05_ESCALATION_DELAY_MINUTES` (default 5).

## 6. Suggested test order (synthetic data only)

1. **WF04:** run manually; expect `IDLE` while the backend returns its fixed status.
2. **WF01:** send a valid test envelope through the Webhook test URL and confirm the incident exists in the backend; replay the same event and confirm the same `incident_id`.
3. **WF03:** on a fresh incident run `ACKNOWLEDGE`, `START_REVIEW`, `COMPLETE_REVIEW` in order; then repeat a `request_id` and an out-of-order action and confirm the 409 mapping.
4. **WF02:** ask for a `HEALTH_BRIEFING`, a `QUESTION`, and a question about a different astronaut (expect `OUT_OF_SCOPE`).
5. **WF05:** with a pending incident, watch one run: the brief is saved, the job completes and, after the delay, the escalation advances. Then test with Gemini unavailable (expect the fallback) and with an acknowledged incident (escalation cancelled).
6. Activate only the workflows that passed. Keep WF04 manual.

Inspect n8n execution history and the backend logs at each step.
