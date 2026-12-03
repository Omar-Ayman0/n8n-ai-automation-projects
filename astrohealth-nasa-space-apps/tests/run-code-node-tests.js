#!/usr/bin/env node
'use strict';
/*
 * ASTROHEALTH - offline logic tests for the n8n workflow exports.
 *
 *   node tests/run-code-node-tests.js          (from this project folder)
 *
 * What this does:
 *   - loads the five exported workflow JSON files from ../workflows,
 *   - extracts the REAL Code-node source and the REAL validation expressions
 *     (IF conditions / Set-node expressions) straight from the export,
 *   - runs them in a Node `vm` sandbox with a minimal mock of the n8n runtime
 *     ($json, $input, $('Node').first()/.item) using synthetic data.
 *
 * What this is NOT: it is not an n8n execution. It does not call Gemini, the
 * backend, or any webhook. It proves that the validation logic written into
 * the workflows behaves as documented (accepts good input, fails closed on bad
 * input). No dependencies; Node 18+.
 */

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const WF_DIR = path.join(__dirname, '..', 'workflows');
const FILES = {
  wf01: '01-health-alert-orchestrator.json',
  wf02: '02-ai-health-assistant.json',
  wf03: '03-incident-review.json',
  wf04: '04-sync-monitoring.json',
  wf05: '05-smart-triage-escalation-watcher.json',
};
const wf = {};
for (const [k, f] of Object.entries(FILES)) wf[k] = JSON.parse(fs.readFileSync(path.join(WF_DIR, f), 'utf8'));

const node = (w, name) => {
  const n = wf[w].nodes.find((x) => x.name === name);
  if (!n) throw new Error(`node not found: ${w} / ${name}`);
  return n;
};
const clone = (o) => JSON.parse(JSON.stringify(o));

/* ---------- minimal n8n runtime mock ---------- */

// ctx: { json: <current item json>, nodes: { 'Node Name': json }, input: <json for $input.first()> }
function makeSandbox(ctx) {
  const ref = (name) => {
    if (!(name in (ctx.nodes || {}))) throw new Error(`mock has no data for node "${name}"`);
    const j = ctx.nodes[name];
    return { first: () => ({ json: j }), item: { json: j }, all: () => [{ json: j }] };
  };
  return {
    $json: ctx.json,
    $input: { first: () => ({ json: ctx.input ?? ctx.json }), all: () => [{ json: ctx.input ?? ctx.json }] },
    $: ref,
    $node: new Proxy({}, { get: (_, n) => ref(n) }),
  };
}

// Run the body of an n8n Code node (it uses top-level `return`).
// The context is deep-cloned per call: some Code nodes mutate their input, and in
// n8n every execution receives fresh JSON, so tests must not share objects.
function runCode(w, name, ctx) {
  const src = node(w, name).parameters.jsCode;
  const result = vm.runInNewContext(`(function(){\n${src}\n})()`, makeSandbox(clone(ctx)), { timeout: 2000 });
  return clone(result);
}

// Evaluate an n8n expression string of the form "={{ ... }}".
function evalExpr(expr, ctx) {
  if (typeof expr !== 'string' || !expr.startsWith('=')) return expr;
  const m = expr.slice(1).match(/^\s*\{\{([\s\S]*)\}\}\s*$/);
  if (!m) return expr.slice(1);
  return vm.runInNewContext(`(${m[1]})`, makeSandbox(ctx), { timeout: 2000 });
}

// Evaluate every condition of an IF node (combinator AND) the way n8n would.
function evalIf(w, name, ctx) {
  const { conditions } = node(w, name).parameters.conditions;
  return conditions.every((c) => {
    const left = evalExpr(c.leftValue, ctx);
    switch (c.operator.operation) {
      case 'equals': return left === c.rightValue;
      case 'notEmpty': return left !== undefined && left !== null && left !== '';
      case 'true': return left === true;
      default: throw new Error(`unsupported operator ${c.operator.operation}`);
    }
  });
}

// Evaluate a Set node's "raw JSON" output expression.
const evalJsonOutput = (w, name, ctx) => {
  const out = evalExpr(node(w, name).parameters.jsonOutput, ctx);
  return typeof out === 'string' ? JSON.parse(out) : out;
};

/* ---------- tiny test harness ---------- */

