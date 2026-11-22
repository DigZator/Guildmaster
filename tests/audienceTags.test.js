// The [Admin], [HR], [CMD], [DM] and [Mod] tags that start the description of a restricted command in Discord's command list.
// They are worked out from each command's policy when the commands are registered, so they cannot disagree with the router.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const { applyAudienceTags, tagFor, MAX_DESCRIPTION } = require('../core/audienceTags');
const { POLICIES } = require('../shared/auth');
const { loadRegistryData } = require('./helpers/registryRoutes');

test('tags: one tag per audience, written out policy by policy', () => {
    const expected = {
        open: null, adventurer: null, league_player: null,
        admin: '[Admin]', admin_ctrl: '[Admin]', bot_legacy: '[Admin]', league_legacy: '[Admin]', admin_or_discord_admin: '[Admin]', admin_ctrl_or_discord_admin: '[Admin]',
        tlr_mod: '[Mod]', hr: '[HR]', cmd: '[CMD]', dm: '[DM]',
    };
    assert.deepEqual(Object.keys(POLICIES).sort(), Object.keys(expected).sort(), 'a new policy needs a decision here: does its audience get a tag?');
    for (const [policy, tag] of Object.entries(expected)) assert.equal(tagFor({ policy }), tag, policy);
    assert.equal(tagFor({ policy: 'open', gate: 'own: DM role' }), '[DM]');           // /leaguedm checks the DM role inside its handlers
    assert.equal(tagFor({ policy: 'open', gate: 'own: something else' }), null);
    assert.equal(tagFor(undefined), null);
});

const reg = (entries) => new Map(Object.entries(entries));
const payload = () => [
    { name: 'plain', description: 'For everyone', options: [] },
    { name: 'secret', description: 'Admins only', options: [{ type: 1, name: 'a', description: 'Do a' }, { type: 1, name: 'b', description: 'Do b' }] },
    { name: 'mixed', description: 'Some of it is restricted', options: [
        { type: 1, name: 'open', description: 'Anyone' },
        { type: 1, name: 'restricted', description: 'Admins' },
        { type: 2, name: 'type', description: 'Types', options: [{ type: 1, name: 'add', description: 'Add one' }, { type: 1, name: 'list', description: 'List them' }] },
    ] },
];

test('tags: a restricted command is tagged, a command for everyone is not', () => {
    const out = applyAudienceTags(payload(), reg({ plain: { policy: 'open' }, secret: { policy: 'admin' }, mixed: { policy: 'open' } }));
    assert.equal(out[0].description, 'For everyone');
    assert.equal(out[1].description, '[Admin] Admins only');
    assert.equal(out[1].options[0].description, 'Do a');        // subcommands that follow their command are not tagged again
});

test('tags: a subcommand with its own rule is tagged, also inside a group, and the others are left alone', () => {
    const out = applyAudienceTags(payload(), reg({
        plain: { policy: 'open' }, secret: { policy: 'admin' },
        mixed: { policy: 'open', subcommands: { restricted: { policy: 'hr' }, 'type add': { policy: 'admin_ctrl' }, 'type list': { policy: 'adventurer' } } },
    }));
    const mixed = out[2];
    assert.equal(mixed.description, 'Some of it is restricted');
    assert.equal(mixed.options[0].description, 'Anyone');
    assert.equal(mixed.options[1].description, '[HR] Admins');
    assert.equal(mixed.options[2].options[0].description, '[Admin] Add one');
    assert.equal(mixed.options[2].options[1].description, 'List them');
});

test('tags: a subcommand rule with the same tag as its command is not tagged twice', () => {
    const out = applyAudienceTags(payload(), reg({ plain: { policy: 'open' }, secret: { policy: 'admin', subcommands: { a: { policy: 'admin_ctrl' }, b: { policy: 'cmd' } } }, mixed: { policy: 'open' } }));
    assert.equal(out[1].options[0].description, 'Do a');
    assert.equal(out[1].options[1].description, '[CMD] Do b');
});

test('tags: applying twice does not add a second tag, and the input is not changed', () => {
    const input = payload();
    const spec = reg({ plain: { policy: 'open' }, secret: { policy: 'admin' }, mixed: { policy: 'open' } });
    const once = applyAudienceTags(input, spec);
    assert.equal(input[1].description, 'Admins only');
    assert.equal(applyAudienceTags(once, spec)[1].description, '[Admin] Admins only');
});

