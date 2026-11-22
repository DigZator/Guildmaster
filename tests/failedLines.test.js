// The warning an admin gets before applying a failed quest reward line again: only when the failure may have left the
// change saved (a timeout, a server error, a dropped connection), because applying that line again could pay it twice.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { installFakeClock } = require('./helpers/fakeClock');
const { isPossiblyApplied, NotionBusyError } = require('../shared/notion/retryPolicy');

const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const goldCalls = [];
let goldPlan = [];
stub('../features/league/notion', {
    adjustCharacterNumber: async (page, field, amount) => { goldCalls.push([page, field, amount]); const outcome = goldPlan.shift(); if (outcome) throw outcome; },
    createInventoryItem: async () => {}, getActiveCharacter: async () => null,
});
stub('../features/league/milestones', { applyMilestones: async () => {} });
const { applyReportLines } = require('../features/league/quests/reportAppliers');
const { describeFailedLines, failedLinesFields, FIELD_LIMIT, CHECK_BEFORE_APPLYING } = require('../features/league/grants/pendingApprovals/failedLines');

const withCode = (code, extra = {}) => Object.assign(new Error(code), { code, ...extra });
const net = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
const flush = () => new Promise(r => setImmediate(r));

test('possibly applied: timeouts, server errors and connections dropped after sending may have been saved', () => {
    for (const e of [withCode('request_timeout'), withCode('notionhq_client_request_timeout'), withCode('internal_server_error'), withCode('service_unavailable'),
        withCode('bad_gateway'), withCode('gateway_timeout'), withCode('something_new', { status: 502 }), withCode('x', { status: 500 }),
        net('ECONNRESET'), net('ETIMEDOUT'), net('EPIPE'), net('ECONNABORTED'), net('UND_ERR_SOCKET'), net('UND_ERR_HEADERS_TIMEOUT'), net('UND_ERR_BODY_TIMEOUT'),
        new TypeError('fetch failed'),
        // the same codes on errors that are not Node's "fetch failed" wrapper, so each rule is tested on its own
        withCode('ECONNRESET'), withCode('ETIMEDOUT'), withCode('EPIPE'), withCode('ECONNABORTED'),
        Object.assign(new Error('x'), { cause: { code: 'UND_ERR_SOCKET' } }), Object.assign(new Error('x'), { cause: { code: 'UND_ERR_ABORTED' } })]) {
        assert.equal(isPossiblyApplied(e), true, e.code ?? e.cause?.code ?? e.message);
    }
});

test('possibly applied: rejections, things safe to retry and this bot\'s own errors were not saved', () => {
    for (const e of [withCode('validation_error'), withCode('object_not_found'), withCode('unauthorized'), withCode('restricted_resource'), withCode('conflict_error'),
        withCode('invalid_request'), withCode('invalid_json'), withCode('x', { status: 400 }), withCode('x', { status: 404 }),
        withCode('rate_limited'), new NotionBusyError(30000), net('ENOTFOUND'), net('ECONNREFUSED'), net('EAI_AGAIN'), net('ENETUNREACH'), net('UND_ERR_CONNECT_TIMEOUT'),
        new Error('No active character found'), new TypeError('Cannot read properties of undefined'), null, undefined]) {
        assert.equal(isPossiblyApplied(e), false, String(e?.code ?? e?.cause?.code ?? e?.message));
    }
});

async function applyOne(plan) {
    goldCalls.length = 0; goldPlan = plan;
    const clock = installFakeClock();
    try {
        const entry = { id: 'e', payload: { lines: [{ type: 'gold', characterPageId: 'c1', characterName: 'Bob', payload: { amount: 10 } }] } };
        const p = applyReportLines(entry);
        await flush(); clock.advance(500); await flush(); clock.advance(1000); await flush();
        await p;
        return entry.payload.lines[0];
    } finally { clock.restore(); }
}

test('applier: a line that failed with a timeout is flagged as possibly saved, with the error text unchanged', async () => {
    const line = await applyOne([withCode('request_timeout', { message: 'Notion timed out' })]);
    assert.equal(line.applyStatus, 'failed');
    assert.equal(line.applyError, 'Notion timed out');
    assert.equal(line.mayHaveSaved, true);
    assert.equal(goldCalls.length, 1);
});