let passed = 0;
const failures = [];
function test(title, fn) {
  try { fn(); passed += 1; console.log(`  ok   ${title}`); }
  catch (e) { failures.push({ title, e }); console.log(`  FAIL ${title}\n       ${String(e.message).split('\n')[0]}`); }
}
const group = (t) => console.log(`\n${t}`);

/* =====================================================================
 * 0. Static checks on all five exports
 * ===================================================================== */
group('Static checks (all workflows)');
for (const [k, f] of Object.entries(FILES)) {
  const w = wf[k];
  test(`${f}: inactive, no pinned data, no credential ids`, () => {
    assert.strictEqual(w.active, false);
    assert.deepStrictEqual(w.pinData, {});
    const raw = JSON.stringify(w);
    for (const n of w.nodes) for (const c of Object.values(n.credentials || {})) assert.ok(!('id' in c), `credential id in ${n.name}`);
    assert.ok(!/"instanceId"|"versionId"/.test(raw), 'instance/version ids present');
  });
  test(`${f}: every connection points at an existing node`, () => {
    const names = new Set(w.nodes.map((n) => n.name));
    for (const [src, v] of Object.entries(w.connections)) {
      assert.ok(names.has(src), `unknown source ${src}`);
      for (const outs of Object.values(v)) for (const o of outs) for (const c of o) assert.ok(names.has(c.node), `unknown target ${c.node}`);
    }
  });
  test(`${f}: exactly one trigger; backend calls use the shared header-auth credential`, () => {
    const triggers = w.nodes.filter((n) => /webhook$|manualTrigger$|scheduleTrigger$/.test(n.type));
    assert.strictEqual(triggers.length, 1);
    for (const n of w.nodes.filter((x) => /httpRequest(Tool)?$/.test(x.type))) {
      assert.strictEqual(n.credentials?.httpHeaderAuth?.name, 'ASTROHEALTH Backend Auth', n.name);
    }
  });
}

/* =====================================================================
 * WF01 - Health Alert Orchestrator
 * ===================================================================== */
group('WF01 - Health Alert Orchestrator');
const validEnvelope = () => ({
  schema_version: '1.0', event_type: 'HEALTH_REVIEW_REQUIRED', event_id: 'EV-1', astronaut_id: 'ASTRO_01',
  emission_id: 'EM-1', engine_instance_id: 'ENG-1', run: 1, sequence: 7,
  emitted_at: '2026-11-14T05:10:00Z', created_at: '2026-11-14T05:00:00Z', needs_human_review: true,
  event: { event_id: 'EV-1', astronaut_id: 'ASTRO_01', severity: 'HIGH_REVIEW_PRIORITY', needs_human_review: true,
    anomaly_score: 0.82, explanation: 'Sustained deviation from personal baseline.', created_at: '2026-11-14T05:00:00Z' },
});
function wf01Valid(body) {
  const normalized = {
    event_id: typeof body.event_id === 'string' ? body.event_id : '',
    astronaut_id: typeof body.astronaut_id === 'string' ? body.astronaut_id : '',
    event_type: body.event_type || '', schema_version: body.schema_version || '',
    needs_human_review: (body.event?.needs_human_review ?? body.needs_human_review) === true,
  };
  return evalIf('wf01', 'Validate Review Event', { json: normalized, nodes: { Webhook: { body } } });
}
test('accepts a complete HEALTH_REVIEW_REQUIRED envelope', () => assert.strictEqual(wf01Valid(validEnvelope()), true));
test('rejects other event types (e.g. HEALTH_EVENT_RESOLVED)', () => { const b = validEnvelope(); b.event_type = 'HEALTH_EVENT_RESOLVED'; assert.strictEqual(wf01Valid(b), false); });
test('rejects when envelope event_id differs from inner event.event_id', () => { const b = validEnvelope(); b.event.event_id = 'EV-OTHER'; assert.strictEqual(wf01Valid(b), false); });
test('rejects anomaly_score outside 0..1', () => { const b = validEnvelope(); b.event.anomaly_score = 1.4; assert.strictEqual(wf01Valid(b), false); });
test('rejects needs_human_review !== true', () => { const b = validEnvelope(); b.event.needs_human_review = false; assert.strictEqual(wf01Valid(b), false); });
test('rejects run < 1 and non-integer sequence', () => {
  const a = validEnvelope(); a.run = 0; assert.strictEqual(wf01Valid(a), false);
  const b = validEnvelope(); b.sequence = 1.5; assert.strictEqual(wf01Valid(b), false);
});
test('rejects ids with surrounding whitespace', () => { const b = validEnvelope(); b.emission_id = ' EM-1'; assert.strictEqual(wf01Valid(b), false); });
test('rejects unparseable timestamps', () => { const b = validEnvelope(); b.emitted_at = 'not-a-date'; assert.strictEqual(wf01Valid(b), false); });

