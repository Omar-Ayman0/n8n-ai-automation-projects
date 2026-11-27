#!/usr/bin/env node
/**
 * Offline logic tests for the five ASTROHEALTH n8n workflows (workflows/*.json).
 *
 * What this is:  the Code nodes, Set/IF expressions and node graph are extracted from the exported JSON files and run
 *                in Node with synthetic payloads. Expressions are evaluated with a small helper that supports only the
 *                n8n features these workflows use ($json, $('Node').first()/.item, $input).
 * What this is NOT: an n8n execution. No webhook is called, no HTTP request leaves the process, Gemini is never
 *                invoked and the ASTROHEALTH backend is not running. Whether Gemini obeys the prompts is not tested.
 *
 * Usage: node astrohealth-n8n-automation/tests/run-code-node-tests.js   (writes tests/OFFLINE_TEST_REPORT.md)
 */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const DIR = path.join(__dirname, '..', 'workflows');
const FILES = { wf01: '01-health-alert-orchestrator.json', wf02: '02-ai-health-assistant.json', wf03: '03-incident-review.json', wf04: '04-sync-monitoring.json', wf05: '05-smart-triage-escalation-watcher.json' };
const WF = Object.fromEntries(Object.entries(FILES).map(([k, f]) => [k, JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))]));

const results = [];
const test = (group, name, fn) => { try { results.push({ group, name, ok: true, note: fn() || '' }); } catch (e) { results.push({ group, name, ok: false, note: e.message }); } };
const eq = (a, b, m) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error((m || 'mismatch') + ': got ' + JSON.stringify(a) + ' expected ' + JSON.stringify(b)); };
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

// ---------- helpers: nodes, expressions, Set / IF / Code evaluation ----------
const node = (w, n) => { const x = WF[w].nodes.find((k) => k.name === n); if (!x) throw new Error('node not found: ' + w + ' / ' + n); return x; };
const strip = (e) => e.replace(/^=\s*\{\{\s*/, '').replace(/\s*\}\}\s*$/, '');
function ex(expr, ctx = {}) {
  const nodes = ctx.nodes || {};
  const $ = (name) => { if (!(name in nodes)) throw new Error('expression referenced missing node: ' + name); return { first: () => ({ json: nodes[name] }), item: { json: nodes[name] } }; };
  return new Function('$json', '$', '$input', 'return (' + strip(expr) + ')')(ctx.json, $, ctx.input);
}
function runSet(w, n, ctx) {
  const p = node(w, n).parameters;
  if (p.mode === 'raw') { const v = ex(p.jsonOutput, ctx); return typeof v === 'string' ? JSON.parse(v) : v; }
  const out = {}; for (const a of p.assignments.assignments) out[a.name] = ex(a.value, ctx); return out;
}
function condResults(w, n, ctx) {
  return node(w, n).parameters.conditions.conditions.map((c) => {
    const left = ex(c.leftValue, ctx), op = c.operator;
    if (op.type === 'string' && op.operation === 'notEmpty') return left !== undefined && left !== null && left !== '';
    if (op.type === 'string' && op.operation === 'equals') return left === c.rightValue;
    if (op.type === 'boolean' && op.operation === 'true') return left === true;
    throw new Error('unsupported operator ' + op.type + '/' + op.operation);
  });
}
const runIf = (w, n, ctx) => condResults(w, n, ctx).every(Boolean);
function runCode(w, n, { nodes = {}, input = {} } = {}) {
  const $ = (name) => { if (!(name in nodes)) throw new Error('code referenced missing node: ' + name); return { first: () => ({ json: nodes[name] }), item: { json: nodes[name] } }; };
  const inp = { first: () => ({ json: input }), all: () => [{ json: input }] };
  return new Function('$', '$input', '$json', node(w, n).parameters.jsCode)($, inp, input).map((x) => x.json);
}
const C = (w) => WF[w].connections;
const targets = (w, n, out = 0, kind = 'main') => ((C(w)[n] && C(w)[n][kind] && C(w)[n][kind][out]) || []).map((x) => x.node);

// =====================================================================================================
// WF01 — Health Alert Orchestrator
// =====================================================================================================
const G1 = 'WF01 Health Alert Orchestrator';
const event = (o = {}) => ({ event_id: 'EVT-1', astronaut_id: 'ASTRO_01', severity: 'HIGH', needs_human_review: true, anomaly_score: 0.82, explanation: 'Heart rate above personal baseline for 20 minutes.', created_at: '2026-11-14T04:59:00Z', ...o });
const envelope = (o = {}, e = {}) => ({ schema_version: '1.0', event_type: 'HEALTH_REVIEW_REQUIRED', event_id: 'EVT-1', astronaut_id: 'ASTRO_01', emission_id: 'EM-1', engine_instance_id: 'ENG-1', run: 1, sequence: 3, emitted_at: '2026-11-14T05:00:00Z', event: event(e), ...o });
const wf01Ctx = (body) => { const webhook = { body }; const norm = runSet('wf01', 'Normalize Alert', { json: webhook }); return { json: norm, nodes: { Webhook: webhook, 'Normalize Alert': norm } }; };
const wf01Valid = (body) => runIf('wf01', 'Validate Review Event', wf01Ctx(body));
test(G1, 'Normalize Alert extracts identity, run/sequence, score and keeps the complete original envelope', () => {
  const b = envelope(); const r = runSet('wf01', 'Normalize Alert', { json: { body: b } });
  eq([r.event_id, r.astronaut_id, r.emission_id, r.engine_instance_id, r.run, r.sequence, r.severity, r.anomaly_score, r.needs_human_review], ['EVT-1', 'ASTRO_01', 'EM-1', 'ENG-1', 1, 3, 'HIGH', 0.82, true]);
  eq(r.engine_envelope, b); });
test(G1, 'Normalize Alert: invalid run / sequence / anomaly_score become null (not 0), non-string ids become empty', () => {
  const r = runSet('wf01', 'Normalize Alert', { json: { body: envelope({ run: 0, sequence: 2.5, event_id: 42, astronaut_id: null }, { anomaly_score: '0.9' }) } });
  eq([r.run, r.sequence, r.anomaly_score, r.event_id, r.astronaut_id], [null, null, null, '', '']); });
test(G1, 'Normalize Alert: created_at falls back event.created_at > body.created_at > event.timestamp > body.timestamp', () => {
  const f = (b) => runSet('wf01', 'Normalize Alert', { json: { body: b } }).created_at;
  eq(f({ event: { created_at: 'A' }, created_at: 'B', timestamp: 'D' }), 'A'); eq(f({ event: { timestamp: 'C' }, created_at: 'B' }), 'B'); eq(f({ event: { timestamp: 'C' }, timestamp: 'D' }), 'C'); eq(f({ timestamp: 'D' }), 'D'); eq(f({}), ''); });
