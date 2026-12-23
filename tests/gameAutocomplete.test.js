// The game picker of /game_info and of the admin game commands offers each person what /list_games shows them:
// released games to everyone, and the unreleased ones (marked [HIDDEN]) to the Admins role only.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');

const games = [
    { title: 'Released One ', uid: 'u-1', type: 'Campaign', format: 'Online', show: true },
    { title: 'Secret Draft', uid: 'u-2', type: 'One Shot', format: 'Online', show: false },
    { title: 'Released Two', uid: 'u-3', type: 'Workshop', format: 'In Person', show: true },
    { title: 'No Flag Game', uid: 'u-4', type: 'One Shot', format: 'Online' },          // show missing counts as not released
];
let cached = games;
const cachePath = require.resolve('../shared/data-access/cache');
require.cache[cachePath] = { id: cachePath, filename: cachePath, loaded: true, exports: { getCachedGames: async () => cached } };
const { gameAutocomplete } = require('../features/games/gameAutoComplete');

const ADMINS = process.env.ADMINS_ROLE_ID;
const member = (roleIds) => ({ roles: { cache: { some: (fn) => roleIds.map(id => ({ id })).some(fn) } } });
function ask(roleIds, typed = '') {
    const out = { sent: null };
    const interaction = { member: member(roleIds), options: { getFocused: () => typed }, respond: async (c) => { out.sent = c; } };
    return gameAutocomplete(interaction).then(() => out.sent);
}

test('game picker: a member with no roles is offered the released games only, with no marker', async () => {
    cached = games;
    assert.deepEqual(await ask([]), [
        { name: 'Released One (Campaign | Online)', value: 'u-1' },
        { name: 'Released Two (Workshop | In Person)', value: 'u-3' },
    ]);
});

test('game picker: the Admins role is offered every game, and the unreleased ones are marked [HIDDEN]', async () => {
    cached = games;
    assert.deepEqual(await ask([ADMINS]), [
        { name: 'Released One (Campaign | Online)', value: 'u-1' },
        { name: 'Secret Draft (One Shot | Online) [HIDDEN]', value: 'u-2' },
        { name: 'Released Two (Workshop | In Person)', value: 'u-3' },
        { name: 'No Flag Game (One Shot | Online) [HIDDEN]', value: 'u-4' },
    ]);
});

test('game picker: other roles do not see the hidden games (only the Admins role does)', async () => {
    cached = games;
    for (const other of [process.env.GRV_ROLE_ID, process.env.CMD_ROLE_ID]) {
        const names = (await ask([other])).map(c => c.value);
        assert.deepEqual(names, ['u-1', 'u-3']);
    }
});

test('game picker: typing narrows the list, for both kinds of member, ignoring case', async () => {
    cached = games;
    assert.deepEqual((await ask([], 'TWO')).map(c => c.value), ['u-3']);
    assert.deepEqual((await ask([ADMINS], 'draft')).map(c => c.value), ['u-2']);
    assert.deepEqual(await ask([], 'secret'), []);                    // a member cannot find a hidden game by name
    assert.deepEqual(await ask([], 'No Flag'), []);
});

test('game picker: at most 25 choices', async () => {
    cached = Array.from({ length: 40 }, (_, i) => ({ title: `G${i}`, uid: `u${i}`, type: 'T', format: 'F', show: true }));
    assert.equal((await ask([])).length, 25);
    assert.equal((await ask([ADMINS])).length, 25);
});

test('game picker: a game past the first 25 is still found by typing part of its name', async () => {
    cached = Array.from({ length: 40 }, (_, i) => ({ title: `Game ${i}`, uid: `u${i}`, type: 'T', format: 'F', show: true }));
    cached.push({ title: 'Needle', uid: 'u-needle', type: 'T', format: 'F', show: true });
    assert.deepEqual((await ask([], 'needle')).map(c => c.value), ['u-needle']);
    assert.deepEqual((await ask([ADMINS], 'needle')).map(c => c.value), ['u-needle']);
});

test('game picker: a very long title is cut so the whole name fits Discord\'s 100 characters and [HIDDEN] is still shown', async () => {
    cached = [{ title: 'x'.repeat(150), uid: 'u-long', type: 'One Shot', format: 'Online', show: false }, { title: 'y'.repeat(150), uid: 'u-long2', type: 'T', format: 'F', show: true }];
    const admin = await ask([ADMINS]);
    assert.equal(admin[0].name.length, 100);
    assert.ok(admin[0].name.endsWith(' [HIDDEN]'));
    assert.equal(admin[1].name.length, 100);
    assert.ok(!admin[1].name.endsWith(']'));
});

test('game picker: it never changes the cached list it reads', async () => {
    cached = [{ title: 'B', uid: 'b', type: 'T', format: 'F', show: true, createdTime: 1 }, { title: 'A', uid: 'a', type: 'T', format: 'F', show: true, createdTime: 2 }, { title: 'H', uid: 'h', type: 'T', format: 'F', show: false, createdTime: 3 }];
    const before = cached.map(g => g.uid);
    await ask([]); await ask([ADMINS]);
    assert.deepEqual(cached.map(g => g.uid), before);
});

test('game picker: the same rule as /list_games decides who sees unreleased games', async () => {
    const { canSeeUnreleased } = require('../features/games/listGamesHelper');
    const asAdmin = { member: member([ADMINS]) };
    const asNobody = { member: member([]) };
    assert.equal(canSeeUnreleased(asAdmin), true);
    assert.equal(canSeeUnreleased(asNobody), false);
});
