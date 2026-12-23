// Plan item 14: the player side of the league is for League Players (or the Admins role); creating a character is for
// Adventurers, because someone with no character yet cannot be a League Player; the bot grants League Players when the
// character has been created. The DM dashboard keeps its own check inside its handlers.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { can, POLICIES } = require('../shared/auth');
const { loadRegistryData } = require('./helpers/registryRoutes');

const ids = { LEAGUE_PLAYERS_ROLE_ID: '700000000000000001', ADVENTURER_ROLE_ID: '700000000000000002', ADMINS_ROLE_ID: '700000000000000003', DM_ROLE_ID: '700000000000000004', GRV_ROLE_ID: '700000000000000005' };
const env = { ...process.env, ...ids };
const holder = (...roleIds) => ({ member: { roles: { cache: { some: (fn) => roleIds.map(id => ({ id })).some(fn) } } } });

test('league_player: League Players and the Admins role pass; nobody else does', () => {
    assert.equal(can('league_player', holder(ids.LEAGUE_PLAYERS_ROLE_ID), env), true);
    assert.equal(can('league_player', holder(ids.ADMINS_ROLE_ID), env), true);
    assert.equal(can('league_player', holder(ids.LEAGUE_PLAYERS_ROLE_ID, ids.ADVENTURER_ROLE_ID), env), true);
    assert.equal(can('league_player', holder(), env), false);
    for (const other of [ids.ADVENTURER_ROLE_ID, ids.DM_ROLE_ID, ids.GRV_ROLE_ID, '1']) assert.equal(can('league_player', holder(other), env), false, other);
});

test('league_player: a channel does not matter, and a missing League Players role id leaves only the admins', () => {
    assert.deepEqual(POLICIES.league_player.where, []);
    const unset = { ...env, LEAGUE_PLAYERS_ROLE_ID: '' };
    assert.equal(can('league_player', holder(ids.ADMINS_ROLE_ID), unset), true);
    assert.equal(can('league_player', holder(ids.LEAGUE_PLAYERS_ROLE_ID), unset), false);
    assert.equal(can('league_player', holder('1'), unset), false);
});

test('adventurer (creating a character): the Adventurer role, not League Players and not the Admins role', () => {
    assert.equal(can('adventurer', holder(ids.ADVENTURER_ROLE_ID), env), true);
    assert.equal(can('adventurer', holder(ids.LEAGUE_PLAYERS_ROLE_ID), env), false);
    assert.equal(can('adventurer', holder(ids.ADMINS_ROLE_ID), env), false);
});

const { registry } = loadRegistryData();
const customIdRoutes = Object.entries(registry.tables).flatMap(([kind, t]) => [...t.exact.map(s => ({ kind, ...s })), ...t.prefix.map(s => ({ kind, ...s }))]).filter(s => s.owner === 'league');

test('league routes: every button, form and select is League Players, except the create form (Adventurer) and the DM dashboard (open, checked inside)', () => {
    assert.ok(customIdRoutes.length >= 36, `saw ${customIdRoutes.length} league routes`);
    const exceptions = {};
    for (const s of customIdRoutes) {
        if (s.policy === 'league_player') continue;
        exceptions[`${s.kind} ${s.id}`] = s.policy;
    }
    assert.deepEqual(exceptions, {
        'modal leagueCreate': 'adventurer',
        'button questDash:': 'open',
        'modal questDash:': 'open',
        'select questDash:': 'open',
        'userSelect questDash:': 'open',
    });
});

test('league routes: every league route has a refusal that says what to do', () => {
    for (const s of customIdRoutes.filter(s => s.policy === 'league_player')) assert.match(s.denied, /League Players.*\/league create/, `${s.kind} ${s.id}`);
    assert.match(customIdRoutes.find(s => s.id === 'leagueCreate').denied, /Adventurer/);
});

test('league routes: the DM dashboard (questDash:) is left open only because its four handlers are placeholders', () => {
    // Each handler replies "isn't wired up yet" and does nothing. The day they do something, they need a DM role check
    // (the `dm` policy): this test then fails so that it is not forgotten.
    const text = fs.readFileSync(path.join(__dirname, '..', 'features', 'league', 'quests', 'dashboard.js'), 'utf8');
    assert.equal((text.match(/isn\\'t wired up yet/g) || []).length, 4, 'a questDash: handler changed: give it the dm policy, then update this test');
});

test('league command: League Players for everything, the Adventurer role for /league create, and the same for its form so nobody is stopped half way', () => {
    const league = registry.commands.find(c => c.name === 'league');
    assert.equal(league.policy, 'league_player');
    assert.deepEqual(Object.keys(league.subcommands), ['create']);
    assert.equal(league.subcommands.create.policy, 'adventurer');
    assert.equal(customIdRoutes.find(s => s.id === 'leagueCreate').policy, league.subcommands.create.policy);
    assert.deepEqual(league.autocomplete.map(e => e.policy), ['league_player']);
});

test('league command: /leagueadmin and /leaguedm are not changed by this rule', () => {
    assert.equal(registry.commands.find(c => c.name === 'leagueadmin').policy, 'league_legacy');
    const dm = registry.commands.find(c => c.name === 'leaguedm');
    assert.equal(dm.policy, 'open');
    assert.equal(dm.gate, 'own: DM role');
});

test('the other half of the rule: a successful /league create gives the new player the League Players role', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'features', 'league', 'character', 'createSubmit.js'), 'utf8');
    assert.match(source, /interaction\.member\.roles\.add\(LEAGUE_PLAYERS_ROLE_ID\)/);
    assert.match(source, /LEAGUE_PLAYERS_ROLE_ID is not configured/);       // and says so when it cannot
    const roleVars = fs.readFileSync(path.join(__dirname, '..', 'core', 'roleVars.js'), 'utf8');
    assert.match(roleVars, /LEAGUE_PLAYERS_ROLE_ID.*every \/league command.*only admins can use \/league/);
});