const upsertCtx = (status, body) => ({ json: { statusCode: status, body }, nodes: { 'Normalize Alert': { event_id: 'EV-1', astronaut_id: 'ASTRO_01' } } });
test('backend response accepted only for 200/201 with matching event + astronaut identity', () => {
  const ok = { incident_id: 'INC-0001', event_id: 'EV-1', astronaut_id: 'ASTRO_01' };
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(200, ok)), true);
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(201, ok)), true);
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(500, ok)), false);
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(200, { ...ok, event_id: 'EV-2' })), false);
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(200, { ...ok, astronaut_id: 'ASTRO_02' })), false);
  assert.strictEqual(evalIf('wf01', 'Validate Backend Response', upsertCtx(200, { event_id: 'EV-1', astronaut_id: 'ASTRO_01' })), false);
});

/* =====================================================================
 * WF02 - AI Health Assistant
 * ===================================================================== */
group('WF02 - AI Health Assistant (request gate)');
const wf02Gate = (body) => {
  const n = {
    schema_version: typeof body.schema_version === 'string' ? body.schema_version : '',
    request_id: typeof body.request_id === 'string' ? body.request_id : '',
    astronaut_id: typeof body.astronaut_id === 'string' ? body.astronaut_id : '',
    request_type: typeof body.request_type === 'string' ? body.request_type : '',
    question: typeof body.question === 'string' ? body.question : '',
  };
  return evalIf('wf02', 'Validate Health Request', { json: n, nodes: { Webhook: { body } } });
};
const goodReq = () => ({ schema_version: '1.0', request_id: 'REQ-1', astronaut_id: 'ASTRO_01', request_type: 'HEALTH_BRIEFING' });
test('accepts a HEALTH_BRIEFING request without a question', () => assert.strictEqual(wf02Gate(goodReq()), true));
test('accepts a QUESTION request with a non-empty question', () => assert.strictEqual(wf02Gate({ ...goodReq(), request_type: 'QUESTION', question: 'How is my sleep trend?' }), true));
test('rejects a QUESTION with an empty/blank question', () => {
  assert.strictEqual(wf02Gate({ ...goodReq(), request_type: 'QUESTION', question: '' }), false);
  assert.strictEqual(wf02Gate({ ...goodReq(), request_type: 'QUESTION', question: '   ' }), false);
});
test('rejects unknown request_type, wrong schema_version, padded ids, oversize question', () => {
  assert.strictEqual(wf02Gate({ ...goodReq(), request_type: 'DIAGNOSE' }), false);
  assert.strictEqual(wf02Gate({ ...goodReq(), schema_version: '2.0' }), false);
  assert.strictEqual(wf02Gate({ ...goodReq(), request_id: ' REQ-1' }), false);
  assert.strictEqual(wf02Gate({ ...goodReq(), request_id: 'x'.repeat(129) }), false);
  assert.strictEqual(wf02Gate({ ...goodReq(), request_type: 'QUESTION', question: 'q'.repeat(2001) }), false);
});
test('rejects a non-string question even when request_type is HEALTH_BRIEFING', () => assert.strictEqual(wf02Gate({ ...goodReq(), question: 42 }), false));

