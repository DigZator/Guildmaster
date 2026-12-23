// shared/auth must reproduce the old access checks exactly. The old helpers are gone from the bot and live on as frozen
// references in tests/helpers/legacy/, so this test runs both against the same inputs and demands identical answers.
require('./helpers/env');
const CLERK = '200000000000000010';
process.env.CLERK_OF_MORTAL_AFFAIRS_ROLE_ID = CLERK; // before tlrRoles loads
const test = require('node:test');
const assert = require('node:assert/strict');
const { testEnv } = require('./helpers/env');
const { isAdminChannel, ADMIN_CONFIG } = require('./helpers/legacy/isAdminChannel');
const { isTlrMod } = require('../features/theLongRest/roles');
const { isVerificationAdmin } = require('./helpers/legacy/verificationAdmin');
const auth = require('../shared/auth');
const { ROLE_VARS } = require('../core/roleVars');

const ROLE = { admin: testEnv.ADMINS_ROLE_ID, grv: testEnv.GRV_ROLE_ID, cmd: testEnv.CMD_ROLE_ID, clerk: CLERK, other: '200000000000000999' };
const CTRL = testEnv.GUILDMASTER_CTRL_CHANNEL_ID;
const LEAGUE = testEnv.LEAGUE_ADMIN_CHANNEL_ID;
const ELSEWHERE = '300000000000000999';

const roleSets = {
    'no roles': [], admin: [ROLE.admin], grv: [ROLE.grv], cmd: [ROLE.cmd], clerk: [ROLE.clerk],
    'admin+grv': [ROLE.admin, ROLE.grv], 'other only': [ROLE.other],
};
const places = {
    'control channel': { channel: { id: CTRL } },
    'league channel': { channel: { id: LEAGUE } },
    elsewhere: { channel: { id: ELSEWHERE } },
    'thread in control': { channel: { id: ELSEWHERE, parentId: CTRL, isThread: () => true } },
    'thread in league': { channel: { id: ELSEWHERE, parentId: LEAGUE, isThread: () => true } },
    'thread elsewhere': { channel: { id: ELSEWHERE, parentId: ELSEWHERE, isThread: () => true } },
    'uncached channel (id only)': { channelId: CTRL },
    'no channel info': {},
};
function everyone() {
    const out = [];
    for (const [r, roles] of Object.entries(roleSets)) {
        for (const [p, place] of Object.entries(places)) {
            out.push({ label: `${r} / ${p}`, interaction: { member: { roles: { cache: roles.map(id => ({ id })) } }, ...place } });
        }
    }
    out.push({ label: 'no member', interaction: { ...places.elsewhere } });
    out.push({ label: 'member without roles', interaction: { member: {}, ...places['control channel'] } });
    return out;
}

const legacyToPolicy = Object.fromEntries(Object.values(auth.POLICIES).filter(p => p.legacy).map(p => [p.legacy, p.name]));

// The old "bot" type has no policy any more (bot_legacy was removed in Rev 33: no route used it); every other type does.
const RETIRED_TYPES = ['bot'];
test('every old isAdminChannel type still in use has exactly one matching policy', () => {
    assert.deepEqual(Object.keys(legacyToPolicy).sort(), Object.keys(ADMIN_CONFIG).filter(type => !RETIRED_TYPES.includes(type)).sort());
});

test('bot_legacy is gone: no policy by that name, and nothing reads ADMIN_CHECK_MODE_BOT', () => {
    assert.equal(auth.POLICIES.bot_legacy, undefined);
    assert.deepEqual(Object.values(auth.POLICIES).filter(p => p.modeEnv).map(p => p.modeEnv), ['ADMIN_CHECK_MODE_LEAGUE']);
});

for (const [legacy, policy] of Object.entries(legacyToPolicy)) {
    test(`policy "${policy}" answers exactly like isAdminChannel "${legacy}" for every role/channel combination`, () => {
        for (const { label, interaction } of everyone()) {
            assert.equal(auth.can(policy, interaction), isAdminChannel(interaction, legacy), `${legacy} / ${label}`);
        }
    });
}

