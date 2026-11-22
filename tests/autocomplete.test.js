// Autocomplete had no tests at all. This fires an autocomplete for every command, subcommand and option, as
// three kinds of member, through the real routers (offline), and compares what happened with the committed
// snapshot. It exists so the autocomplete logic can move from the old command router into the manifests
// without changing which handler runs or what is offered.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildAutocompleteSnapshot } = require('./helpers/snapshots');
const committed = require('./snapshots/autocomplete.json');
const definitions = require('./snapshots/commands.json').commands;

const actual = buildAutocompleteSnapshot();
const entry = (route) => actual.entries.find(e => e.route === route);
const answersFor = (route, persona) => {
    const e = entry(route);
    assert.ok(e, `no autocomplete fire for "${route}"`);
    const key = Object.keys(e.results).find(k => e.results[k].includes(persona));
    return key;
};

test('autocomplete: what each option does matches the committed snapshot', () => {
    assert.deepEqual(actual, committed);
});

test('autocomplete: every option the commands declare as autocomplete gets an answer', () => {
    let count = 0;
    const walk = (node, trail) => {
        for (const opt of node.options || []) {
            if (opt.autocomplete) {
                count++;
                const route = `${trail.join(' ')}  [focused: ${opt.name}]`;
                const e = entry(route) ?? actual.entries.find(x => x.route.startsWith(`${trail.join(' ')}  [focused: ${opt.name}`));
                assert.ok(e, `no fire for ${route}`);
                assert.ok(Object.keys(e.results).some(k => !k.endsWith('no response')), `${route} never answers`);
            }
            walk(opt, [...trail, opt.name]);
        }
    };
    for (const cmd of definitions) walk(cmd, [cmd.name]);
    assert.equal(count, 36);
});

test('autocomplete: a plain option on a subcommand with no autocomplete routing gets no answer (or an empty list, for someone the command refuses)', () => {
    for (const route of ['league profile  [focused: user]', 'league edit  [focused: name]', 'league edit  [focused: class]']) {
        assert.ok(Object.keys(entry(route).results).every(k => k.startsWith('(no handler) | no response') || /\(empty list\)$/.test(k)), route);
        assert.ok(!Object.keys(entry(route).results).some(k => /=/.test(k)), `${route} offers no choices`);
    }
});

// The old router often chooses by command or subcommand, not by which option is focused (for example every
// option of "league shop buy" gets the catalogue). Discord only asks for autocomplete on options flagged as
// autocomplete, so this is harmless, but it is today's behavior and the manifests reproduce it.
test('documents current behavior: several commands answer whatever option is focused', () => {
    assert.match(answersFor('league shop buy  [focused: zz-not-an-option]', 'admin role'), /^catalogueAutocomplete/);
    assert.match(answersFor('anon_msg add  [focused: zz-not-an-option]', 'admin role in control channel'), /alpha-key/);
    assert.match(answersFor('announce_game  [focused: zz-not-an-option]', 'admin role'), /^gameAutocomplete/);
});

// ── POST_REFACTOR.md, issue 1: an autocomplete answers the people who may run its command ──────────────────────
const EMPTY = /\(empty list\)$/;
const everyone = ['nobody', 'admin role', 'admin role in control channel', 'control channel only'];

test('a member with no roles is offered nothing by the admin commands: no games, queue, anonymous keys or ticket types', () => {
    for (const route of ['announce_game  [focused: game]', 'get_players  [focused: game]', 'manipulate_table  [focused: game]', 'edit_game  [focused: game]',
        'edit_game  [focused: field]', 'schedule_activation add  [focused: game]', 'schedule_activation remove  [focused: game]', 'anon_msg rmv  [focused: key]',
        'ticket reset_counter  [focused: type]', 'ticket type edit  [focused: key]', 'ticket type remove  [focused: key]',
        'leagueadmin shop stock  [focused: code]', 'leagueadmin item import  [focused: code]', 'leaguedm quest link  [focused: game]', 'leaguedm dashboard  [focused: quest_id]']) {
        assert.match(answersFor(route, 'nobody'), EMPTY, route);
    }
});

