// POST_REFACTOR.md, issue 1: an autocomplete must not answer people who may not run its command. This reads the real
// manifests and pins every autocomplete entry's policy, so a new admin command cannot ship with an open picker by accident.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadRegistryData } = require('./helpers/registryRoutes');
const { POLICIES } = require('../shared/auth');

const { registry } = loadRegistryData();
const commands = new Map(registry.commands.map(c => [c.name, c]));

// Every autocomplete entry in the bot, with the policy it must have and why. Commands that are not open must have an
// entry with the command's own policy; the open ones are listed one by one.
const OPEN_ON_PURPOSE = {
    'game_info': { 'games': 'open' },                                   // players look games up; the picker offers each person what /list_games shows them
    'help': { 'family': 'open' },                                       // the help pages are documentation
    'league': { 'league / leagueadmin / leaguedm': 'league_player' },   // plan item 14: League Players or the Admins role
    'leaguedm': { 'league / leagueadmin / leaguedm': 'dm' },            // the handlers check the DM role inside themselves
    'ticket': { 'raise: type': 'open', 'admin subcommands: type / key': 'admin_ctrl' },   // raising a ticket is for everyone
};

test('autocomplete policies: every entry is a known policy and every open one is on the list of purposes above', () => {
    const seen = {};
    for (const cmd of registry.commands) {
        for (const entry of cmd.autocomplete) {
            assert.ok(POLICIES[entry.policy], `${cmd.name} / ${entry.name}: unknown policy ${entry.policy}`);
            (seen[cmd.name] ??= {})[entry.name] = entry.policy;
        }
    }
    const expected = {};
    for (const cmd of registry.commands) {
        if (!cmd.autocomplete.length) continue;
        expected[cmd.name] = OPEN_ON_PURPOSE[cmd.name]
            ?? Object.fromEntries(cmd.autocomplete.map(e => [e.name, cmd.policy]));    // not on the list: it must carry the command's own policy
    }
    assert.deepEqual(seen, expected);
});

test('autocomplete policies: a command that needs a role or a channel never has an open autocomplete', () => {
    for (const cmd of registry.commands) {
        if (cmd.policy === 'open') continue;
        for (const entry of cmd.autocomplete) assert.equal(entry.policy, cmd.policy, `${cmd.name} / ${entry.name}`);
    }
});

test('autocomplete policies: the open commands that have admin subcommands answer those only to the admin policy', () => {
    const ticket = commands.get('ticket');
    for (const [key, spec] of Object.entries(ticket.subcommands)) {
        if (spec.policy !== 'open') assert.equal(spec.policy, key === 'setup' ? 'admin' : 'admin_ctrl', key);
    }
    assert.deepEqual(ticket.autocomplete.map(e => [e.name, e.policy]), [['raise: type', 'open'], ['admin subcommands: type / key', 'admin_ctrl']]);
});

test('autocomplete policies: the games commands that need the Admins role offer games to the Admins role only', () => {
    for (const name of ['get_players', 'announce_game', 'manipulate_table', 'edit_game']) {
        assert.equal(commands.get(name).policy, 'admin', name);
        assert.deepEqual(commands.get(name).autocomplete.map(e => e.policy), ['admin'], name);
    }
    assert.equal(commands.get('schedule_activation').autocomplete[0].policy, 'admin_ctrl');
    assert.equal(commands.get('anon_msg').autocomplete[0].policy, 'admin_ctrl');
    assert.equal(commands.get('leagueadmin').autocomplete[0].policy, commands.get('leagueadmin').policy);
});

test('autocomplete policies: the dm policy is the DM role and nothing else', () => {
    const { can } = require('../shared/auth');
    const env = { ...process.env, DM_ROLE_ID: '900000000000000001', ADMINS_ROLE_ID: '200000000000000001' };
    const holder = (...ids) => ({ member: { roles: { cache: { some: (fn) => ids.map(id => ({ id })).some(fn) } } } });
    assert.equal(can('dm', holder(env.DM_ROLE_ID), env), true);
    assert.equal(can('dm', holder(env.ADMINS_ROLE_ID), env), false);       // exactly as the /leaguedm handlers: the Admins role alone is not enough
    assert.equal(can('dm', holder(), env), false);
    assert.equal(can('dm', holder('1'), { ...env, DM_ROLE_ID: '' }), false);   // a missing DM_ROLE_ID lets nobody through
    assert.deepEqual(POLICIES.dm.who, ['DM_ROLE_ID']);
    assert.deepEqual(POLICIES.dm.where, []);
});
