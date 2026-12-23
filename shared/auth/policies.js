// Named access policies. Each one answers two independent questions:
//   who        - which roles (e.g. 'ADMINS_ROLE_ID'); any one of them is enough
//   where      - which channels (by key, defined in shared/auth/channels.js)
//   combine    - how the two combine: 'role' (roles only), 'channel', 'either', 
//                'both', or 'open' 

// Thread counts as its parent channel

// `modeEnv` marks the one policy whose combine mode can be overridden from 
// .env today (ADMIN_CHECK_MODE_LEAGUE).

const COMBINE_MODES = Object.freeze(['role', 'channel', 'either', 'both']);

const definitions = {
    // Open to anyone, anywhere
    open: { who: [], where: [], combine: 'open' },

    // Admins role only
    admin: { who: ['ADMINS_ROLE_ID'], where: [], combine: 'role', legacy: 'botAdmin' },

    // Admins role AND the control channel
    admin_ctrl: { who: ['ADMINS_ROLE_ID'], where: ['ctrl'], combine: 'both', legacy: 'botChannelAdmin' },

    // Admins role OR the league-admin channel OR the control channel
    league_legacy: { who: ['ADMINS_ROLE_ID'], where: ['league_admin', 'ctrl'], combine: 'either', modeEnv: 'ADMIN_CHECK_MODE_LEAGUE', legacy: 'league' },

    // Grievance role only
    grv: { who: ['GRV_ROLE_ID'], where: [], combine: 'role', legacy: 'grv' },
    // CMD role only
    cmd: { who: ['CMD_ROLE_ID'], where: [], combine: 'role', legacy: 'cmd' },

    // The Admins role in any channel, OR anyone Discord lets administer the server, from any channel
    admin_or_discord_admin: { who: ['ADMINS_ROLE_ID'], where: [], combine: 'role', permissions: ['Administrator'] },

    // The Admins role in the control channel, OR anyone Discord lets administer the server, from any channel
    admin_ctrl_or_discord_admin: { who: ['ADMINS_ROLE_ID'], where: ['ctrl'], combine: 'both', permissions: ['Administrator'] },

    // Anyone who has the Adventurer Role (granted upon verification)
    adventurer: { who: ['ADVENTURER_ROLE_ID'], where: [], combine: 'role' },

    // Anyone who has the League Player Role (granted upon character creation) or admin role
    league_player: { who: ['LEAGUE_PLAYERS_ROLE_ID', 'ADMINS_ROLE_ID'], where: [], combine: 'role' },

    // Anyone who has the DM Role
    dm: { who: ['DM_ROLE_ID'], where: [], combine: 'role' },

    // The Long Rest moderators: Admins or Clerk of Mortal Affairs
    tlr_mod: { who: ['ADMINS_ROLE_ID', 'CLERK_OF_MORTAL_AFFAIRS_ROLE_ID'], where: [], combine: 'role' },
};

// Freeze the policies so they can't be modified at runtime.
const POLICIES = Object.freeze(Object.fromEntries(
    Object.entries(definitions).map(([name, def]) => [name, Object.freeze({ legacy: null, modeEnv: null, name, ...def, who: Object.freeze([...def.who]), where: Object.freeze([...def.where]), permissions: Object.freeze([...(def.permissions ?? [])]) })]),
));

module.exports = { POLICIES, COMBINE_MODES };
