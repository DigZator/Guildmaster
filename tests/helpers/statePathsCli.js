// Child process: points the state folder somewhere else, loads every module that uses statePath(), and prints
// where each live store and each static read went. Offline: the json store is replaced by a recorder.
const path = require('node:path');
const fs = require('node:fs');
const root = path.resolve(__dirname, '..', '..');
const probe = path.join(require('node:os').tmpdir(), 'gm-state-probe');
process.env.GUILDMASTER_STATE_DIR = probe;
require('./env');

const storePaths = [];
const jsonStorePath = require.resolve('../../shared/data-access/jsonStore');
const real = require(jsonStorePath);
require.cache[jsonStorePath].exports = { ...real, createJsonStore: (p, def) => { storePaths.push(p); return real.createJsonStore(p, def); } };

const staticReads = [];
const realRead = fs.readFileSync;
fs.readFileSync = function (p, ...rest) { if (typeof p === 'string' && p.endsWith('.json') && !p.includes('node_modules')) staticReads.push(p); return realRead.call(this, p, ...rest); };

function sources(dir) {
    const out = [];
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) out.push(...sources(p));
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}
const users = [];
for (const d of ['features', 'shared', 'core']) for (const f of sources(path.join(root, d))) {
    if (f.endsWith(path.join('data-access', 'paths.js'))) continue;
    if (/statePath\(|staticDataPath\(/.test(fs.readFileSync(f, 'utf8'))) users.push(f);
}
const failed = [];
for (const f of users) { try { require(f); } catch (e) { failed.push(`${path.relative(root, f)}: ${e.message}`); } }
// lazy readers: touch the static files the way the code does
try { const engine = require('../../features/league/downtime/engine'); engine.loadBlueprints(); engine.loadQuotes(); } catch (e) { failed.push(`engine: ${e.message}`); }
try { require('../../features/league/milestones').loadQuotes(); } catch (e) { failed.push(`milestones: ${e.message}`); }
fs.readFileSync = realRead;
console.log(JSON.stringify({ probe, root, users: users.length, failed, storePaths, staticReads }));
process.exit(0);