test(G1, 'Normalize Alert tolerates an empty or non-object body without throwing', () => { for (const body of [undefined, null, [], 'text']) { const r = runSet('wf01', 'Normalize Alert', { json: { body } }); eq([r.event_id, r.run, r.engine_envelope && typeof r.engine_envelope], ['', null, 'object']); } });
test(G1, 'Validate Review Event accepts a complete HEALTH_REVIEW_REQUIRED envelope (all 6 conditions)', () => { eq(condResults('wf01', 'Validate Review Event', wf01Ctx(envelope())), [true, true, true, true, true, true]); });
const rejects = [
  ['wrong schema_version', envelope({ schema_version: '2.0' })], ['other event_type (HEALTH_EVENT_RESOLVED)', envelope({ event_type: 'HEALTH_EVENT_RESOLVED' })],
  ['missing emission_id', envelope({ emission_id: undefined })], ['missing engine_instance_id', envelope({ engine_instance_id: '' })],
  ['run = 0', envelope({ run: 0 })], ['sequence not an integer', envelope({ sequence: 1.5 })],
  ['event_id with surrounding whitespace', envelope({ event_id: ' EVT-1', event: event({ event_id: ' EVT-1' }) })],
  ['event.event_id differs from body.event_id', envelope({}, { event_id: 'EVT-2' })], ['event.astronaut_id differs from body', envelope({}, { astronaut_id: 'ASTRO_02' })],
  ['needs_human_review false', envelope({}, { needs_human_review: false })], ['needs_human_review missing', envelope({}, { needs_human_review: undefined })],
  ['anomaly_score above 1', envelope({}, { anomaly_score: 1.2 })], ['anomaly_score negative', envelope({}, { anomaly_score: -0.1 })], ['anomaly_score is a string', envelope({}, { anomaly_score: '0.8' })], ['anomaly_score is NaN', envelope({}, { anomaly_score: NaN })],
  ['blank severity', envelope({}, { severity: '  ' })], ['blank explanation', envelope({}, { explanation: '' })],
  ['unparseable emitted_at', envelope({ emitted_at: 'yesterday' })], ['no timestamp anywhere', envelope({}, { created_at: undefined })], ['event missing', envelope({ event: undefined })], ['event is an array', envelope({ event: [] })] ];
test(G1, 'Validate Review Event rejects ' + rejects.length + ' malformed or ineligible envelopes (each one individually)', () => { const bad = rejects.filter(([, b]) => wf01Valid(b)).map(([n]) => n); eq(bad, [], 'accepted but should be rejected'); return rejects.length + ' cases'; });
test(G1, 'Validate Review Event: needs_human_review may sit at the body root when absent from the event', () => { const b = envelope({ needs_human_review: true }, { needs_human_review: undefined }); ok(wf01Valid(b)); });
const upsert = (o = {}) => ({ statusCode: 200, body: { incident_id: 'INC-0001', event_id: 'EVT-1', astronaut_id: 'ASTRO_01' }, ...o });
const wf01Back = (resp) => runIf('wf01', 'Validate Backend Response', { json: resp, nodes: { 'Normalize Alert': runSet('wf01', 'Normalize Alert', { json: { body: envelope() } }) } });
test(G1, 'Validate Backend Response: 200 and 201 with matching event/astronaut ids and an incident_id pass', () => { ok(wf01Back(upsert())); ok(wf01Back(upsert({ statusCode: 201 }))); });
test(G1, 'Validate Backend Response: 202, 400, 500 and 3xx do not pass', () => { for (const s of [202, 204, 302, 400, 409, 500]) ok(!wf01Back(upsert({ statusCode: s })), 'status ' + s); });
test(G1, 'Validate Backend Response: mismatched event_id / astronaut_id, blank or non-string incident_id and non-object bodies do not pass', () => {
  for (const b of [{ ...upsert().body, event_id: 'EVT-9' }, { ...upsert().body, astronaut_id: 'ASTRO_09' }, { ...upsert().body, incident_id: '  ' }, { ...upsert().body, incident_id: 7 }, [], null, 'ok']) ok(!wf01Back(upsert({ body: b })), JSON.stringify(b)); });