group('WF02 - AI Health Assistant (response validator = "Validate & Build Response")');
const REQ = { request_id: 'REQ-1', astronaut_id: 'ASTRO_01', request_type: 'HEALTH_BRIEFING' };
const reportPayload = (astro = 'ASTRO_01') => ({
  astronaut_id: astro, health_status: 'NOMINAL', severity: 'LOW', needs_human_review: false,
  latest_reading_at: '2026-11-14 05:55:00', last_updated_at: '2026-11-14 06:00:00', data_freshness: 'CACHED', source: 'engine',
});
const eventsPayload = (astro = 'ASTRO_01') => ({
  astronaut_id: astro, last_updated_at: '2026-11-14 06:00:00', data_freshness: 'CACHED', source: 'engine',
  events: [{ event_id: 'ASTRO_01-EV-20261114T0500', start: '2026-11-14 05:00:00', severity: 'HIGH_REVIEW_PRIORITY' }],
});
const step = (tool, observation) => ({ action: { tool }, observation: typeof observation === 'string' ? observation : JSON.stringify(observation) });
const aiOut = (over = {}) => ({
  status: 'SUCCESS', request_id: 'REQ-1', astronaut_id: 'ASTRO_01', request_type: 'HEALTH_BRIEFING',
  summary: 'Engine reports NOMINAL status with one historical review event.', key_findings: ['Latest report is NOMINAL.'],
  health_status: 'NOMINAL', severity: 'LOW', needs_human_review: 'FALSE', review_focus: [],
  evidence: [
    { source: 'get_health_report', event_id: 'UNKNOWN', timestamp: '2026-11-14 05:55:00' },
    { source: 'get_review_events', event_id: 'ASTRO_01-EV-20261114T0500', timestamp: '2026-11-14 05:00:00' },
  ],
  limitations: [], ...over,
});
const wf02 = (output, steps, req = REQ) => runCode('wf02', 'Validate & Build Response', {
  nodes: { 'Normalize Request': req }, input: { output, intermediateSteps: steps }, json: {},
})[0].json;
const bothTools = () => [step('get_health_report', reportPayload()), step('get_review_events', eventsPayload())];