test('applier: a line that failed with a rejection or a plain error is not flagged', async () => {
    for (const e of [withCode('validation_error'), withCode('object_not_found'), new Error('No active character')]) {
        const line = await applyOne([e]);
        assert.equal(line.applyStatus, 'failed');
        assert.equal(line.mayHaveSaved, undefined, e.code ?? e.message);
    }
});

test('applier: applying a flagged line again clears the flag on success, and replaces it on a different failure', async () => {
    const entry = { id: 'e', payload: { lines: [{ type: 'gold', characterPageId: 'c1', characterName: 'Bob', payload: { amount: 10 }, applyStatus: 'failed', applyError: 'old', mayHaveSaved: true }] } };
    goldCalls.length = 0; goldPlan = [null];
    await applyReportLines(entry);
    assert.equal(entry.payload.lines[0].applyStatus, 'applied');
    assert.equal('mayHaveSaved' in entry.payload.lines[0], false);
    assert.equal('applyError' in entry.payload.lines[0], false);

    const again = { id: 'e2', payload: { lines: [{ type: 'gold', characterPageId: 'c1', characterName: 'Bob', payload: { amount: 10 }, applyStatus: 'failed', applyError: 'old', mayHaveSaved: true }] } };
    goldPlan = [withCode('validation_error')];
    await applyReportLines(again);
    assert.equal(again.payload.lines[0].applyStatus, 'failed');
    assert.equal('mayHaveSaved' in again.payload.lines[0], false);
});

test('applier: an unknown line type is a plain failure with no flag', async () => {
    const entry = { id: 'e', payload: { lines: [{ type: 'nonsense', characterName: 'Bob' }] } };
    await applyReportLines(entry);
    assert.equal(entry.payload.lines[0].applyStatus, 'failed');
    assert.equal(entry.payload.lines[0].mayHaveSaved, undefined);
});

test('display: a flagged line gets a short marker, a plain one does not, and the warning is given once', () => {
    const failed = [
        { characterName: 'Bob', type: 'gold', applyError: 'Notion timed out', mayHaveSaved: true },
        { characterName: 'Ann', type: 'item', applyError: 'bad value' },
        { characterName: 'Cy', type: 'gold', applyError: 'dropped', mayHaveSaved: true },
    ];
    const { detail, warning } = describeFailedLines(failed);
    assert.equal(detail, '**Bob** \u2014 gold: Notion timed out \u26a0\ufe0f\n**Ann** \u2014 item: bad value\n**Cy** \u2014 gold: dropped \u26a0\ufe0f');
    assert.equal(warning, CHECK_BEFORE_APPLYING);
    const fields = failedLinesFields(failed);
    assert.equal(fields.length, 2);
    assert.equal(fields[0].name, 'Failed lines');
    assert.equal(fields[1].value, CHECK_BEFORE_APPLYING);
});

test('display: with no flagged line there is no warning, and no failed lines reads None', () => {
    const fields = failedLinesFields([{ characterName: 'Ann', type: 'item', applyError: 'bad value' }]);
    assert.deepEqual(fields, [{ name: 'Failed lines', value: '**Ann** \u2014 item: bad value', inline: false }]);
    assert.deepEqual(failedLinesFields([]), [{ name: 'Failed lines', value: 'None', inline: false }]);
});

test('display: every field fits Discord\'s 1024 character limit, however many lines or long messages', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ characterName: `Character ${i}`, type: 'gold', applyError: 'e'.repeat(120), mayHaveSaved: i % 2 === 0 }));
    assert.equal(FIELD_LIMIT, 1024);
    for (const f of failedLinesFields(many)) assert.ok(f.value.length <= 1024, `${f.name}: ${f.value.length}`);
    assert.ok(failedLinesFields(many)[0].value.endsWith('\u2026'));
    assert.ok(CHECK_BEFORE_APPLYING.length < 400);
    const fitting = describeFailedLines([{ characterName: 'A', type: 'gold', applyError: 'x' }]);
    assert.ok(!fitting.detail.endsWith('\u2026'));
});

test('display: both places in approve.js use the helper and neither builds the field by hand', () => {
    const text = fs.readFileSync(path.join(__dirname, '..', 'features', 'league', 'grants', 'pendingApprovals', 'approve.js'), 'utf8');
    assert.equal((text.match(/failedLinesFields\(summary\.failed\)/g) || []).length, 2);
    assert.ok(!text.includes("'Failed lines'"));
    assert.ok(!text.includes('failedDetail'));
});