test(G1, 'Build ACK returns the original delivery identity plus the backend incident_id and "processing: completed"', () => {
  const norm = runSet('wf01', 'Normalize Alert', { json: { body: envelope() } });
  const ack = runSet('wf01', 'Build ACK', { json: {}, nodes: { 'Normalize Alert': norm, 'Backend Incident Upsert': upsert() } });
  eq(ack, { accepted: true, schema_version: '1.0', event_id: 'EVT-1', emission_id: 'EM-1', engine_instance_id: 'ENG-1', incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', run: 1, sequence: 3, processing: 'completed' });
  // the backend dispatcher only marks an outbox row delivered when accepted === true and event_id matches
  ok(ack.accepted === true && ack.event_id === 'EVT-1'); return 'ACK shape matches the check performed by the backend dispatcher (routes/api.js).'; });
test(G1, 'HTTP codes: success 200, invalid event 400 (no backend call), backend failure 502', () => {
  eq(node('wf01', 'Return Success ACK').parameters.options.responseCode, 200); eq(node('wf01', 'Rejected - Invalid Event').parameters.options.responseCode, 400); eq(node('wf01', 'Return Backend Error').parameters.options.responseCode, 502);
  eq(JSON.parse(node('wf01', 'Rejected - Invalid Event').parameters.responseBody).error, 'INVALID_REVIEW_EVENT'); eq(JSON.parse(node('wf01', 'Return Backend Error').parameters.responseBody).error, 'BACKEND_UPSERT_FAILED'); });
test(G1, 'Wiring: valid -> upsert -> verify -> ACK; invalid -> 400 without touching the backend; upsert error or bad response -> 502', () => {
  eq(targets('wf01', 'Webhook'), ['Normalize Alert']); eq(targets('wf01', 'Normalize Alert'), ['Validate Review Event']);
  eq(targets('wf01', 'Validate Review Event', 0), ['Backend Incident Upsert']); eq(targets('wf01', 'Validate Review Event', 1), ['Rejected - Invalid Event']);
  eq(targets('wf01', 'Backend Incident Upsert', 0), ['Validate Backend Response']); eq(targets('wf01', 'Backend Incident Upsert', 1), ['Return Backend Error']);
  eq(targets('wf01', 'Validate Backend Response', 0), ['Build ACK']); eq(targets('wf01', 'Validate Backend Response', 1), ['Return Backend Error']); eq(targets('wf01', 'Build ACK'), ['Return Success ACK']); });
test(G1, 'The upsert node forwards the original envelope, has a 15 s timeout, no automatic retry, and keeps non-2xx responses (neverError)', () => {
  const n = node('wf01', 'Backend Incident Upsert'); eq([n.parameters.jsonBody, n.parameters.options.timeout, n.retryOnFail, n.onError], ['={{ $json.engine_envelope }}', 15000, false, 'continueErrorOutput']);
  eq(n.parameters.options.response.response.neverError, true); });

// =====================================================================================================
// WF02 — AI Health Assistant
// =====================================================================================================
const G2 = 'WF02 AI Health Assistant';
const ASTRO = 'ASTRO_04';
const req = (o = {}) => ({ schema_version: '1.0', request_id: 'req-001', astronaut_id: ASTRO, request_type: 'HEALTH_BRIEFING', question: '', ...o });
const wf02Valid = (body, norm) => { const n = norm || runSet('wf02', 'Normalize Request', { json: { body } }); return runIf('wf02', 'Validate Health Request', { json: n, nodes: { Webhook: { body } } }); };
test(G2, 'Validate Health Request accepts a HEALTH_BRIEFING without a question and a QUESTION with one', () => { ok(wf02Valid({ ...req(), question: undefined })); ok(wf02Valid(req({ request_type: 'QUESTION', question: 'Why is my heart rate flagged?' }))); });
const bad02 = [['wrong schema_version', req({ schema_version: '2.0' })], ['blank request_id', req({ request_id: '  ' })], ['blank astronaut_id', req({ astronaut_id: '' })], ['unsupported request_type', req({ request_type: 'DIAGNOSE' })], ['QUESTION without a question', req({ request_type: 'QUESTION', question: '   ' })],
  ['request_id padded with spaces', req({ request_id: ' req-001 ' })], ['request_id of 129 characters', req({ request_id: 'x'.repeat(129) })], ['astronaut_id of 65 characters', req({ astronaut_id: 'A'.repeat(65) })], ['question of 2001 characters', req({ request_type: 'QUESTION', question: 'q'.repeat(2001) })], ['astronaut_id padded', req({ astronaut_id: ' ASTRO_04' })]];
test(G2, 'Validate Health Request rejects ' + bad02.length + ' invalid requests', () => { const bad = bad02.filter(([, b]) => wf02Valid(b)).map(([n]) => n); eq(bad, []); });
test(G2, 'Validate Health Request: boundaries are inclusive (128-char request_id, 64-char astronaut_id, 2000-char question)', () => { ok(wf02Valid(req({ request_id: 'x'.repeat(128), astronaut_id: 'A'.repeat(64), request_type: 'QUESTION', question: 'q'.repeat(2000) }))); });
test(G2, 'A non-string question is normalised to "" and the original type is checked against the raw webhook body', () => {
  const body = req({ request_type: 'HEALTH_BRIEFING', question: 12345 }); eq(runSet('wf02', 'Normalize Request', { json: { body } }).question, ''); ok(!wf02Valid(body), 'numeric question should be rejected even for a briefing'); });

// --- Validate & Build Response ---
const REPORT = { astronaut_id: ASTRO, health_status: 'ATTENTION', severity: 'MEDIUM', needs_human_review: true, last_updated_at: '2026-11-14T05:00:00', data_freshness: 'STALE', source: 'engine', event_id: 'EVT-77', timestamp: '2026-11-14 05:00:00' };
const EVENTS = { astronaut_id: ASTRO, events: [{ event_id: 'EVT-77', start: '2026-11-14 04:40:00', severity: 'MEDIUM' }], last_updated_at: '2026-11-14T05:00:00', data_freshness: 'STALE', source: 'engine' };
const step = (tool, observation) => ({ action: { tool }, observation });
const BOTH = [step('get_health_report', JSON.stringify(REPORT)), step('get_review_events', JSON.stringify(EVENTS))];
const ai = (o = {}) => ({ status: 'SUCCESS', request_id: 'req-001', astronaut_id: ASTRO, request_type: 'HEALTH_BRIEFING', summary: 'Heart rate is above the personal baseline; review is recommended.', key_findings: ['HR elevated'], health_status: 'ATTENTION', severity: 'MEDIUM', needs_human_review: 'TRUE', review_focus: ['Heart rate'], evidence: [{ source: 'get_health_report', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' }, { source: 'get_review_events', event_id: 'EVT-77', timestamp: '2026-11-14T04:40:00' }], limitations: ['Synthetic data.'], ...o });
const build = (out, steps = BOTH, request = req()) => runCode('wf02', 'Validate & Build Response', { nodes: { 'Normalize Request': request }, input: { output: out, intermediateSteps: steps } })[0];
const failsWith = (r, reason, status = 502) => { eq([r.accepted, r.error, r.validation_reason, r.http_status], [false, 'INVALID_AI_RESPONSE', reason, status]); };
test(G2, 'Happy path: verified briefing is accepted; UNKNOWN/TRUE encodings are decoded to null/boolean; HTTP 200', () => {
  const r = build(ai()); eq([r.accepted, r.status, r.http_status, r.needs_human_review, r.health_status, r.severity, r.request_id, r.astronaut_id, r.request_type], [true, 'SUCCESS', 200, true, 'ATTENTION', 'MEDIUM', 'req-001', ASTRO, 'HEALTH_BRIEFING']);
  const u = build(ai({ health_status: 'UNKNOWN', severity: 'UNKNOWN', needs_human_review: 'UNKNOWN' })); eq([u.health_status, u.severity, u.needs_human_review], [null, null, null]);
  eq(build(ai({ needs_human_review: 'FALSE' })).needs_human_review, false); });
test(G2, 'Output carries a disclaimer and freshness limitations; tool payloads and reasoning are not returned', () => {
  const r = build(ai()); ok(r.limitations.includes('Synthetic simulator data; research prototype, not a medical device.')); ok(r.limitations.some((l) => l.startsWith('Earth synchronization')));
  eq(Object.keys(r).sort(), ['accepted', 'astronaut_id', 'evidence', 'generated_at', 'health_status', 'http_status', 'key_findings', 'limitations', 'needs_human_review', 'request_id', 'request_type', 'review_focus', 'schema_version', 'severity', 'status', 'summary']); });
test(G2, 'Freshness: complete backend metadata adds no per-tool warning; missing last_updated_at / data_freshness / source adds one', () => {
  ok(!build(ai()).limitations.some((l) => /freshness|source metadata/.test(l)));
  const bare = [step('get_health_report', JSON.stringify({ astronaut_id: ASTRO, health_status: 'OK', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' })), BOTH[1]];
  const r = build(ai(), bare); ok(r.limitations.some((l) => l.startsWith('get_health_report: backend freshness metadata is incomplete'))); ok(r.limitations.some((l) => l.startsWith('get_health_report: backend source metadata'))); });
test(G2, 'Limitations are de-duplicated', () => { const r = build(ai({ limitations: ['Synthetic simulator data; research prototype, not a medical device.', 'x', 'x'] })); eq(r.limitations.filter((l) => l === 'x').length, 1); eq(r.limitations.filter((l) => l.startsWith('Synthetic simulator')).length, 1); });
test(G2, 'Request identity echo is enforced: request_id, astronaut_id and request_type must equal the incoming values', () => {
  failsWith(build(ai({ request_id: 'req-002' })), 'REQUEST_ID_MISMATCH'); failsWith(build(ai({ astronaut_id: 'ASTRO_01' })), 'ASTRONAUT_ID_MISMATCH');
  failsWith(build(ai({ request_type: 'QUESTION' })), 'REQUEST_TYPE_MISMATCH'); });
test(G2, 'Data isolation: a tool payload that mentions another astronaut_id anywhere rejects the whole answer (TOOL_ASTRONAUT_MISMATCH)', () => {
  failsWith(build(ai(), [step('get_health_report', JSON.stringify({ ...REPORT, astronaut_id: 'ASTRO_01' })), BOTH[1]]), 'TOOL_ASTRONAUT_MISMATCH');
  failsWith(build(ai(), [BOTH[0], step('get_review_events', JSON.stringify({ events: [{ astronaut_id: 'ASTRO_02', event_id: 'EVT-77' }] }))]), 'TOOL_ASTRONAUT_MISMATCH'); });
test(G2, 'Evidence must exist in what the tools returned: an invented event_id or timestamp is rejected (UNVERIFIED_EVIDENCE)', () => {
  failsWith(build(ai({ evidence: [{ source: 'get_health_report', event_id: 'EVT-999', timestamp: '2026-11-14T05:00:00' }] })), 'UNVERIFIED_EVIDENCE');
  failsWith(build(ai({ evidence: [{ source: 'get_health_report', event_id: 'EVT-77', timestamp: '2030-01-01T00:00:00' }] })), 'UNVERIFIED_EVIDENCE'); });
test(G2, 'Evidence citing a tool that was never called (or only returned an error) is rejected', () => {
  failsWith(build(ai({ status: 'PARTIAL' }), [BOTH[0]]), 'UNVERIFIED_EVIDENCE');
  failsWith(build(ai({ status: 'PARTIAL', evidence: [{ source: 'get_health_report', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' }] }), [step('get_health_report', JSON.stringify({ statusCode: 500, body: { error: 'boom' } }))]), 'UNVERIFIED_EVIDENCE'); });
test(G2, 'Timestamp separator is normalised: "2026-11-14 05:00:00" from the backend matches "2026-11-14T05:00:00" from the model', () => {
  const r = build(ai({ evidence: [{ source: 'get_health_report', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' }] }), BOTH); eq(r.accepted, true); });
test(G2, 'Tool observations are parsed from serialized JSON, LangChain text blocks and { statusCode, body } wrappers with an object body', () => {
  const wrapped = [step('get_health_report', [{ type: 'text', text: JSON.stringify(REPORT) }]), step('get_review_events', { statusCode: 200, body: EVENTS })]; eq(build(ai(), wrapped).accepted, true); });
test(G2, 'A { statusCode, body } wrapper whose body is a JSON *string* is treated as usable but its content is not searched, so evidence fails closed', () => {
  const wrapped = [BOTH[0], step('get_review_events', { statusCode: 200, body: JSON.stringify(EVENTS) })]; failsWith(build(ai(), wrapped), 'UNVERIFIED_EVIDENCE'); return 'Fails safe (answer rejected), but would reject a genuine answer if a tool ever returned a string body.'; });
test(G2, 'HEALTH_BRIEFING + SUCCESS requires BOTH tools; PARTIAL with one usable tool is allowed', () => {
  failsWith(build(ai({ evidence: [ai().evidence[0]] }), [BOTH[0]]), 'MISSING_BRIEFING_TOOLS'); const p = build(ai({ status: 'PARTIAL', evidence: [ai().evidence[0]] }), [BOTH[0]]); eq([p.accepted, p.status], [true, 'PARTIAL']); });
test(G2, 'QUESTION requests may succeed with a single tool', () => { const r = build(ai({ request_type: 'QUESTION', evidence: [ai().evidence[0]] }), [BOTH[0]], req({ request_type: 'QUESTION', question: 'Why flagged?' })); eq(r.accepted, true); });
test(G2, 'SUCCESS or PARTIAL with no evidence is rejected (MISSING_EVIDENCE)', () => { failsWith(build(ai({ evidence: [] })), 'MISSING_EVIDENCE'); failsWith(build(ai({ status: 'PARTIAL', evidence: [] })), 'MISSING_EVIDENCE'); });
test(G2, 'UNAVAILABLE becomes HTTP 503 HEALTH_DATA_UNAVAILABLE', () => { const r = build(ai({ status: 'UNAVAILABLE', evidence: [], key_findings: [] })); eq([r.accepted, r.error, r.http_status], [false, 'HEALTH_DATA_UNAVAILABLE', 503]); });
test(G2, 'OUT_OF_SCOPE is accepted only when it carries no health data (no evidence, findings, status, severity or review flag)', () => {
  const mk = (o = {}) => ai({ status: 'OUT_OF_SCOPE', summary: 'The requested astronaut is outside the authorized context.', key_findings: [], review_focus: [], evidence: [], health_status: 'UNKNOWN', severity: 'UNKNOWN', needs_human_review: 'UNKNOWN', ...o }); // fresh object per call: the node mutates its input
  const r = build(mk(), []); eq([r.accepted, r.status, r.http_status, r.health_status, r.needs_human_review], [true, 'OUT_OF_SCOPE', 200, null, null]);
  failsWith(build(mk({ key_findings: ['ASTRO_02 HR is 80'] }), []), 'OUT_OF_SCOPE_HEALTH_DATA'); failsWith(build(mk({ health_status: 'NORMAL' }), []), 'OUT_OF_SCOPE_HEALTH_DATA'); failsWith(build(mk({ needs_human_review: 'FALSE' }), []), 'OUT_OF_SCOPE_HEALTH_DATA'); });
test(G2, 'Structure and type checks: bad status, missing arrays, too many findings/focus items, bad needs_human_review encoding, bad evidence source', () => {
  failsWith(build(ai({ status: 'MAYBE' })), 'INVALID_STATUS'); failsWith(build(ai({ key_findings: undefined })), 'INVALID_RESPONSE_STRUCTURE'); failsWith(build(ai({ limitations: 'none' })), 'INVALID_RESPONSE_STRUCTURE');
  failsWith(build(ai({ key_findings: ['1', '2', '3', '4', '5', '6'] })), 'INVALID_FIELD_TYPES'); failsWith(build(ai({ review_focus: ['1', '2', '3', '4'] })), 'INVALID_FIELD_TYPES');
  failsWith(build(ai({ needs_human_review: true })), 'INVALID_REVIEW_ENCODING'); failsWith(build(ai({ evidence: [{ source: 'web_search', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' }] })), 'INVALID_FIELD_TYPES'); });
test(G2, 'Summary must be non-empty and at most 80 words', () => { failsWith(build(ai({ summary: '   ' })), 'INVALID_SUMMARY'); failsWith(build(ai({ summary: Array(81).fill('word').join(' ') })), 'INVALID_SUMMARY'); eq(build(ai({ summary: Array(80).fill('word').join(' ') })).accepted, true); });
test(G2, 'Model output may be a JSON string; invalid JSON, arrays and non-objects are rejected', () => {
  eq(build(JSON.stringify(ai())).accepted, true); failsWith(build('not json'), 'INVALID_JSON'); failsWith(build([]), 'INVALID_OUTPUT'); });
test(G2, 'Return Health Explanation strips http_status and validation_reason before responding; response code comes from http_status', () => {
  const fail = build(ai({ request_id: 'zzz' })); const body = JSON.parse(ex(node('wf02', 'Return Health Explanation').parameters.responseBody, { json: fail }));
  ok(!('http_status' in body) && !('validation_reason' in body)); eq(body.error, 'INVALID_AI_RESPONSE'); eq(node('wf02', 'Return Health Explanation').parameters.options.responseCode, '={{ $json.http_status }}'); });
test(G2, 'Known limitation: evidence is checked field by field, not as a pair (event_id from one event + timestamp from another passes)', () => {
  const ev = { source: 'get_review_events', event_id: 'EVT-77', timestamp: '2026-11-14T05:00:00' }; // timestamp belongs to the report, event_id to the events list
  eq(build(ai({ evidence: [ev] })).accepted, true); return 'Documented in README section 11. The check proves the references exist in the tool data, not that they belong together.'; });
test(G2, 'Known limitation: UNKNOWN event_id/timestamp always verifies, and health_status / severity are not cross-checked against the report', () => {
  eq(build(ai({ evidence: [{ source: 'get_health_report', event_id: 'UNKNOWN', timestamp: 'UNKNOWN' }] })).accepted, true);
  eq(build(ai({ health_status: 'CRITICAL', severity: 'HIGH' })).accepted, true); return 'The validator guards structure, identity and references. Prose and engine values are not semantically verified.'; });
test(G2, 'Error path: agent error output -> "Build AI Error Response" (503 AI_ASSISTANT_UNAVAILABLE, monitoring stays independent)', () => {
  eq(targets('wf02', 'AI Health Agent', 1), ['Build AI Error Response']); eq(targets('wf02', 'Validate & Build Response', 1), ['Build AI Error Response']); eq(targets('wf02', 'Build AI Error Response'), ['Return Health Explanation']);
  const r = runSet('wf02', 'Build AI Error Response', { json: {}, nodes: { 'Normalize Request': req() } }); eq([r.accepted, r.error, r.http_status, r.request_id], [false, 'AI_ASSISTANT_UNAVAILABLE', 503, 'req-001']); });
test(G2, 'Agent wiring: Gemini model, two read-only HTTP tools and a structured output parser; tools pass the fixed astronaut_id from "Normalize Request"', () => {
  eq(targets('wf02', 'Google Gemini Chat Model', 0, 'ai_languageModel'), ['AI Health Agent']); eq(targets('wf02', 'get_health_report', 0, 'ai_tool'), ['AI Health Agent']); eq(targets('wf02', 'get_review_events', 0, 'ai_tool'), ['AI Health Agent']); eq(targets('wf02', 'Structured Output Parser', 0, 'ai_outputParser'), ['AI Health Agent']);
  for (const t of ['get_health_report', 'get_review_events']) { const p = node('wf02', t).parameters; ok(p.queryParameters.parameters.some((q) => q.name === 'astronaut_id' && q.value.includes("$('Normalize Request')"))); ok(!p.method || p.method === 'GET'); }
  ok(node('wf02', 'get_review_events').parameters.queryParameters.parameters.some((q) => q.name === 'review_only' && q.value === 'true'));
});
test(G2, 'The agent returns its tool trace (intermediate steps, 5 iterations max) and the model runs at low temperature', () => {
  const o = node('wf02', 'AI Health Agent').parameters.options; eq([o.returnIntermediateSteps, o.maxIterations], [true, 5]); const t = node('wf02', 'Google Gemini Chat Model').parameters.options.temperature; ok(t !== undefined && t <= 0.3, 'temperature ' + t); return 'temperature=' + t; });
test(G2, 'Output parser schema lists every field the validator reads, and the system prompt names the same statuses', () => {
  const sch = JSON.parse(node('wf02', 'Structured Output Parser').parameters.inputSchema); const need = ['status', 'request_id', 'astronaut_id', 'request_type', 'summary', 'key_findings', 'health_status', 'severity', 'needs_human_review', 'review_focus', 'evidence', 'limitations'];
  eq(sch.required, need); const sys = node('wf02', 'AI Health Agent').parameters.options.systemMessage; for (const s of ['SUCCESS', 'PARTIAL', 'UNAVAILABLE', 'OUT_OF_SCOPE']) ok(sys.includes(s), s); });

// =====================================================================================================
// WF03 — Incident Review & Acknowledgment
// =====================================================================================================
const G3 = 'WF03 Incident Review & Acknowledgment';
const act = (o = {}) => ({ schema_version: '1.0', request_id: 'rev-001', incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', action: 'ACKNOWLEDGE', reviewer_id: 'doctor_1', notes: 'seen', ...o });
const wf03Valid = (body) => runIf('wf03', 'Validate Review Action', { json: runSet('wf03', 'Normalize Action', { json: { body } }), nodes: { Webhook: { body } } });
test(G3, 'Normalize Action trims strings and turns non-strings into ""', () => { const r = runSet('wf03', 'Normalize Action', { json: { body: act({ incident_id: '  INC-1 ', reviewer_id: 7, notes: 3 }) } }); eq([r.incident_id, r.reviewer_id, r.notes], ['INC-1', '', '']); });
test(G3, 'Validate Review Action accepts ACKNOWLEDGE, START_REVIEW and COMPLETE_REVIEW', () => { for (const a of ['ACKNOWLEDGE', 'START_REVIEW', 'COMPLETE_REVIEW']) ok(wf03Valid(act({ action: a })), a); ok(wf03Valid(act({ notes: undefined }))); });
const bad03 = [['unsupported action RESOLVE', act({ action: 'RESOLVE' })], ['lower-case action', act({ action: 'acknowledge' })], ['missing request_id', act({ request_id: '' })], ['missing incident_id', act({ incident_id: undefined })], ['missing astronaut_id', act({ astronaut_id: '' })], ['missing reviewer_id', act({ reviewer_id: '  ' })], ['wrong schema_version', act({ schema_version: '0.9' })], ['notes is a number', act({ notes: 12 })], ['notes is an object', act({ notes: { a: 1 } })]];
test(G3, 'Validate Review Action rejects ' + bad03.length + ' invalid requests', () => { const bad = bad03.filter(([, b]) => wf03Valid(b)).map(([n]) => n); eq(bad, []); });
const back = (o = {}, action = 'ACKNOWLEDGE') => { const prev = { ACKNOWLEDGE: ['PENDING_MEDICAL_REVIEW', 'ACKNOWLEDGED'], START_REVIEW: ['ACKNOWLEDGED', 'IN_REVIEW'], COMPLETE_REVIEW: ['IN_REVIEW', 'REVIEW_COMPLETED'] }[action]; return { statusCode: 200, body: { success: true, request_id: 'rev-001', incident_id: 'INC-0001', astronaut_id: 'ASTRO_01', action, previous_status: prev[0], new_status: prev[1], status: prev[1], persisted: true, actor: 'doctor_1', created_at: '2026-11-14T05:10:00.000Z' }, ...o }; };
const check = (resp, action = 'ACKNOWLEDGE') => runCode('wf03', 'Validate Backend Response', { nodes: { 'Normalize Action': runSet('wf03', 'Normalize Action', { json: { body: act({ action }) } }) }, input: resp })[0];
test(G3, 'Each action must produce its own transition: ACKNOWLEDGE, START_REVIEW, COMPLETE_REVIEW -> accepted, 200, persisted', () => {
  for (const a of ['ACKNOWLEDGE', 'START_REVIEW', 'COMPLETE_REVIEW']) { const r = check(back({}, a), a); eq([r.accepted, r.http_status, r.persisted, r.action], [true, 200, true, a]); } eq(check(back()).updated_at, '2026-11-14T05:10:00.000Z'); });
test(G3, 'Backend HTTP status mapping: 404, 409, 401/403, 400/422, 429 and 5xx, other non-2xx, and invalid codes', () => {
  const m = (s) => { const r = check(back({ statusCode: s })); return [r.error, r.http_status]; };
  eq(m(404), ['INCIDENT_NOT_FOUND', 404]); eq(m(409), ['REVIEW_ACTION_CONFLICT', 409]); eq(m(401), ['REVIEW_ACTION_FORBIDDEN', 403]); eq(m(403), ['REVIEW_ACTION_FORBIDDEN', 403]);
  eq(m(400), ['BACKEND_VALIDATION_ERROR', 400]); eq(m(422), ['BACKEND_VALIDATION_ERROR', 400]); eq(m(429), ['BACKEND_UNAVAILABLE', 503]); eq(m(500), ['BACKEND_UNAVAILABLE', 503]); eq(m(503), ['BACKEND_UNAVAILABLE', 503]);
  eq(m(302), ['UNEXPECTED_BACKEND_RESPONSE', 502]); eq(m(undefined), ['INVALID_BACKEND_RESPONSE', 502]); eq(m('abc'), ['INVALID_BACKEND_RESPONSE', 502]); eq(m(99), ['INVALID_BACKEND_RESPONSE', 502]); eq(m('200') && check(back({ statusCode: '200' })).accepted, true); });
const mism = [['body is not an object', back({ body: 'ok' }), 'INVALID_RESPONSE_BODY'], ['body is an array', back({ body: [] }), 'INVALID_RESPONSE_BODY'], ['success is not true', back({ body: { ...back().body, success: 'yes' } }), 'BACKEND_ACTION_FAILED'],
  ['incident_id differs', back({ body: { ...back().body, incident_id: 'INC-9' } }), 'IDENTITY_MISMATCH'], ['astronaut_id differs', back({ body: { ...back().body, astronaut_id: 'ASTRO_9' } }), 'IDENTITY_MISMATCH'], ['request_id differs', back({ body: { ...back().body, request_id: 'other' } }), 'REQUEST_ID_MISMATCH'],
  ['action differs', back({ body: { ...back().body, action: 'START_REVIEW' } }), 'ACTION_MISMATCH'], ['actor differs from reviewer_id', back({ body: { ...back().body, actor: 'doctor_2' } }), 'REVIEWER_MISMATCH'], ['new_status wrong for the action', back({ body: { ...back().body, new_status: 'IN_REVIEW', status: 'IN_REVIEW' } }), 'STATUS_MISMATCH'],
  ['previous_status missing', back({ body: { ...back().body, previous_status: '' } }), 'STATUS_MISMATCH'], ['previous_status unexpected', back({ body: { ...back().body, previous_status: 'IN_REVIEW' } }), 'PREVIOUS_STATUS_MISMATCH'], ['status differs from new_status', back({ body: { ...back().body, status: 'IN_REVIEW' } }), 'INCONSISTENT_STATUS'],
  ['persisted is not true', back({ body: { ...back().body, persisted: false } }), 'UPDATE_NOT_CONFIRMED'], ['no valid timestamp', back({ body: { ...back().body, created_at: 'soon' } }), 'INVALID_ACTION_TIMESTAMP'], ['no timestamp at all', back({ body: { ...back().body, created_at: undefined } }), 'INVALID_ACTION_TIMESTAMP']];
test(G3, 'A 200 response is still rejected when it does not match the request (' + mism.length + ' mismatch cases, each with its own error code)', () => { const bad = mism.filter(([, r, code]) => { const o = check(r); return !(o.accepted === false && o.error === code && o.http_status === 502); }).map(([n]) => n); eq(bad, []); });
test(G3, 'Failures echo request_id, incident_id and astronaut_id so the caller can reconcile', () => { const r = check(back({ statusCode: 500 })); eq([r.request_id, r.incident_id, r.astronaut_id, r.accepted], ['rev-001', 'INC-0001', 'ASTRO_01', false]); });
test(G3, 'Return Review ACK drops http_status from the body and uses it as the HTTP response code', () => {
  const r = check(back()); const body = ex(node('wf03', 'Return Review ACK').parameters.responseBody, { json: r }); ok(!('http_status' in body)); eq(body.new_status, 'ACKNOWLEDGED'); eq(node('wf03', 'Return Review ACK').parameters.options.responseCode, '={{ $json.http_status }}'); });
test(G3, 'Unreachable backend (error output) -> 503 INCIDENT_SERVICE_UNAVAILABLE with the same identifiers', () => {
  const r = runSet('wf03', 'Build Connection Error', { json: {}, nodes: { 'Normalize Action': runSet('wf03', 'Normalize Action', { json: { body: act() } }) } }); eq([r.accepted, r.error, r.http_status, r.request_id], [false, 'INCIDENT_SERVICE_UNAVAILABLE', 503, 'rev-001']); });
test(G3, 'State-changing call is never retried and never follows redirects; request body carries the idempotency key', () => {
  const n = node('wf03', 'Update Incident Status'); eq([n.retryOnFail, n.onError, n.parameters.options.redirect.redirect.followRedirects, n.parameters.options.timeout], [false, 'continueErrorOutput', false, 15000]);
  ok(n.parameters.jsonBody.includes('request_id: $json.request_id') && n.parameters.jsonBody.includes('reviewer_id: $json.reviewer_id')); ok(n.parameters.url.includes('encodeURIComponent($json.incident_id)')); });
test(G3, 'Wiring: valid -> backend -> validate -> ACK; invalid -> 400; backend error output and failed validation -> error response', () => {
  eq(targets('wf03', 'Validate Review Action', 0), ['Update Incident Status']); eq(targets('wf03', 'Validate Review Action', 1), ['Rejected - Invalid Action']); eq(targets('wf03', 'Update Incident Status', 0), ['Validate Backend Response']); eq(targets('wf03', 'Update Incident Status', 1), ['Build Connection Error']);
  eq(targets('wf03', 'Validate Backend Response', 0), ['Return Review ACK']); eq(targets('wf03', 'Validate Backend Response', 1), ['Build Connection Error']); eq(targets('wf03', 'Build Connection Error'), ['Return Review ACK']); eq(node('wf03', 'Rejected - Invalid Action').parameters.options.responseCode, 400); });
test(G3, 'Known limitation: the transition table is hard-coded in the workflow, so a backend that replays an earlier result would be reported as PREVIOUS_STATUS_MISMATCH', () => {
  const replay = back({ body: { ...back().body, previous_status: 'ACKNOWLEDGED' } }); eq(check(replay).error, 'PREVIOUS_STATUS_MISMATCH'); return 'Reading the backend source shows a reused request_id returns HTTP 409 (no replay), so this is a consistency risk to keep in mind, not an observed failure.'; });

// =====================================================================================================
// WF04 — Mission Connection Monitor
// =====================================================================================================
const G4 = 'WF04 Mission Connection Monitor';
const snap = (resp) => runSet('wf04', 'Build Sync Summary', { json: resp });
const good = (o = {}) => ({ statusCode: 200, body: { local_monitoring: 'ONLINE', earth_connection: 'CONNECTED', pending_sync: 0, last_sync_at: null, ...o } });
test(G4, 'CONNECTED with nothing pending -> IDLE; CONNECTED with pending > 0 -> PENDING; DISCONNECTED -> PAUSED', () => {
  eq(snap(good()).sync_status, 'IDLE'); eq(snap(good({ pending_sync: 4 })).sync_status, 'PENDING'); const p = snap(good({ earth_connection: 'DISCONNECTED', pending_sync: 4 })); eq([p.sync_status, p.pending_sync], ['PAUSED', 4]); });
test(G4, 'last_sync_at may be null or a valid date string', () => { eq(snap(good({ last_sync_at: '2026-11-14T05:00:00Z' })).last_sync_at, '2026-11-14T05:00:00Z'); eq(snap(good()).last_sync_at, null); });
test(G4, 'Non-2xx and non-integer status codes -> CHECK_FAILED / UNKNOWN', () => { for (const s of [500, 404, 302, undefined, 'x']) { const r = snap({ statusCode: s, body: good().body }); eq([r.sync_status, r.earth_connection, r.error, r.pending_sync], ['CHECK_FAILED', 'UNKNOWN', 'STATUS_CHECK_FAILED', null], String(s)); } });
test(G4, 'Malformed 200 bodies -> INVALID_STATUS_RESPONSE (unknown enum, negative / fractional pending_sync, blank monitoring, bad date, array body)', () => {
  for (const b of [{ earth_connection: 'MAYBE' }, { pending_sync: -1 }, { pending_sync: 1.5 }, { pending_sync: '2' }, { local_monitoring: ' ' }, { last_sync_at: 'never' }, { last_sync_at: 5 }]) { const r = snap(good(b)); eq([r.sync_status, r.error], ['INVALID_STATUS_RESPONSE', 'INVALID_STATUS_RESPONSE'], JSON.stringify(b)); }
  eq(snap({ statusCode: 200, body: [] }).sync_status, 'INVALID_STATUS_RESPONSE'); eq(snap({ statusCode: 200, body: null }).sync_status, 'INVALID_STATUS_RESPONSE'); });
test(G4, 'Backend unreachable (error output) -> CHECK_FAILED with a timestamp; the snapshot never claims delivery', () => {
  const r = runSet('wf04', 'Backend Unreachable', { json: {} }); eq([r.sync_status, r.earth_connection, r.pending_sync], ['CHECK_FAILED', 'UNKNOWN', null]); ok(Number.isFinite(Date.parse(r.checked_at))); ok(/Read-only snapshot/.test(snap(good()).message)); });
test(G4, 'Wiring: manual trigger only, a single GET, no write nodes', () => {
  eq(WF.wf04.nodes.filter((n) => /trigger/i.test(n.type)).map((n) => n.type.split('.').pop()), ['manualTrigger']); eq(targets('wf04', 'Manual Trigger'), ['Check Earth Connection']); eq(targets('wf04', 'Check Earth Connection', 0), ['Build Sync Summary']); eq(targets('wf04', 'Check Earth Connection', 1), ['Backend Unreachable']);
  const http = WF.wf04.nodes.filter((n) => n.type.endsWith('httpRequest')); eq(http.length, 1); ok(!http[0].parameters.method || http[0].parameters.method === 'GET'); });

// =====================================================================================================
// WF05 — Smart Triage & Escalation Watcher
// =====================================================================================================
const G5 = 'WF05 Smart Triage & Escalation Watcher';
test(G5, 'Expand Triage Jobs: one item per job; accepts a parsed object or a JSON string; no jobs -> no items', () => {
  const jobs = [{ job_id: 1, incident_id: 'INC-1' }, { job_id: 2, incident_id: 'INC-2' }]; eq(runCode('wf05', 'Expand Triage Jobs', { input: { success: true, jobs } }), jobs); eq(runCode('wf05', 'Expand Triage Jobs', { input: { data: JSON.stringify({ jobs }) } }), jobs);
  eq(runCode('wf05', 'Expand Triage Jobs', { input: { success: true, count: 0, jobs: [] } }), []); eq(runCode('wf05', 'Expand Triage Jobs', { input: { error: 'x' } }), []); });
test(G5, 'Expand Triage Jobs: a non-JSON string in "data" throws (the node has no error output)', () => { let threw = false; try { runCode('wf05', 'Expand Triage Jobs', { input: { data: '<html>502</html>' } }); } catch { threw = true; } ok(threw); return 'The run fails visibly in n8n; the next 60-second tick retries.'; });
const ctx = (o = {}) => ({ context: { incident: { incident_id: 'INC-1', severity: 'HIGH', astronaut_id: 'ASTRO_01' }, evidence_refs: ['event:EVT-1', 'report:ASTRO_01', 'trend:ASTRO_01'], ...o } });
const brief = (o = {}) => ({ summary: 'HR above baseline.', findings: ['HR elevated'], evidence_refs: ['event:EVT-1'], suggested_checks: ['Review HR trend'], confidence: 0.7, limitations: ['AI-generated summary for human medical review; not a diagnosis.'], ...o });
const triage = (agentOut, context = ctx()) => runCode('wf05', 'Validate Brief or Build Fallback', { nodes: { 'Get Triage Context': context }, input: agentOut })[0];
test(G5, 'A well-formed AI brief (under "output" or at top level) is passed through unchanged with a request_id', () => {
  const a = triage({ output: brief() }); eq(a.brief, brief()); eq(a.incident_id, 'INC-1'); ok(/^triage-INC-1-\d+$/.test(a.request_id)); eq(triage(brief()).brief, brief()); });
const invalid = [['missing summary', { ...brief(), summary: undefined }], ['findings not an array', brief({ findings: 'x' })], ['confidence above 1', brief({ confidence: 1.1 })], ['confidence negative', brief({ confidence: -0.1 })], ['confidence a string', brief({ confidence: '0.7' })], ['limitations missing', { ...brief(), limitations: undefined }], ['agent error object', { error: 'Gemini 503' }], ['empty agent output', {}]];
test(G5, 'Invalid or missing AI output triggers the deterministic fallback brief (' + invalid.length + ' cases)', () => {
  for (const [n, out] of invalid) { const b = triage(out).brief; eq([b.status, b.confidence, b.evidence_refs, b.summary], ['FALLBACK', 0, ['event:EVT-1', 'report:ASTRO_01'], 'Incident INC-1 requires human medical review.'], n); } });
test(G5, 'Fallback brief contains only stored metadata, an explicit limitation and "Human medical review required."', () => { const b = triage({}).brief; eq(b.findings, ['Engine severity: HIGH.', 'Astronaut: ASTRO_01.']); ok(b.limitations.some((l) => /AI briefing was unavailable/.test(l)) && b.limitations.includes('Human medical review required.')); });
test(G5, 'Fallback with a missing evidence list still produces a valid (empty) evidence_refs array', () => { eq(triage({}, ctx({ evidence_refs: undefined })).brief.evidence_refs, []); });
test(G5, 'Known limitation: evidence_refs are NOT checked in n8n; an invented reference passes here and is left to the backend to reject', () => {
  const r = triage({ output: brief({ evidence_refs: ['event:INVENTED'] }) }); eq(r.brief.evidence_refs, ['event:INVENTED']); return 'The backend rejects unknown refs with HTTP 400 (read from routes/api.js); the workflow then has no fallback for that case, so the job stays pending and is retried on the next tick.'; });
test(G5, 'Known limitation: if the context request failed, the incident id is lost ("triage-undefined-...")', () => { const r = triage({ output: brief() }, { error: 'down' }); eq(r.incident_id, undefined); ok(r.request_id.startsWith('triage-undefined-')); return 'Documented in README section 11.'; });
test(G5, 'Known limitation: the triage request_id embeds Date.now(), so it is unique per attempt rather than idempotent per job', () => { const a = triage({ output: brief() }).request_id; ok(/\d{10,}$/.test(a)); return 'Idempotency for triage relies on the backend overwriting the brief for the job, not on the request_id.'; });
test(G5, 'Expand Due Escalations: one item per row; missing list -> none', () => { const e = [{ escalation_id: 5, incident_id: 'INC-1', stage: 'REMINDER_1' }]; eq(runCode('wf05', 'Expand Due Escalations', { input: { success: true, escalations: e } }), e); eq(runCode('wf05', 'Expand Due Escalations', { input: { success: false } }), []); });
test(G5, 'Build Escalation Notification: deterministic request_id "escalation-<id>-<stage>" (idempotency key for the backend)', () => {
  const r = runCode('wf05', 'Build Escalation Notification', { input: { escalation_id: 5, incident_id: 'INC-1', stage: 'REMINDER_1' } })[0]; eq([r.request_id, r.notification.title, r.notification.severity], ['escalation-5-REMINDER_1', 'Medical review reminder', 'MEDIUM']);
  const s = runCode('wf05', 'Build Escalation Notification', { input: { escalation_id: 5, incident_id: 'INC-1', stage: 'ESCALATED' } })[0]; eq([s.request_id, s.notification.title, s.notification.severity], ['escalation-5-ESCALATED', 'Incident escalated', 'HIGH']);
  eq(runCode('wf05', 'Build Escalation Notification', { input: { escalation_id: 9, incident_id: 'I' } })[0].request_id, 'escalation-9-REMINDER_1'); });
test(G5, 'The same escalation and stage always produce the same request_id; different stages differ', () => { const f = (st) => runCode('wf05', 'Build Escalation Notification', { input: { escalation_id: 5, incident_id: 'I', stage: st } })[0].request_id; eq(f('REMINDER_1'), f('REMINDER_1')); ok(f('REMINDER_1') !== f('ESCALATED')); });
test(G5, 'Wiring: one 60-second schedule fans out to the triage lane and the escalation lane', () => {
  eq(node('wf05', 'Every 60 Seconds').parameters.rule.interval[0], { field: 'minutes', minutesInterval: 1 }); eq(targets('wf05', 'Every 60 Seconds').sort(), ['Get Due Escalations', 'Get Due Triage Jobs']);
  eq(targets('wf05', 'Get Due Triage Jobs'), ['Expand Triage Jobs']); eq(targets('wf05', 'Expand Triage Jobs'), ['Get Triage Context']); eq(targets('wf05', 'Get Triage Context'), ['Generate AI Triage Brief']); eq(targets('wf05', 'Generate AI Triage Brief'), ['Validate Brief or Build Fallback']); eq(targets('wf05', 'Validate Brief or Build Fallback'), ['Save Triage Brief']);
  eq(targets('wf05', 'Get Due Escalations'), ['Expand Due Escalations']); eq(targets('wf05', 'Expand Due Escalations'), ['Build Escalation Notification']); eq(targets('wf05', 'Build Escalation Notification'), ['Record Escalation Advance']); });
test(G5, 'Every backend call keeps going on failure (continueRegularOutput) so one bad item cannot stop the lane; AI agent too (fallback path)', () => {
  for (const n of ['Get Due Triage Jobs', 'Get Triage Context', 'Save Triage Brief', 'Get Due Escalations', 'Record Escalation Advance', 'Generate AI Triage Brief']) eq(node('wf05', n).onError, 'continueRegularOutput', n); });
test(G5, 'The AI agent is constrained to supplied context, forbidden from diagnosing, and runs at temperature 0.2 with a strict JSON schema', () => {
  const sys = node('wf05', 'Generate AI Triage Brief').parameters.options.systemMessage; for (const s of ['Use only evidence in the supplied incident context', 'Do not diagnose', 'copied exactly', 'not a diagnosis']) ok(sys.includes(s), s);
  eq(node('wf05', 'Google Gemini Chat Model').parameters.options.temperature, 0.2); const sch = JSON.parse(node('wf05', 'Triage Brief Output Schema').parameters.inputSchema); eq([sch.additionalProperties, sch.required.sort()], [false, ['confidence', 'evidence_refs', 'findings', 'limitations', 'suggested_checks', 'summary']]); eq([sch.properties.confidence.minimum, sch.properties.confidence.maximum], [0, 1]); });
test(G5, 'Documented limitation holds: WF05 contains no notification-delivery node (no email, chat or SMS), it only advances backend state', () => {
  const delivery = WF.wf05.nodes.filter((n) => /gmail|slack|telegram|twilio|emailSend|microsoftOutlook|whatsApp|discord|pushover/i.test(n.type)).map((n) => n.name); eq(delivery, []);
  const posts = WF.wf05.nodes.filter((n) => n.type.endsWith('httpRequest') && n.parameters.method === 'POST').map((n) => n.name).sort(); eq(posts, ['Record Escalation Advance', 'Save Triage Brief']); });

// =====================================================================================================
// Cross-workflow
// =====================================================================================================
const GX = 'All workflows';
const names = Object.keys(WF);
test(GX, 'Every connection source and target exists as a node (all five exports)', () => { for (const w of names) { const set = new Set(WF[w].nodes.map((n) => n.name)); for (const [s, v] of Object.entries(C(w))) { ok(set.has(s), w + ' source ' + s); for (const lists of Object.values(v)) for (const o of lists) for (const t of o) ok(set.has(t.node), w + ' target ' + t.node); } } });
test(GX, 'Every non-note node is reachable from a trigger (or is a sub-node attached to the agent)', () => {
  for (const w of names) { const seen = new Set(); const q = WF[w].nodes.filter((n) => /trigger$|webhook$/i.test(n.type)).map((n) => n.name); while (q.length) { const x = q.pop(); if (seen.has(x)) continue; seen.add(x); for (const lists of Object.values(C(w)[x] || {})) for (const o of lists) for (const t of o) q.push(t.node); }
    const subs = new Set(Object.entries(C(w)).filter(([, v]) => Object.keys(v).some((k) => k.startsWith('ai_'))).map(([k]) => k)); const lost = WF[w].nodes.filter((n) => !/stickyNote$/.test(n.type) && !seen.has(n.name) && !subs.has(n.name)).map((n) => n.name); eq(lost, [], w); } });
test(GX, 'All five workflows ship inactive, with no credential ids, no instance/workflow ids and no error-workflow reference', () => {
  for (const w of names) { eq(WF[w].active, false, w); ok(!('id' in WF[w]) && !('meta' in WF[w]), w + ' has id/meta'); ok(!WF[w].settings.errorWorkflow, w); for (const n of WF[w].nodes) for (const c of Object.values(n.credentials || {})) ok(!('id' in c), w + ' ' + n.name + ' has credential id'); } });
test(GX, 'No secret-like values: no API keys, bearer tokens, private URLs or e-mail addresses in any export', () => {
  for (const w of names) { const s = fs.readFileSync(path.join(DIR, FILES[w]), 'utf8'); ok(!/AIza[0-9A-Za-z_-]{20,}/.test(s), w + ' google key'); ok(!/sk-[A-Za-z0-9]{20,}/.test(s), w + ' sk key'); ok(!/Bearer\s+[A-Za-z0-9._-]{12,}/.test(s), w + ' bearer'); ok(!/[\w.+-]+@[\w-]+\.[\w.]+/.test(s), w + ' e-mail'); const urls = [...s.matchAll(/https?:\/\/[^\s"'\\)]+/g)].map((m) => m[0]); for (const u of urls) ok(/host\.docker\.internal/.test(u), w + ' unexpected URL ' + u); } });
test(GX, 'Every backend HTTP call uses the single "ASTROHEALTH Backend Auth" header credential and the same base URL', () => {
  const urls = new Set(); let count = 0;
  for (const w of names) for (const n of WF[w].nodes.filter((k) => /httpRequest/.test(k.type))) { count++; eq(Object.keys(n.credentials), ['httpHeaderAuth'], n.name); eq(n.credentials.httpHeaderAuth.name, 'ASTROHEALTH Backend Auth', n.name); eq(n.parameters.genericAuthType, 'httpHeaderAuth', n.name); urls.add((String(n.parameters.url).match(/http:\/\/host\.docker\.internal:4000/) || ['??'])[0]); ok(n.parameters.options.timeout >= 10000, n.name + ' timeout'); }
  eq([...urls], ['http://host.docker.internal:4000']); return count + ' HTTP nodes'; });
test(GX, 'Webhook paths are unique and all three webhooks answer through "Respond to Webhook"', () => {
  const hooks = names.flatMap((w) => WF[w].nodes.filter((n) => n.type.endsWith('webhook')).map((n) => ({ w, path: n.parameters.path, mode: n.parameters.responseMode }))); eq(hooks.map((h) => h.path).sort(), ['health-alert', 'health-assistant', 'incident-review']); ok(hooks.every((h) => h.mode === 'responseNode')); });
test(GX, 'Documented gap holds: the three webhook nodes have no authentication configured in the export', () => {
  for (const w of ['wf01', 'wf02', 'wf03']) { const h = WF[w].nodes.find((n) => n.type.endsWith('webhook')); ok(!h.parameters.authentication || h.parameters.authentication === 'none', w); } return 'README sections 9 and 11 tell the reader to configure Header Auth on the Webhook nodes before exposing them.'; });
test(GX, 'Every response path of the three webhook workflows ends in a "Respond to Webhook" node (no request is left hanging)', () => {
  for (const w of ['wf01', 'wf02', 'wf03']) { const resp = new Set(WF[w].nodes.filter((n) => n.type.endsWith('respondToWebhook')).map((n) => n.name)); const leaves = WF[w].nodes.filter((n) => !/stickyNote$/.test(n.type) && !Object.keys(C(w)[n.name] || {}).length && !/lmChat|outputParser|httpRequestTool/.test(n.type)).map((n) => n.name); for (const l of leaves) ok(resp.has(l), w + ' leaf ' + l + ' is not a response node'); } });
test(GX, 'Workflow files match the checksums recorded for the source export (unchanged copies)', () => {
  const rec = fs.existsSync(path.join(__dirname, 'SOURCE_SHA256.txt')) ? fs.readFileSync(path.join(__dirname, 'SOURCE_SHA256.txt'), 'utf8') : ''; ok(rec, 'SOURCE_SHA256.txt missing');
  for (const f of Object.values(FILES)) { const h = crypto.createHash('sha256').update(fs.readFileSync(path.join(DIR, f))).digest('hex'); ok(rec.includes(h + '  ' + f), f + ' differs from the recorded source'); } });

// ---------- Report ----------
const pass = results.filter((r) => r.ok).length, fail = results.length - pass;
let md = '# Offline Test Report — ASTROHEALTH n8n Automation\n\n> Generated by `tests/run-code-node-tests.js`. The Code nodes, Set/IF expressions and node graphs of the five exported workflows run in Node with synthetic payloads. This is **not** an n8n execution: no webhook is called, no HTTP request is made, Gemini is never invoked and the ASTROHEALTH backend is not running. These checks do not show that the model follows its prompt, that the backend behaves as read from its source, or that the workflows run end to end in n8n.\n\n';
md += '**Result: ' + pass + ' passed, ' + fail + ' failed (' + results.length + ' checks)**\n';
let g = '';
for (const r of results) { if (r.group !== g) { g = r.group; md += '\n## ' + g + '\n\n| Result | Check | Note |\n|---|---|---|\n'; }
  md += '| ' + (r.ok ? 'PASS' : '**FAIL**') + ' | ' + r.name.replace(/\|/g, '/') + ' | ' + (r.note || '').replace(/\|/g, '/').replace(/\n/g, ' ') + ' |\n'; }
fs.writeFileSync(path.join(__dirname, 'OFFLINE_TEST_REPORT.md'), md);
console.log(md.split('\n').filter((l) => l.startsWith('| **FAIL') || l.startsWith('**Result')).join('\n'));
process.exit(fail ? 1 : 0);