test('accepts a fully evidenced briefing and restores the public contract (TRUE/FALSE/UNKNOWN -> boolean/null)', () => {
  const r = wf02(aiOut(), bothTools());
  assert.strictEqual(r.accepted, true); assert.strictEqual(r.http_status, 200);
  assert.strictEqual(r.needs_human_review, false); assert.strictEqual(r.evidence[0].event_id, null);
  assert.ok(r.limitations.includes('Synthetic simulator data; research prototype, not a medical device.'));
  assert.ok(r.limitations.some((l) => l.includes('Earth synchronization')), 'sync limitation must be appended');
});
test('UNKNOWN scalars become null (never guessed)', () => {
  const r = wf02(aiOut({ health_status: 'UNKNOWN', severity: 'UNKNOWN', needs_human_review: 'UNKNOWN', status: 'PARTIAL' }), bothTools());
  assert.strictEqual(r.accepted, true); assert.strictEqual(r.health_status, null); assert.strictEqual(r.severity, null); assert.strictEqual(r.needs_human_review, null);
});
test('accepts "T"-separated model timestamps that match the source "space"-separated value', () => {
  const out = aiOut(); out.evidence[1].timestamp = '2026-11-14T05:00:00';
  assert.strictEqual(wf02(out, bothTools()).accepted, true);
});
test('rejects fabricated evidence (event_id not present in any tool response)', () => {
  const out = aiOut(); out.evidence[1].event_id = 'ASTRO_01-EV-FAKE';
  const r = wf02(out, bothTools()); assert.strictEqual(r.accepted, false); assert.strictEqual(r.validation_reason, 'UNVERIFIED_EVIDENCE'); assert.strictEqual(r.http_status, 502);
});
test('rejects a timestamp that is not in the cited tool response', () => {
  const out = aiOut(); out.evidence[1].timestamp = '2026-11-14 09:99:00';
  assert.strictEqual(wf02(out, bothTools()).validation_reason, 'UNVERIFIED_EVIDENCE');
});
test('rejects when the model echoes a different request_id / astronaut_id / request_type', () => {
  assert.strictEqual(wf02(aiOut({ request_id: 'REQ-2' }), bothTools()).validation_reason, 'REQUEST_ID_MISMATCH');
  assert.strictEqual(wf02(aiOut({ astronaut_id: 'ASTRO_02' }), bothTools()).validation_reason, 'ASTRONAUT_ID_MISMATCH');
  assert.strictEqual(wf02(aiOut({ request_type: 'QUESTION' }), bothTools()).validation_reason, 'REQUEST_TYPE_MISMATCH');
});
test('rejects (fails closed) if any tool returned data for a different astronaut', () => {
  const steps = [step('get_health_report', reportPayload('ASTRO_02')), step('get_review_events', eventsPayload())];
  assert.strictEqual(wf02(aiOut(), steps).validation_reason, 'TOOL_ASTRONAUT_MISMATCH');
});
test('a SUCCESS briefing requires BOTH tools; one failed tool cannot be reported as SUCCESS', () => {
  const steps = [step('get_health_report', reportPayload()), step('get_review_events', { error: 'timeout' })];
  const out = aiOut(); out.evidence = [out.evidence[0]];
  assert.strictEqual(wf02(out, steps).validation_reason, 'MISSING_BRIEFING_TOOLS');
  const partial = wf02({ ...out, status: 'PARTIAL' }, steps);
  assert.strictEqual(partial.accepted, true); assert.strictEqual(partial.status, 'PARTIAL');
});
test('error payloads from a tool are never usable evidence', () => {
  const steps = [step('get_health_report', { error: 'boom' }), step('get_review_events', { statusCode: 500, body: {} })];
  const out = aiOut({ status: 'PARTIAL' }); out.evidence = [out.evidence[0]];
  assert.strictEqual(wf02(out, steps).validation_reason, 'UNVERIFIED_EVIDENCE');
});
test('SUCCESS/PARTIAL without evidence is rejected', () => assert.strictEqual(wf02(aiOut({ evidence: [] }), bothTools()).validation_reason, 'MISSING_EVIDENCE'));
test('summary is limited to 80 words; key_findings to 5; review_focus to 3', () => {
  assert.strictEqual(wf02(aiOut({ summary: Array(81).fill('word').join(' ') }), bothTools()).validation_reason, 'INVALID_SUMMARY');
  assert.strictEqual(wf02(aiOut({ key_findings: ['a', 'b', 'c', 'd', 'e', 'f'] }), bothTools()).validation_reason, 'INVALID_FIELD_TYPES');
  assert.strictEqual(wf02(aiOut({ review_focus: ['a', 'b', 'c', 'd'] }), bothTools()).validation_reason, 'INVALID_FIELD_TYPES');
});
test('needs_human_review must be the string TRUE/FALSE/UNKNOWN (JSON boolean is rejected)', () => assert.strictEqual(wf02(aiOut({ needs_human_review: true }), bothTools()).validation_reason, 'INVALID_REVIEW_ENCODING'));
test('unparseable model output is rejected, not passed through', () => assert.strictEqual(wf02('this is not json', bothTools()).validation_reason, 'INVALID_JSON'));
test('OUT_OF_SCOPE must carry no health data; a clean OUT_OF_SCOPE is accepted', () => {
  const leak = aiOut({ status: 'OUT_OF_SCOPE', key_findings: ['ASTRO_02 HR is 70'], evidence: [] });
  assert.strictEqual(wf02(leak, []).validation_reason, 'OUT_OF_SCOPE_HEALTH_DATA');
  const clean = aiOut({ status: 'OUT_OF_SCOPE', summary: 'Requested astronaut is outside the authorized context.', key_findings: [], health_status: 'UNKNOWN', severity: 'UNKNOWN', needs_human_review: 'UNKNOWN', review_focus: [], evidence: [] });
  const r = wf02(clean, []); assert.strictEqual(r.accepted, true); assert.strictEqual(r.status, 'OUT_OF_SCOPE'); assert.strictEqual(r.evidence.length, 0);
});
test('UNAVAILABLE maps to HTTP 503 HEALTH_DATA_UNAVAILABLE', () => {
  const r = wf02(aiOut({ status: 'UNAVAILABLE', evidence: [], key_findings: [], health_status: 'UNKNOWN', severity: 'UNKNOWN', needs_human_review: 'UNKNOWN' }), []);
  assert.strictEqual(r.accepted, false); assert.strictEqual(r.error, 'HEALTH_DATA_UNAVAILABLE'); assert.strictEqual(r.http_status, 503);
});
test('the response body returned to the caller strips internal fields (validation_reason, http_status)', () => {
  const body = evalExpr(node('wf02', 'Return Health Explanation').parameters.responseBody,
    { json: { accepted: false, request_id: 'R', validation_reason: 'UNVERIFIED_EVIDENCE', http_status: 502, error: 'INVALID_AI_RESPONSE' } });
  const parsed = JSON.parse(body);
  assert.ok(!('validation_reason' in parsed) && !('http_status' in parsed)); assert.strictEqual(parsed.error, 'INVALID_AI_RESPONSE');
});
test('the AI-error branch answers 503 and states that core monitoring is independent', () => {
  const r = evalJsonOutput('wf02', 'Build AI Error Response', { json: {}, nodes: { 'Normalize Request': REQ } });
  assert.strictEqual(r.http_status, 503); assert.strictEqual(r.error, 'AI_ASSISTANT_UNAVAILABLE'); assert.ok(/independent/i.test(r.message));
});

