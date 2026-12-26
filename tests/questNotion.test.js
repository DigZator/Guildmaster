// Pins every Notion call the quest command makes: what is queried, with which filter, and what each caller does with
// the answer. Written against the calls inside features/league/quests/command.js first and kept after they moved to
// features/league/notion/quests.js, so a move cannot change a filter, a page size or an error message unnoticed.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');

// the two data sources, set before any module reads them
process.env.LEAGUE_QUEST_LOG_DB_ID = 'quest-db';
process.env.LEAGUE_INVENTORY_DB_ID = 'inventory-db';
const QUEST_DB = 'quest-db';
const INV_DB = 'inventory-db';

// the shared Notion client, replaced by a recorder
const calls = [];
let queryAnswers = [];
let queryFail = null;
const fakeNotion = {
    dataSources: { async query(args) { calls.push(['query', args]); if (queryFail) throw queryFail; return queryAnswers.length ? queryAnswers.shift() : { results: [] }; }, async retrieve() { return { properties: {} }; } },
    pages: {
        async create(args) { calls.push(['create', args]); return { id: 'new-page', ...args }; },
        async retrieve({ page_id }) { calls.push(['retrieve', page_id]); return { id: page_id, properties: { 'Character Name': { title: [{ plain_text: `Char ${page_id}` }] } } }; },
    },
};
const stub = (rel, exports) => { const p = require.resolve(rel); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
stub('../shared/notion/client', fakeNotion);
stub('../shared/data-access/cache', { getCachedGames: async () => [] });

const questPage = (over = {}) => ({ id: 'qp1', properties: {
    'Quest ID': { rich_text: [{ plain_text: 'AB12' }] }, 'Adventure Name': { title: [{ plain_text: 'The Lost Mine' }] },
    'Status': { select: { name: 'Active' } }, 'Gold Awarded': { number: 50 },
    'Characters': { relation: [{ id: 'c1' }, { id: 'c2' }] }, 'Date': { date: { start: '2026-11-01' } }, ...over } });

// Where the functions live: the notion layer once they moved there, otherwise inside the command file (read out of it).
function loadApi() {
    const command = require('../features/league/quests/command');
    let layer = null;
    try { layer = require('../features/league/notion/quests'); } catch (e) { if (e.code !== 'MODULE_NOT_FOUND') throw e; }
    if (layer) return { command, generateQuestId: layer.generateQuestId, getQuestById: layer.getQuestById, createEntry: layer.createQuestEntry, createWithUniqueId: layer.createQuestEntryWithUniqueId };
    const file = require.resolve('../features/league/quests/command');
    const src = fs.readFileSync(file, 'utf8') + '\nmodule.exports.__internals = { generateQuestId, createQuestLogEntry, createQuestLogEntryWithUniqueId };';
    const m = new Module(file + '#internals', null); m.filename = file; m.paths = Module._nodeModulePaths(path.dirname(file));
    m._compile(src, file);
    const i = m.exports.__internals;
    return { command, generateQuestId: i.generateQuestId, getQuestById: command.getQuestById, createEntry: i.createQuestLogEntry, createWithUniqueId: i.createQuestLogEntryWithUniqueId };
}
const api = loadApi();
const reset = () => { calls.length = 0; queryAnswers = []; queryFail = null; };

test('quest notion: getQuestById upper-cases the id, asks for one row and returns it or null', async () => {
    reset(); queryAnswers = [{ results: [questPage()] }];
    const q = await api.getQuestById('ab12');
    assert.equal(q.id, 'qp1');
    assert.deepEqual(calls, [['query', { data_source_id: QUEST_DB, filter: { property: 'Quest ID', rich_text: { equals: 'AB12' } }, page_size: 1 }]]);
    reset();
    assert.equal(await api.getQuestById('zz99'), null);
});

test('quest notion: generateQuestId asks again until the id is free, and ids are 4 upper-case hex characters', async () => {
    reset(); queryAnswers = [{ results: [{}] }, { results: [{}] }, { results: [] }];
    const id = await api.generateQuestId();
    assert.match(id, /^[0-9A-F]{4}$/);
    assert.equal(calls.length, 3);
    for (const [, a] of calls) { assert.equal(a.data_source_id, QUEST_DB); assert.equal(a.page_size, 1); assert.equal(a.filter.property, 'Quest ID'); assert.ok(a.filter.rich_text.equals); }
    assert.equal(calls[2][1].filter.rich_text.equals, id);
});

test('quest notion: a new quest page has the required properties and only the optional ones that were given', async () => {
    reset();
    await api.createEntry({ questId: 'AB12', adventureName: 'The Lost Mine', date: '2026-11-01', tier: 'Tier 2', notes: 'Bring torches', goldAwarded: 75 });
    assert.deepEqual(calls[0], ['create', { parent: { data_source_id: QUEST_DB }, properties: {
        'Adventure Name': { title: [{ text: { content: 'The Lost Mine' } }] }, 'Quest ID': { rich_text: [{ text: { content: 'AB12' } }] },
        'Date': { date: { start: '2026-11-01' } }, 'Status': { select: { name: 'Active' } }, 'Verified': { checkbox: false },
        'Tier': { select: { name: 'Tier 2' } }, 'Notes': { rich_text: [{ text: { content: 'Bring torches' } }] }, 'Gold Awarded': { number: 75 } } }]);
    reset();
    await api.createEntry({ questId: 'AB12', adventureName: 'X', date: '2026-11-02' });
    assert.deepEqual(Object.keys(calls[0][1].properties), ['Adventure Name', 'Quest ID', 'Date', 'Status', 'Verified']);
    reset();
    await api.createEntry({ questId: 'AB12', adventureName: 'X', date: '2026-11-02', goldAwarded: 0, tier: '', notes: '' });
    assert.deepEqual(Object.keys(calls[0][1].properties), ['Adventure Name', 'Quest ID', 'Date', 'Status', 'Verified']);
});

test('quest notion: creating with a unique id picks a free id, then creates the page with it, and returns both', async () => {
    reset();
    const { questId, page } = await api.createWithUniqueId({ adventureName: 'Y', date: '2026-11-03', goldAwarded: 10 });
    assert.match(questId, /^[0-9A-F]{4}$/);
    assert.deepEqual(calls.map(c => c[0]), ['query', 'create']);
    assert.equal(calls[1][1].properties['Quest ID'].rich_text[0].text.content, questId);
    assert.equal(page.id, 'new-page');
});

test('quest notion: two creations at once do not pick the same id (they run one after the other)', async () => {
    reset();
    const order = [];
    const realQuery = fakeNotion.dataSources.query;
    fakeNotion.dataSources.query = async (a) => { order.push('q'); await new Promise(r => setImmediate(r)); return realQuery(a); };
    const realCreate = fakeNotion.pages.create;
    fakeNotion.pages.create = async (a) => { order.push('c'); await new Promise(r => setImmediate(r)); return realCreate(a); };
    try {
        await Promise.all([api.createWithUniqueId({ adventureName: 'A', date: 'd' }), api.createWithUniqueId({ adventureName: 'B', date: 'd' })]);
    } finally { fakeNotion.dataSources.query = realQuery; fakeNotion.pages.create = realCreate; }
    assert.deepEqual(order, ['q', 'c', 'q', 'c']);
});

test('quest notion: getQuestSummary reads the quest, the character names and the items from this quest', async () => {
    reset();
    queryAnswers = [{ results: [questPage()] }, { results: [{ properties: { 'Item Name': { title: [{ plain_text: 'Sword' }] } } }, { properties: {} }] }];
    const s = await api.command.getQuestSummary('ab12');
    assert.deepEqual(calls[0], ['query', { data_source_id: QUEST_DB, filter: { property: 'Quest ID', rich_text: { equals: 'AB12' } }, page_size: 1 }]);
    assert.deepEqual(calls.slice(1, 3), [['retrieve', 'c1'], ['retrieve', 'c2']]);
    assert.deepEqual(calls[3], ['query', { data_source_id: INV_DB, filter: { property: 'Source Quest', relation: { contains: 'qp1' } }, page_size: 50 }]);
    assert.deepEqual({ ...s, queuedLines: undefined }, { questId: 'ab12', questPageId: 'qp1', adventureName: 'The Lost Mine', status: 'Active', goldAwarded: 50,
        players: ['Char c1', 'Char c2'], items: ['Sword', 'Unknown Item'], queuedLines: undefined });
    assert.deepEqual(s.queuedLines, []);
    reset();
    assert.equal(await api.command.getQuestSummary('none'), null);
    assert.equal(calls.length, 1);
});

function fakeInteraction(focused = '') {
    return { replies: [], edits: [], deferred: null, options: { getFocused: () => focused },
        async respond(x) { this.replies.push(x); }, async deferReply(x) { this.deferred = x; }, async editReply(x) { this.edits.push(x); } };
}

test('quest notion: the dashboard autocomplete asks for active quests, newest first, 50 at most, and filters by what was typed', async () => {
    reset(); queryAnswers = [{ results: [questPage(), questPage({ 'Quest ID': { rich_text: [{ plain_text: 'CD34' }] }, 'Adventure Name': { title: [{ plain_text: 'Dragon Hunt' }] } })] }];
    const i = fakeInteraction('dragon');
    await api.command.dashboardQuestAutocomplete(i);
    assert.deepEqual(calls, [['query', { data_source_id: QUEST_DB, filter: { property: 'Status', select: { equals: 'Active' } }, sorts: [{ property: 'Date', direction: 'descending' }], page_size: 50 }]]);
    assert.deepEqual(i.replies, [[{ name: 'CD34 — Dragon Hunt', value: 'CD34' }]]);
});

test('quest notion: a Notion error in the dashboard autocomplete offers nothing and logs the same line', async () => {
    reset(); queryFail = new Error('boom');
    require('../shared/data-access/swrCache').resetAll();   // nothing cached yet
    const logged = []; const realErr = console.error; console.error = (...a) => logged.push(a);
    try { const i = fakeInteraction(); await api.command.dashboardQuestAutocomplete(i); assert.deepEqual(i.replies, [[]]); }
    finally { console.error = realErr; }
    assert.equal(logged[0][0], '[leaguedm dashboard autocomplete] Notion error:');
    assert.equal(logged[0][1].message, 'boom');
});

test('quest notion: /league quest list asks for the 15 newest, lists them, and says so when there are none', async () => {
    reset(); queryAnswers = [{ results: [questPage()] }];
    const i = fakeInteraction();
    await api.command.listQuests(i);
    assert.deepEqual(calls, [['query', { data_source_id: QUEST_DB, sorts: [{ property: 'Date', direction: 'descending' }], page_size: 15 }]]);
    assert.equal(i.edits[0].embeds[0].data.description, '`AB12` — **The Lost Mine** (2026-11-01) — Active');
    reset();
    const none = fakeInteraction(); await api.command.listQuests(none);
    assert.deepEqual(none.edits, [{ content: 'No quests have been logged yet.' }]);
});

test('quest notion: a Notion error in /league quest list gives the retry message and logs the same line', async () => {
    reset(); queryFail = new Error('down');
    const logged = []; const realErr = console.error; console.error = (...a) => logged.push(a);
    const i = fakeInteraction();
    try { await api.command.listQuests(i); } finally { console.error = realErr; }
    assert.deepEqual(i.edits, [{ content: '❌ Could not fetch quest list. Please try again.' }]);
    assert.equal(logged[0][0], '[league quest list] Notion error:');
});
