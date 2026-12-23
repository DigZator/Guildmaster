// Startup warnings for missing role env vars (refactor plan section 6.4). Log-only.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { ROLE_VARS, roleId, missingRoles, formatReport, report } = require('../core/roleVars');
const { sourceFiles, read } = require('./helpers/repo');
const { stripComments } = require('./helpers/scan');

const allSet = Object.fromEntries(ROLE_VARS.map(r => [r.key, '1']));
const capture = () => { const out = { warn: [], error: [] }; return { out, log: { warn: (m) => out.warn.push(m), error: (m) => out.error.push(m) } }; };

test('nothing is logged when every role is set', () => {
    const { out, log } = capture();
    assert.deepEqual(report(log, allSet), []);
    assert.deepEqual(out, { warn: [], error: [] });
});

test('a missing feature role is one warning that names it and says what stops working', () => {
    const { out, log } = capture();
    const missing = report(log, { ...allSet, GRV_ROLE_ID: '' });
    assert.deepEqual(missing.map(m => m.key), ['GRV_ROLE_ID']);
    assert.equal(out.error.length, 0);
    assert.equal(out.warn.length, 1);
    assert.match(out.warn[0], /GRV_ROLE_ID/);
    assert.match(out.warn[0], /denies everyone/);
});

test('a missing core role is logged as an error', () => {
    const { out, log } = capture();
    report(log, { ...allSet, ADMINS_ROLE_ID: undefined });
    assert.equal(out.error.length, 1);
    assert.match(out.error[0], /ADMINS_ROLE_ID/);
});

test('several missing roles produce a single message listing all of them', () => {
    const { out, log } = capture();
    report(log, {});
    assert.equal(out.error.length + out.warn.length, 1);
    const text = out.error[0] || out.warn[0];
    for (const r of ROLE_VARS) assert.ok(text.includes(r.key), `${r.key} listed`);
    assert.match(text, /10 of 10/);
});

test('missingRoles reads process.env by default', () => {
    const saved = process.env.INVENTORY_ROLE_ID;
    try {
        process.env.INVENTORY_ROLE_ID = '';
        assert.ok(missingRoles().some(m => m.key === 'INVENTORY_ROLE_ID'));
    } finally { if (saved === undefined) delete process.env.INVENTORY_ROLE_ID; else process.env.INVENTORY_ROLE_ID = saved; }
});

test('every *_ROLE_ID the code reads from process.env is in the registry', () => {
    const known = new Set(ROLE_VARS.map(r => r.key));
    const unregistered = new Set();
    for (const file of sourceFiles()) {
        for (const m of stripComments(read(file)).matchAll(/process\.env\.([A-Z][A-Z0-9_]*_ROLE_ID)\b/g)) if (!known.has(m[1])) unregistered.add(`${m[1]} (${file})`);
    }
    assert.deepEqual([...unregistered], [], 'add these to core/roleVars.js');
});

test('roleId returns the value of a registered role variable and reads it at the moment of the call', () => {
    assert.equal(roleId('GRV_ROLE_ID', { GRV_ROLE_ID: '123' }), '123');
    assert.equal(roleId('GRV_ROLE_ID', {}), undefined);
    const saved = process.env.CMD_ROLE_ID;
    try {
        process.env.CMD_ROLE_ID = 'first';
        assert.equal(roleId('CMD_ROLE_ID'), 'first');
        process.env.CMD_ROLE_ID = 'second';
        assert.equal(roleId('CMD_ROLE_ID'), 'second');
    } finally { if (saved === undefined) delete process.env.CMD_ROLE_ID; else process.env.CMD_ROLE_ID = saved; }
});

test('roleId refuses a name that is not registered, so a typo cannot quietly become "no role"', () => {
    assert.throws(() => roleId('NOT_A_REAL_ROLE_ID', { NOT_A_REAL_ROLE_ID: 'x' }), /not a registered role variable/);
    assert.throws(() => roleId('GRV_ROL_ID'), /not a registered role variable/);
});

test('shared/auth hands out the same roleId', () => {
    assert.equal(require('../shared/auth').roleId, roleId);
});

// The one place a role id is read from .env is roleId() (core/roleVars.js). Everything else asks it.
test('no source file reads a role variable from process.env itself', () => {
    const offenders = [];
    for (const file of sourceFiles()) {
        if (file === 'core/roleVars.js') continue;
        const src = stripComments(read(file));
        if (/process\.env\.[A-Z0-9_]*ROLE_ID\b/.test(src)) offenders.push(`${file}: process.env.<...>_ROLE_ID`);
        if (/process\.env\[/.test(src) && file !== 'core/mappings.js') offenders.push(`${file}: process.env[...] (only core/mappings.js reads by a computed name, and those are channels)`);
    }
    assert.deepEqual(offenders, [], 'ask for the role with roleId(...) from shared/auth instead');
});

test('every role the code asks for with roleId(\'...\') is registered', () => {
    const known = new Set(ROLE_VARS.map(r => r.key));
    const unknown = [];
    for (const file of sourceFiles()) {
        for (const m of stripComments(read(file)).matchAll(/\broleId\(\s*'([A-Z0-9_]+)'/g)) if (!known.has(m[1])) unknown.push(`${m[1]} (${file})`);
    }
    assert.deepEqual(unknown, []);
});

test('every registered role variable is documented in .env.example', () => {
    const example = read('.env.example');
    for (const r of ROLE_VARS) assert.match(example, new RegExp(`^${r.key}=`, 'm'), r.key);
});

test('formatReport names the count and each variable', () => {
    assert.match(formatReport([ROLE_VARS[0]]), /1 of 10 role variables/);
});