/* =====================================================================
 * WF03 - Incident Review & Acknowledgment
 * ===================================================================== */
group('WF03 - Incident Review & Acknowledgment');
const wf03Gate = (body) => {
  const s = (v) => (typeof v === 'string' ? v.trim() : '');
  const n = { schema_version: s(body.schema_version), request_id: s(body.request_id), incident_id: s(body.incident_id), astronaut_id: s(body.astronaut_id), action: s(body.action), reviewer_id: s(body.reviewer_id) };
  return evalIf('wf03', 'Validate Review Action', { json: n, nodes: { Webhook: { body } } });
};
const goodAction = () => ({ schema_version: '1.0', request_id: 'WF03-1', incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', action: 'ACKNOWLEDGE', reviewer_id: 'MEDICAL_OFFICER_01', notes: '' });
test('accepts the three supported actions', () => { for (const a of ['ACKNOWLEDGE', 'START_REVIEW', 'COMPLETE_REVIEW']) assert.strictEqual(wf03Gate({ ...goodAction(), action: a }), true); });
test('rejects unsupported actions, missing reviewer/incident/request ids, non-string notes', () => {
  assert.strictEqual(wf03Gate({ ...goodAction(), action: 'DELETE_INCIDENT' }), false);
  assert.strictEqual(wf03Gate({ ...goodAction(), reviewer_id: '' }), false);
  assert.strictEqual(wf03Gate({ ...goodAction(), incident_id: '' }), false);
  assert.strictEqual(wf03Gate({ ...goodAction(), request_id: '' }), false);
  assert.strictEqual(wf03Gate({ ...goodAction(), notes: { x: 1 } }), false);
});

const REQ3 = { request_id: 'WF03-1', incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', action: 'ACKNOWLEDGE', reviewer_id: 'MEDICAL_OFFICER_01' };
const okBody = (over = {}) => ({ success: true, incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', request_id: 'WF03-1', action: 'ACKNOWLEDGE', actor: 'MEDICAL_OFFICER_01',
  previous_status: 'PENDING_MEDICAL_REVIEW', new_status: 'ACKNOWLEDGED', status: 'ACKNOWLEDGED', persisted: true, created_at: '2026-11-23T05:09:28.000Z', ...over });
const wf03 = (statusCode, body, req = REQ3) => runCode('wf03', 'Validate Backend Response', { nodes: { 'Normalize Action': req }, input: { statusCode, body }, json: {} })[0].json;
test('confirms a persisted ACKNOWLEDGE transition PENDING_MEDICAL_REVIEW -> ACKNOWLEDGED', () => {
  const r = wf03(200, okBody()); assert.strictEqual(r.accepted, true); assert.strictEqual(r.new_status, 'ACKNOWLEDGED'); assert.strictEqual(r.persisted, true); assert.strictEqual(r.http_status, 200);
});
test('validates all three legal transitions', () => {
  assert.strictEqual(wf03(200, okBody({ action: 'START_REVIEW', previous_status: 'ACKNOWLEDGED', new_status: 'IN_REVIEW', status: 'IN_REVIEW' }), { ...REQ3, action: 'START_REVIEW' }).accepted, true);
  assert.strictEqual(wf03(200, okBody({ action: 'COMPLETE_REVIEW', previous_status: 'IN_REVIEW', new_status: 'REVIEW_COMPLETED', status: 'REVIEW_COMPLETED' }), { ...REQ3, action: 'COMPLETE_REVIEW' }).accepted, true);
});
test('rejects an illegal transition (COMPLETE_REVIEW straight from ACKNOWLEDGED)', () => {
  const r = wf03(200, okBody({ action: 'COMPLETE_REVIEW', previous_status: 'ACKNOWLEDGED', new_status: 'REVIEW_COMPLETED', status: 'REVIEW_COMPLETED' }), { ...REQ3, action: 'COMPLETE_REVIEW' });
  assert.strictEqual(r.error, 'PREVIOUS_STATUS_MISMATCH');
});
test('requires persisted=true, a valid timestamp and matching request/incident/astronaut/reviewer/action', () => {
  assert.strictEqual(wf03(200, okBody({ persisted: false })).error, 'UPDATE_NOT_CONFIRMED');
  assert.strictEqual(wf03(200, okBody({ created_at: 'yesterday' })).error, 'INVALID_ACTION_TIMESTAMP');
  assert.strictEqual(wf03(200, okBody({ request_id: 'OTHER' })).error, 'REQUEST_ID_MISMATCH');
  assert.strictEqual(wf03(200, okBody({ incident_id: 'INC-9999' })).error, 'IDENTITY_MISMATCH');
  assert.strictEqual(wf03(200, okBody({ actor: 'SOMEONE_ELSE' })).error, 'REVIEWER_MISMATCH');
  assert.strictEqual(wf03(200, okBody({ action: 'START_REVIEW' })).error, 'ACTION_MISMATCH');
  assert.strictEqual(wf03(200, okBody({ new_status: 'IN_REVIEW', status: 'IN_REVIEW' })).error, 'STATUS_MISMATCH');
  assert.strictEqual(wf03(200, okBody({ success: false })).error, 'BACKEND_ACTION_FAILED');
});
test('maps backend HTTP errors to explicit, non-ambiguous client errors', () => {
  const m = [[404, 'INCIDENT_NOT_FOUND', 404], [409, 'REVIEW_ACTION_CONFLICT', 409], [401, 'REVIEW_ACTION_FORBIDDEN', 403], [403, 'REVIEW_ACTION_FORBIDDEN', 403],
    [400, 'BACKEND_VALIDATION_ERROR', 400], [422, 'BACKEND_VALIDATION_ERROR', 400], [429, 'BACKEND_UNAVAILABLE', 503], [500, 'BACKEND_UNAVAILABLE', 503], [302, 'UNEXPECTED_BACKEND_RESPONSE', 502]];
  for (const [code, err, http] of m) { const r = wf03(code, {}); assert.strictEqual(r.accepted, false, String(code)); assert.strictEqual(r.error, err, String(code)); assert.strictEqual(r.http_status, http, String(code)); }
});
test('the state-changing HTTP node has no automatic retry', () => {
  const n = node('wf03', 'Update Incident Status');
  assert.ok(!n.retryOnFail, 'retryOnFail must be off for a write'); assert.strictEqual(n.onError, 'continueErrorOutput');
});

/* =====================================================================
 * WF04 - Mission Connection Monitor
 * ===================================================================== */
group('WF04 - Mission Connection Monitor');
const wf04 = (statusCode, body) => evalJsonOutput('wf04', 'Build Sync Summary', { json: { statusCode, body } });
test('IDLE when connected with nothing pending', () => { const r = wf04(200, { local_monitoring: 'ONLINE', earth_connection: 'CONNECTED', pending_sync: 0, last_sync_at: null }); assert.strictEqual(r.sync_status, 'IDLE'); assert.strictEqual(r.earth_connection, 'CONNECTED'); });
test('PENDING when connected with queued items; PAUSED when disconnected', () => {
  assert.strictEqual(wf04(200, { local_monitoring: 'ONLINE', earth_connection: 'CONNECTED', pending_sync: 3, last_sync_at: '2026-11-14T05:00:00Z' }).sync_status, 'PENDING');
  assert.strictEqual(wf04(200, { local_monitoring: 'ONLINE', earth_connection: 'DISCONNECTED', pending_sync: 3, last_sync_at: null }).sync_status, 'PAUSED');
});
test('unknown, not "ok", when the check fails or the payload is malformed', () => {
  const failed = wf04(503, {}); assert.strictEqual(failed.sync_status, 'CHECK_FAILED'); assert.strictEqual(failed.earth_connection, 'UNKNOWN'); assert.strictEqual(failed.pending_sync, null);
  assert.strictEqual(wf04(200, { local_monitoring: 'ONLINE', earth_connection: 'MAYBE', pending_sync: 0, last_sync_at: null }).sync_status, 'INVALID_STATUS_RESPONSE');
  assert.strictEqual(wf04(200, { local_monitoring: 'ONLINE', earth_connection: 'CONNECTED', pending_sync: -1, last_sync_at: null }).sync_status, 'INVALID_STATUS_RESPONSE');
});

/* =====================================================================
 * WF05 - Smart Triage & Escalation Watcher
 * ===================================================================== */
group('WF05 - Smart Triage & Escalation Watcher');
const CONTEXT = { context: { incident: { incident_id: 'INC-0007', astronaut_id: 'ASTRO_03', severity: 'HIGH_REVIEW_PRIORITY' }, evidence_refs: ['engine_report.health_status', 'engine_events[0].event_id', 'incident.payload.event_id'] } };
const wf05Brief = (output) => runCode('wf05', 'Validate Brief or Build Fallback', { json: output === undefined ? {} : { output }, nodes: { 'Get Triage Context': CONTEXT } })[0].json;
const goodBrief = () => ({ summary: 'Sustained HR deviation from baseline.', findings: ['HR above personal baseline'], evidence_refs: ['engine_report.health_status'], suggested_checks: ['Review engine report'], confidence: 0.7, limitations: ['AI-generated summary for human medical review; not a diagnosis.'] });
test('a well-formed AI brief is forwarded unchanged', () => { const r = wf05Brief(goodBrief()); assert.strictEqual(r.incident_id, 'INC-0007'); assert.strictEqual(r.brief.confidence, 0.7); assert.notStrictEqual(r.brief.status, 'FALLBACK'); });
test('malformed AI output (confidence > 1, wrong types, empty) is replaced by a deterministic FALLBACK brief', () => {
  for (const bad of [{ ...goodBrief(), confidence: 3 }, { ...goodBrief(), findings: 'not-an-array' }, { summary: 5 }, undefined]) {
    const r = wf05Brief(bad);
    assert.strictEqual(r.brief.status, 'FALLBACK'); assert.strictEqual(r.brief.confidence, 0);
    assert.ok(r.brief.limitations.includes('Human medical review required.'));
    assert.ok(r.brief.evidence_refs.every((x) => CONTEXT.context.evidence_refs.includes(x)), 'fallback may only cite refs from the supplied context');
    assert.ok(r.brief.evidence_refs.length <= 2);
  }
});
test('every save has a fresh request_id scoped to the incident', () => assert.ok(/^triage-INC-0007-\d+$/.test(wf05Brief(goodBrief()).request_id)));
test('"Expand Triage Jobs" tolerates object, string-encoded and empty payloads', () => {
  const expand = (json) => runCode('wf05', 'Expand Triage Jobs', { json });
  assert.strictEqual(expand({ data: { jobs: [{ incident_id: 'A' }, { incident_id: 'B' }] } }).length, 2);
  assert.strictEqual(expand({ data: JSON.stringify({ jobs: [{ incident_id: 'A' }] }) }).length, 1);
  assert.strictEqual(expand({ jobs: [{ incident_id: 'A' }] }).length, 1);
  assert.strictEqual(expand({ data: { jobs: 'oops' } }).length, 0);
});
test('escalation request_id is deterministic per (escalation, stage) so retries are idempotent', () => {
  const build = (j) => runCode('wf05', 'Build Escalation Notification', { json: j })[0].json;
  const a = build({ escalation_id: 12, incident_id: 'INC-0007', stage: 'REMINDER_1' });
  const b = build({ escalation_id: 12, incident_id: 'INC-0007', stage: 'REMINDER_1' });
  const c = build({ escalation_id: 12, incident_id: 'INC-0007', stage: 'ESCALATED' });
  assert.strictEqual(a.request_id, b.request_id); assert.strictEqual(a.request_id, 'escalation-12-REMINDER_1'); assert.notStrictEqual(a.request_id, c.request_id);
  assert.strictEqual(a.notification.severity, 'MEDIUM'); assert.strictEqual(c.notification.severity, 'HIGH');
});
test('"Expand Due Escalations" tolerates a missing list', () => { assert.strictEqual(runCode('wf05', 'Expand Due Escalations', { json: {} }).length, 0); assert.strictEqual(runCode('wf05', 'Expand Due Escalations', { json: { escalations: [{ escalation_id: 1 }] } }).length, 1); });
test('the AI agent prompt forbids diagnosis and requires exact evidence references; schema is closed', () => {
  const sys = node('wf05', 'Generate AI Triage Brief').parameters.options.systemMessage;
  assert.ok(/Do not diagnose/i.test(sys)); assert.ok(/copied exactly/i.test(sys)); assert.ok(/not a diagnosis/i.test(sys));
  const schema = JSON.parse(node('wf05', 'Triage Brief Output Schema').parameters.inputSchema);
  assert.strictEqual(schema.additionalProperties, false); assert.strictEqual(schema.properties.confidence.maximum, 1);
});

/* ---------- summary ---------- */
console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) {
  for (const f of failures) console.log(`\n- ${f.title}\n  ${f.e.stack.split('\n').slice(0, 3).join('\n  ')}`);
  process.exit(1);
}