test('the ADMIN_CHECK_MODE_LEAGUE override behaves like the old mode, including the typo fallback', () => {
    for (const [legacy, envName] of [['league', 'ADMIN_CHECK_MODE_LEAGUE']]) {
        const original = ADMIN_CONFIG[legacy].mode;
        try {
            for (const mode of ['role', 'channel', 'either', 'both', 'bogus']) {
                ADMIN_CONFIG[legacy].mode = mode;
                const env = { ...process.env, [envName]: mode };
                for (const { label, interaction } of everyone()) {
                    assert.equal(auth.can('league_legacy', interaction, env), isAdminChannel(interaction, legacy), `${legacy} mode ${mode} / ${label}`);
                }
            }
        } finally { ADMIN_CONFIG[legacy].mode = original; }
    }
});

// Discord permissions as an interaction reports them: memberPermissions.has(name).
const permissionSets = {
    'no permissions': undefined,
    'Administrator': { has: (name) => name === 'Administrator' },
    'other permissions only': { has: (name) => name === 'ManageMessages' },
};

test('policy "admin_or_discord_admin" answers exactly like isVerificationAdmin for every role, place and Discord permission', () => {
    for (const { label, interaction } of everyone()) {
        for (const [permLabel, memberPermissions] of Object.entries(permissionSets)) {
            const i = { ...interaction, memberPermissions };
            assert.equal(auth.can('admin_or_discord_admin', i), isVerificationAdmin(i), `${label} / ${permLabel}`);
        }
    }
});

test('"admin_or_discord_admin": the Admins role passes, Administrator alone passes, neither fails, and Grievance/CMD do not pass', () => {
    const asRole = (roles, memberPermissions) => ({ member: { roles: { cache: roles.map(id => ({ id })) } }, channel: { id: ELSEWHERE }, memberPermissions });
    assert.equal(auth.can('admin_or_discord_admin', asRole([ROLE.admin])), true);
    assert.equal(auth.can('admin_or_discord_admin', asRole([], { has: () => true })), true);
    assert.equal(auth.can('admin_or_discord_admin', asRole([ROLE.grv, ROLE.cmd], { has: () => false })), false);
    assert.equal(auth.can('admin_or_discord_admin', asRole([])), false);
    assert.equal(auth.can('admin_or_discord_admin', {}), false);
});

test('policy "admin_ctrl_or_discord_admin" (plan item 11, /verification): Administrator anywhere, or the Admins role in the control channel', () => {
    // Reference: the old "botChannelAdmin" answer for the role-and-channel part, plus Discord's Administrator permission.
    for (const { label, interaction } of everyone()) {
        for (const [permLabel, memberPermissions] of Object.entries(permissionSets)) {
            const i = { ...interaction, memberPermissions };
            const expected = isAdminChannel(i, 'botChannelAdmin') || (memberPermissions?.has?.('Administrator') ?? false);
            assert.equal(auth.can('admin_ctrl_or_discord_admin', i), expected, `${label} / ${permLabel}`);
        }
    }
    const as = (roles, channelId, memberPermissions) => ({ member: { roles: { cache: roles.map(id => ({ id })) } }, channel: { id: channelId }, memberPermissions });
    assert.equal(auth.can('admin_ctrl_or_discord_admin', as([ROLE.admin], CTRL)), true);
    assert.equal(auth.can('admin_ctrl_or_discord_admin', as([ROLE.admin], ELSEWHERE)), false);   // the change: role alone is no longer enough
    assert.equal(auth.can('admin_ctrl_or_discord_admin', as([], ELSEWHERE, { has: () => true })), true);   // Administrator keeps passing anywhere
    assert.equal(auth.can('admin_ctrl_or_discord_admin', as([], CTRL)), false);   // the channel alone is not enough
    assert.equal(auth.can('admin_ctrl_or_discord_admin', as([ROLE.grv, ROLE.cmd], CTRL, { has: () => false })), false);
});

test('the Discord Administrator permission never loosens a policy that does not declare it', () => {
    const admin = { member: { roles: { cache: [] } }, channel: { id: CTRL }, memberPermissions: { has: () => true } };
    for (const policy of Object.values(auth.POLICIES)) {
        if (policy.permissions.length > 0 || policy.combine === 'open') continue;
        assert.equal(auth.can(policy.name, admin), auth.can(policy.name, { ...admin, memberPermissions: undefined }), policy.name);
    }
});

