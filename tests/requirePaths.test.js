// A require written as a string inside a function is only resolved when that function runs, so moving a file can break it
// without any test noticing. This resolves every relative require('./x') / require('../x') in the project's own source.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

function sources(dir, out = []) {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === '.git') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) sources(p, out);
        else if (e.name.endsWith('.js')) out.push(p);
    }
    return out;
}

test('require paths: every relative require in features, shared, core and the root files resolves to a file', () => {
    const files = [
        ...['features', 'shared', 'core'].flatMap(d => sources(path.join(root, d))),
        ...fs.readdirSync(root).filter(n => n.endsWith('.js')).map(n => path.join(root, n)),
    ];
    const broken = [];
    for (const f of files) {
        const text = fs.readFileSync(f, 'utf8');
        for (const m of text.matchAll(/(?<!\/\/[^\n]*)\brequire\(\s*(['"])(\.{1,2}\/[^'"]*)\1\s*\)/g)) {
            try { require.resolve(path.resolve(path.dirname(f), m[2])); }
            catch { broken.push(`${path.relative(root, f)}: ${m[2]}`); }
        }
    }
    assert.deepEqual(broken, []);
});
