// Named access policies. Each one answers two independent questions:
//   who   - which roles (by the role variable's name, e.g. 'ADMINS_ROLE_ID'); any one of them is enough
//   where - which channels (by key, see CHANNEL_ENV in channels.js); a thread counts as its parent channel
// and says how the two combine: 'role' (roles only), 'channel' (channels only), 'either', 'both'.
// 'open' lets everyone through.
//
// The policies encode the behavior of the old helpers only. `legacy` names the type of the old isAdminChannel check each policy
// reproduces (that module is retired; tests/helpers/legacy/isAdminChannel.js keeps it so a test can prove the two agree). Rules that are meant to change later (refactor plan, section 6)
// are not here yet: they arrive as separate changes, each as its own policy or route declaration.
//
// `modeEnv` marks the two policies whose combine mode can be overridden from .env today
// (ADMIN_CHECK_MODE_BOT / ADMIN_CHECK_MODE_LEAGUE). That override stays until the legacy policies go away.

const COMBINE_MODES = Object.freeze(['role', 'channel', 'either', 'both']);

const definitions = {
    open: { who: [], where: [], combine: 'open' },

    // Admins role only (isAdminChannel "botAdmin").
    admin: { who: ['ADMINS_ROLE_ID'], where: [], combine: 'role', legacy: 'botAdmin' },

    // Admins role AND the control channel (isAdminChannel "botChannelAdmin").
    admin_ctrl: { who: ['ADMINS_ROLE_ID'], where: ['ctrl'], combine: 'both', legacy: 'botChannelAdmin' },

    // Admins role OR the control channel (isAdminChannel "bot", also the default type). Kept so the quirk
    // that a channel alone grants access is visible in exactly one place.
    bot_legacy: { who: ['ADMINS_ROLE_ID'], where: ['ctrl'], combine: 'either', modeEnv: 'ADMIN_CHECK_MODE_BOT', legacy: 'bot' },

    // Admins role OR the league-admin channel OR the control channel (isAdminChannel "league").
    league_legacy: { who: ['ADMINS_ROLE_ID'], where: ['league_admin', 'ctrl'], combine: 'either', modeEnv: 'ADMIN_CHECK_MODE_LEAGUE', legacy: 'league' },

    hr: { who: ['HR_ROLE_ID'], where: [], combine: 'role', legacy: 'hr' },
    cmd: { who: ['CMD_ROLE_ID'], where: [], combine: 'role', legacy: 'cmd' },

    // The Admins role, or anyone Discord itself lets administer the server (the Administrator permission).
    // This is what /verification has always allowed (the old verification admin helper, now deleted). `permissions` is the only
    // policy field that grants access whatever `combine` says, so it is declared on exactly the policies that mean it.
    admin_or_discord_admin: { who: ['ADMINS_ROLE_ID'], where: [], combine: 'role', permissions: ['Administrator'] },

    // The Admins role in the control channel, OR anyone Discord lets administer the server, from any channel
    // (plan item 11, /verification: the Administrator permission has always passed it anywhere). Built from the same
    // two fields as the two policies above it: `permissions` grants access whatever `combine` says.
    admin_ctrl_or_discord_admin: { who: ['ADMINS_ROLE_ID'], where: ['ctrl'], combine: 'both', permissions: ['Administrator'] },

    // Anyone holding the Adventurer role (the role every current player has). Used by routes that are for players only
    // (plan item 12: /the_long_rest add). The Admins role does not satisfy it on its own.
    adventurer: { who: ['ADVENTURER_ROLE_ID'], where: [], combine: 'role' },

    // The player side of the league (plan item 14): League Players, or the Admins role (the bot grants League Players when a
    // character is created; admins pass so they never need the role just to look after the league).
    league_player: { who: ['LEAGUE_PLAYERS_ROLE_ID', 'ADMINS_ROLE_ID'], where: [], combine: 'role' },

    // Anyone holding the DM role (what every /leaguedm handler checks inside itself today). Used by the /leaguedm
    // autocomplete (POST_REFACTOR.md, issue 1); the Admins role does not satisfy it, exactly as in the handlers.
    dm: { who: ['DM_ROLE_ID'], where: [], combine: 'role' },

    // The Long Rest moderators: Admins or Clerk of Mortal Affairs (the old isTlrMod helper, now deleted).
    tlr_mod: { who: ['ADMINS_ROLE_ID', 'CLERK_OF_MORTAL_AFFAIRS_ROLE_ID'], where: [], combine: 'role' },
};

const POLICIES = Object.freeze(Object.fromEntries(
    Object.entries(definitions).map(([name, def]) => [name, Object.freeze({ legacy: null, modeEnv: null, name, ...def, who: Object.freeze([...def.who]), where: Object.freeze([...def.where]), permissions: Object.freeze([...(def.permissions ?? [])]) })]),
));

module.exports = { POLICIES, COMBINE_MODES };