test('validate() reports a Discord permission name that does not exist', () => {
    const bad = { a: { name: 'a', who: [], where: [], combine: 'role', permissions: ['Administator'] } };
    const problems = auth.validate(bad, {});
    assert.equal(problems.length, 1, problems.join('\n'));
    assert.match(problems[0], /Administator/);
});

test('policy "tlr_mod" answers exactly like isTlrMod', () => {
    for (const { label, interaction } of everyone()) {
        assert.equal(auth.can('tlr_mod', interaction), isTlrMod(interaction.member), label);
    }
    assert.equal(auth.can('tlr_mod', { member: { roles: { cache: [{ id: ROLE.clerk }] } } }), true);
    assert.equal(auth.can('tlr_mod', { member: { roles: { cache: [{ id: ROLE.grv }] } } }), false);
});

test('"open" lets everyone through, even an interaction with no member', () => {
    for (const { interaction } of everyone()) assert.equal(auth.can('open', interaction), true);
    assert.equal(auth.can('open', {}), true);
});

test('a role variable that is not set denies instead of matching everyone', () => {
    const env = { ...process.env }; delete env.GRV_ROLE_ID;
    const interaction = { member: { roles: { cache: [{ id: undefined }, { id: ROLE.grv }] } }, channel: { id: ELSEWHERE } };
    assert.equal(auth.can('grv', interaction, env), false);
});

test('an unknown policy name throws instead of silently denying', () => {
    assert.throws(() => auth.can('adimn', { member: {} }), /Unknown policy "adimn"/);
    assert.throws(() => auth.getPolicy('nonsense'), /Known policies:/);
});

test('validate() finds nothing wrong with the shipped policies and test environment', () => {
    assert.deepEqual(auth.validate(), []);
});

test('validate() reports unknown roles, unknown channels, bad combine modes and bad ADMIN_CHECK_MODE values', () => {
    const bad = {
        a: { name: 'a', who: ['MADE_UP_ROLE_ID'], where: [], combine: 'role' },
        b: { name: 'b', who: [], where: ['nowhere'], combine: 'channel' },
        c: { name: 'c', who: [], where: [], combine: 'sometimes' },
        d: { name: 'd', who: [], where: ['ctrl'], combine: 'either', modeEnv: 'ADMIN_CHECK_MODE_LEAGUE' },
    };
    const problems = auth.validate(bad, { ADMIN_CHECK_MODE_LEAGUE: 'eithr' });
    assert.equal(problems.length, 4, problems.join('\n'));
    assert.match(problems.join('\n'), /MADE_UP_ROLE_ID/);
    assert.match(problems.join('\n'), /nowhere/);
    assert.match(problems.join('\n'), /sometimes/);
    assert.match(problems.join('\n'), /eithr/);
});

test('every role a policy uses is registered in core/roleVars.js', () => {
    const registered = new Set(ROLE_VARS.map(entry => entry.key));
    for (const policy of Object.values(auth.POLICIES)) {
        for (const key of policy.who) assert.ok(registered.has(key), `${policy.name}: ${key}`);
    }
});

test('policies are frozen so nothing can loosen one at runtime', () => {
    assert.throws(() => { 'use strict'; auth.POLICIES.admin.combine = 'open'; }, TypeError);
    assert.throws(() => { 'use strict'; auth.POLICIES.admin.who.push('GRV_ROLE_ID'); }, TypeError);
    assert.throws(() => { 'use strict'; auth.POLICIES.admin_or_discord_admin.permissions.push('ManageMessages'); }, TypeError);
});

test('policy "adventurer": only the Adventurer role passes (the Admins role does not on its own)', () => {
    const withRole = (id) => ({ member: { roles: { cache: [{ id }] } } });
    const env = { ADVENTURER_ROLE_ID: '200000000000000008' };
    assert.equal(auth.can('adventurer', withRole('200000000000000008'), env), true);
    assert.equal(auth.can('adventurer', withRole(ROLE.admin), env), false);
    assert.equal(auth.can('adventurer', withRole(ROLE.other), env), false);
    assert.equal(auth.can('adventurer', { member: { roles: { cache: [] } } }, env), false);
    // an unset role variable denies everyone (the startup report warns about it)
    assert.equal(auth.can('adventurer', withRole('200000000000000008'), {}), false);
    assert.deepEqual(auth.validate(), []);
});
