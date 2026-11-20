require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { resolveStateDir, statePath, staticDataPath, STATE_DIR } = require('../shared/data-access/paths');

const root = path.resolve(__dirname, '..');

test('paths: with no setting and no state folder, the state folder is data/', () => {
    assert.equal(resolveStateDir({ env: {}, root: '/app', exists: () => false }), path.join('/app', 'data'));
});

test('paths: a state folder next to the project is used when it exists, and only when it exists', () => {
    const asked = [];
    const dir = resolveStateDir({ env: {}, root: '/app', exists: (p) => { asked.push(p); return true; } });
    assert.equal(dir, path.join('/app', 'state'));
    assert.deepEqual(asked, [path.join('/app', 'state')]);
});

test('paths: GUILDMASTER_STATE_DIR wins over both, and is made absolute', () => {
    assert.equal(resolveStateDir({ env: { GUILDMASTER_STATE_DIR: '/srv/gm' }, root: '/app', exists: () => true }), '/srv/gm');
    assert.equal(resolveStateDir({ env: { GUILDMASTER_STATE_DIR: '' }, root: '/app', exists: () => false }), path.join('/app', 'data'));
});

test('paths: in this checkout the state folder is data/ (no state/ here) and static files are always in data/', () => {
    assert.equal(fs.existsSync(path.join(root, 'state')), false);
    assert.equal(STATE_DIR, path.join(root, 'data'));
    assert.equal(statePath('x.json'), path.join(root, 'data', 'x.json'));
    assert.equal(statePath('channelFileJobs'), path.join(root, 'data', 'channelFileJobs'));
    assert.equal(staticDataPath('downtimeQuotes.json'), path.join(root, 'data', 'downtimeQuotes.json'));
});

test('paths: the real default (no setting) resolves like the pure function with the real folder check', () => {
    const saved = process.env.GUILDMASTER_STATE_DIR;
    delete process.env.GUILDMASTER_STATE_DIR;
    try { assert.equal(resolveStateDir(), path.join(root, 'data')); } finally { if (saved !== undefined) process.env.GUILDMASTER_STATE_DIR = saved; }
});

function sources(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...sources(p));
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

test('paths: no source file builds a data/ path by hand (use statePath or staticDataPath)', () => {
    const offenders = [];
    for (const dir of ['features', 'shared', 'core']) {
        for (const f of sources(path.join(root, dir))) {
            if (f.endsWith(path.join('shared', 'data-access', 'paths.js'))) continue;
            const text = fs.readFileSync(f, 'utf8');
            for (const call of text.match(/path\.join\([^)]*\)/g) || []) {
                if (!call.includes('__dirname') || call.includes('5etools-src')) continue;   // 5etools-src/data is another project's folder
                if (/['"]data['"]|\/data\//.test(call)) offenders.push(`${path.relative(root, f)}: ${call}`);
            }
        }
    }
    assert.deepEqual(offenders, []);
});

test('paths: with GUILDMASTER_STATE_DIR set, every live store goes there and every static file stays in data/', () => {
    const { spawnSync } = require('node:child_process');
    const r = spawnSync(process.execPath, [path.join(__dirname, 'helpers', 'statePathsCli.js')], { encoding: 'utf8', timeout: 60000 });
    assert.equal(r.status, 0, r.stderr);
    const out = JSON.parse(r.stdout.trim().split('\n').pop());
    assert.deepEqual(out.failed, []);
    assert.ok(out.users >= 20, `expected the modules that use statePath, saw ${out.users}`);
    assert.ok(out.storePaths.length >= 20, `expected the json stores, saw ${out.storePaths.length}`);
    for (const p of out.storePaths) assert.ok(p.startsWith(out.probe + path.sep), `${p} is not under the state folder`);
    const statics = out.staticReads.filter(p => p.includes(path.sep + 'downtime'));
    assert.ok(statics.length >= 1, 'no static downtime file was read');
    for (const p of statics) assert.ok(p.startsWith(path.join(out.root, 'data') + path.sep), `${p} is not in data/`);
});

test('paths: git ignores the state folder and still ignores the live files in data/', () => {
    const lines = fs.readFileSync(path.join(root, '.gitignore'), 'utf8').split(/\r?\n/).map(l => l.trim());
    assert.ok(lines.includes('state/') || lines.includes('state/*') || lines.includes('/state/'), '.gitignore must ignore state/ before the live files move there');
    assert.ok(lines.includes('data/*'), '.gitignore must still ignore the live files in data/');
    for (const kept of ['!data/channels.js', '!data/downtimeBlueprints.json', '!data/downtimeQuotes.json', '!data/gameFields.json']) assert.ok(lines.includes(kept), `${kept} must stay tracked`);
});
