// Phase 3: damaged files, backups, time limits and RSS reposting.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { EventEmitter } = require('events');
const { createJsonStore } = require('../shared/data-access/jsonStore');
const { backupState } = require('../shared/data-access/backups');

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gm-'));

test('a damaged file is not read as empty and is not overwritten', () => {
    const file = path.join(tempDir(), 'x.json');
    for (const damaged of ['{"half":', '']) {
        fs.writeFileSync(file, damaged);
        const store = createJsonStore(file, []);
        assert.throws(() => store.load(), /damaged/);
        assert.throws(() => store.save([1]), /damaged/);
        assert.equal(fs.readFileSync(file, 'utf8'), damaged);
    }
});

test('backups copy good files, report damaged ones and keep old copies while anything is damaged', () => {
    const dir = tempDir();
    const backups = () => fs.readdirSync(path.join(dir, 'backups'));
    fs.writeFileSync(path.join(dir, 'a.json'), '[1]');
    const at = (h) => new Date(Date.UTC(2026, 0, 1, h));
    assert.deepEqual(backupState({ dir, now: at(1), keep: 2 }), []);
    backupState({ dir, now: at(2), keep: 2 });
    backupState({ dir, now: at(3), keep: 2 });
    assert.equal(backups().length, 2);

    fs.writeFileSync(path.join(dir, 'a.json'), '[1');
    assert.deepEqual(backupState({ dir, now: at(4), keep: 2 }), ['a.json']);
    assert.equal(backups().length, 3);
    assert.equal(fs.readFileSync(path.join(dir, 'backups', backups().sort()[1], 'a.json'), 'utf8'), '[1]');
});

test('a download that never answers is stopped', async (t) => {
    t.mock.method(https, 'get', () => {
        const req = new EventEmitter();
        req.setTimeout = () => {};
        req.destroy = (err) => { req.emit('error', err); req.emit('close'); };
        return req;
    });
    const { downloadAttachment } = require('../shared/utilities/downloadAttachment');
    await assert.rejects(downloadAttachment('https://example.invalid/f', path.join(tempDir(), 'f'), { deadlineMs: 20 }), /timed out/);
});

test('RSS: a failure partway does not repost what was already sent', async (t) => {
    const Parser = require('rss-parser');
    const date = '2026-01-02T00:00:00.000Z';
    t.mock.method(Parser.prototype, 'parseURL', async () => ({ items: [
        { title: 'one', link: 'https://e.invalid/1', isoDate: date },
        { title: 'two', link: 'https://e.invalid/2', isoDate: date },
    ] }));
    let feed = { url: 'u', name: 'n', channelId: 'c', lastPostUnix: 0 };
    const id = require.resolve('../features/messaging/rss/store');
    require.cache[id] = { id, filename: id, loaded: true, exports: { getFeeds: () => [feed], updateFeed: (_u, change) => { feed = { ...feed, ...change }; } } };
    const { pollAllFeeds } = require('../features/messaging/rss/fetcher');
    t.mock.method(console, 'error', () => {});

    const sent = [];
    let failNext = false;
    const client = { channels: { fetch: async () => ({ send: async ({ embeds }) => {
        if (failNext) throw new Error('Discord down');
        sent.push(embeds[0].data.title);
        failNext = sent.length === 1;
    } }) } };

    await pollAllFeeds(client);
    failNext = false;
    await pollAllFeeds(client);
    await pollAllFeeds(client);
    assert.deepEqual(sent, ['one', 'two']);
});

test('downtime IDs: a damaged sequence file is left alone', (t) => {
    const engine = require('../features/league/downtime/engine');
    const read = fs.readFileSync;
    t.mock.method(fs, 'readFileSync', (p, ...rest) => (String(p).includes('downtime') ? '{"used":' : read(p, ...rest)));
    const write = t.mock.method(fs, 'writeFileSync', () => {});
    assert.throws(() => engine.nextDtaId(), SyntaxError);
    assert.equal(write.mock.callCount(), 0);
});

test('a damaged ticket types file does not stop the bot loading', (t) => {
    t.mock.method(console, 'error', () => {});
    const file = require('../shared/data-access/paths').statePath('ticketTypes.json');
    const read = fs.readFileSync;
    const exists = fs.existsSync;
    t.mock.method(fs, 'existsSync', (p) => p === file || exists(p));
    t.mock.method(fs, 'readFileSync', (p, ...rest) => (p === file ? '{' : read(p, ...rest)));
    assert.ok(require('../features/tickets/ticketTypes').loadTicketTypes().length > 0);
});