test('the games commands offer games to the Admins role (the commands themselves need the role only)', () => {
    for (const route of ['announce_game  [focused: game]', 'get_players  [focused: game]', 'manipulate_table  [focused: game]', 'edit_game  [focused: game]']) {
        for (const persona of ['admin role', 'admin role in control channel']) assert.match(answersFor(route, persona), /^gameAutocomplete/, `${route} / ${persona}`);
        for (const persona of ['nobody', 'control channel only']) assert.match(answersFor(route, persona), EMPTY, `${route} / ${persona}`);
    }
});

test('the control channel commands (schedule_activation, anon_msg, ticket admin) offer data to the admin role in the control channel only', () => {
    for (const route of ['schedule_activation add  [focused: game]', 'schedule_activation remove  [focused: game]', 'anon_msg rmv  [focused: key]', 'ticket reset_counter  [focused: type]', 'ticket type edit  [focused: key]']) {
        assert.doesNotMatch(answersFor(route, 'admin role in control channel'), EMPTY, route);
        for (const persona of ['nobody', 'admin role', 'control channel only']) assert.match(answersFor(route, persona), EMPTY, `${route} / ${persona}`);
    }
});

test('the league admin commands keep the league admin rule: the Admins role, the league admin channel or the control channel (the old quirk)', () => {
    for (const persona of ['admin role', 'admin role in control channel', 'control channel only']) assert.match(answersFor('leagueadmin shop stock  [focused: code]', persona), /^catalogueAutocomplete/, persona);
    assert.match(answersFor('leagueadmin shop stock  [focused: code]', 'nobody'), EMPTY);
});

test('raising a ticket stays open to everyone, with the ticket types to choose from', () => {
    for (const persona of everyone) assert.match(answersFor('ticket raise  [focused: type]', persona), /Label One=k-one/, persona);
});

test('/game_info stays open to everyone (what it offers each person is decided by the picker, see gameAutocomplete.test.js)', () => {
    for (const persona of everyone) assert.match(answersFor('game_info  [focused: uid]', persona), /^gameAutocomplete/, persona);
});

test('schedule_activation add offers only games that are not activated yet', () => {
    const text = answersFor('schedule_activation add  [focused: game]', 'admin role in control channel');
    assert.match(text, /Open Game \(1 Jan\)=u-open/);
    assert.ok(!/Live Game/.test(text));
    assert.match(answersFor('schedule_activation remove  [focused: game]', 'admin role in control channel'), /Queued Game=u-queued/);
});

test('/config autocomplete is the one that checks: only the admin role in the control channel is offered keys', () => {
    assert.match(answersFor('config set  [focused: key]', 'nobody'), /\(empty list\)$/);
    assert.match(answersFor('config set  [focused: key]', 'control channel only'), /\(empty list\)$/);
    assert.match(answersFor('config set  [focused: key]', 'admin role'), /\(empty list\)$/);   // plan item 11: the role alone is no longer enough
    assert.match(answersFor('config set  [focused: key]', 'admin role in control channel'), /BOT_LOG_CHANNEL_ID/);
});

test('a branch with its own condition: edit_game offers games for "game" and fields for "field", to the Admins role', () => {
    assert.match(answersFor('edit_game  [focused: game]', 'admin role'), /^gameAutocomplete/);
    assert.match(answersFor('edit_game  [focused: field]', 'admin role'), /Title=Title/);
});

test('help family: asks for a group first, then lists that group', () => {
    assert.match(answersFor('help  [focused: family]', 'nobody'), /Pick a group first/);
    assert.match(answersFor('help  [focused: family, group=help]', 'nobody'), /About Help=about/);
});