test('tags: a description that would pass 100 characters is refused, never cut; exactly 100 is fine', () => {
    const spec = reg({ big: { policy: 'admin' } });
    const fits = 'x'.repeat(MAX_DESCRIPTION - '[Admin] '.length);
    assert.equal(applyAudienceTags([{ name: 'big', description: fits, options: [] }], spec)[0].description.length, MAX_DESCRIPTION);
    assert.throws(() => applyAudienceTags([{ name: 'big', description: fits + 'y', options: [] }], spec), /1 character\(s\) too long to carry \[Admin\]/);
    assert.equal(applyAudienceTags([{ name: 'big', description: 'x'.repeat(150), options: [] }], reg({ big: { policy: 'open' } }))[0].description.length, 150);   // untagged: not our business
});

test('tags: a command with no route, or a rule with no definition, stops the registration', () => {
    assert.throws(() => applyAudienceTags([{ name: 'ghost', description: 'x', options: [] }], reg({})), /"ghost" is registered with Discord but has no route/);
    assert.throws(() => applyAudienceTags(payload(), reg({ plain: { policy: 'open' }, secret: { policy: 'admin', subcommands: { nothere: { policy: 'hr' } } }, mixed: { policy: 'open' } })), /"secret nothere" has its own rule/);
});

// ── the real registration ─────────────────────────────────────────────────────
const TAGGED_COMMANDS = {
    create_campaign: '[Admin]', announce_game: '[Admin]', edit_game: '[Admin]', get_players: '[Admin]', manipulate_table: '[Admin]',
    archive: '[Admin]', 'archive-config': '[Admin]', rss: '[Admin]', anon_msg: '[Admin]', schedule_activation: '[Admin]', leagueadmin: '[Admin]',
    channel_file: '[Admin]', config: '[Admin]', verification: '[Admin]',
    direct_line: '[HR]', leaguedm: '[DM]',
};
const TAGGED_SUBCOMMANDS = {
    'the_long_rest setup': '[Admin]', 'the_long_rest reindex': '[Admin]',
    'ticket setup': '[Admin]', 'ticket config': '[Admin]', 'ticket reset_counter': '[Admin]',
    'ticket type add': '[Admin]', 'ticket type edit': '[Admin]', 'ticket type remove': '[Admin]', 'ticket type list': '[Admin]',
    'channel_file file': '[CMD]',
};

test('tags: the registered payload carries exactly the tags above, and nothing else carries one', () => {
    const payloadOnDisk = require('./snapshots/commands.json').commands;
    const found = { commands: {}, subcommands: {} };
    const TAG = /^\[(Admin|Mod|HR|CMD|DM)\] /;
    (function walk(nodes, path, top) {
        for (const n of nodes) {
            const m = n.description.match(TAG);
            if (m) (top ? found.commands : found.subcommands)[[...path, n.name].join(' ')] = `[${m[1]}]`;
            if (n.type === 1 || n.type === 2) walk(n.options ?? [], [...path, n.name], false);
            else if (top) walk(n.options ?? [], [n.name], false);
        }
    })(payloadOnDisk, [], true);
    assert.deepEqual(found.commands, TAGGED_COMMANDS);
    assert.deepEqual(found.subcommands, TAGGED_SUBCOMMANDS);
});

test('tags: every tag in the payload is the one the command\'s policy asks for, and every description fits Discord', () => {
    const { registry } = loadRegistryData();
    const specs = new Map(registry.commands.map(c => [c.name, c]));
    for (const json of require('./snapshots/commands.json').commands) {
        const spec = specs.get(json.name);
        assert.ok(spec, json.name);
        const tag = tagFor(spec);
        if (tag) assert.ok(json.description.startsWith(`${tag} `), `${json.name}: ${json.description}`);
        else assert.ok(!/^\[\w+\] /.test(json.description), `${json.name} should not be tagged`);
        assert.ok(json.description.length <= MAX_DESCRIPTION, json.name);
        (function check(nodes, path) {
            for (const n of nodes) {
                if (n.type !== 1 && n.type !== 2) continue;
                assert.ok(n.description.length <= MAX_DESCRIPTION, [...path, n.name].join(' '));
                check(n.options ?? [], [...path, n.name]);
            }
        })(json.options ?? [], [json.name]);
    }
});
