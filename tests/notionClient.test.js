require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

function run(modules) {
    const r = spawnSync(process.execPath, [path.join(__dirname, 'helpers', 'notionClientCli.js'), ...modules], { encoding: 'utf8', timeout: 60000, env: { PATH: process.env.PATH } });
    assert.equal(r.status, 0, r.stderr);
    return JSON.parse(r.stdout.trim().split('\n').pop());
}

const FILES = [
    'shared/notion/games.js',
    'features/league/notion/core.js',
    'features/league/quests/command.js',
];

test('notion: every Notion client is built with the token and the queueing fetch, and nothing else', () => {
    const out = run(FILES);
    assert.deepEqual(out.failed, []);
    assert.ok(out.built.length >= 1);
    for (const opts of out.built) {
        assert.deepEqual(Object.keys(opts).sort(), ['auth', 'fetch']);
        assert.equal(opts.auth, 'test-token');
        assert.equal(opts.fetch, 'function');
    }
});

test('notion: the games layer, the league layer and the quest command share one client', () => {
    const out = run(FILES);
    assert.deepEqual(out.failed, []);
    assert.equal(out.built.length, 1);
});

test('notion: nothing builds its own client any more', () => {
    const fs = require('node:fs');
    const root = path.resolve(__dirname, '..');
    const offenders = [];
    (function walk(dir) {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '.git') walk(p); continue; }
            if (!e.name.endsWith('.js') || p.endsWith(path.join('shared', 'notion', 'client.js'))) continue;
            if (/new Client\(\s*\{\s*auth:/.test(fs.readFileSync(p, 'utf8')) && /@notionhq\/client/.test(fs.readFileSync(p, 'utf8'))) offenders.push(path.relative(root, p));
        }
    })(path.join(root, 'features'));
    (function walk(dir) { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith('.js') && !p.endsWith(path.join('notion', 'client.js')) && /@notionhq\/client/.test(fs.readFileSync(p, 'utf8'))) offenders.push(path.relative(root, p)); } })(path.join(root, 'shared'));
    assert.deepEqual([...new Set(offenders)], []);
});
