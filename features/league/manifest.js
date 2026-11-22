// The routes of /league, /leagueadmin, /leaguedm and the league buttons, modals and selects. Each area keeps its own
// routes in ./routes/<area>.js; the lists below put them together in the order the old single manifest had them, because
// the order of the keys decides which prefix route wins.
const { league } = require('./command');
const { leagueAdmin, leagueDM } = require('./grants');
const { leagueAutocomplete } = require('./autocomplete');
const shop = require('./routes/shop');
const downtime = require('./routes/downtime');
const starterItems = require('./routes/starterItems');
const dashboard = require('./routes/dashboard');
const inventory = require('./routes/inventory');
const leaderboard = require('./routes/leaderboard');
const character = require('./routes/character');
const quests = require('./routes/quests');
const { LEAGUE_PLAYER_DENIED, ADVENTURER_DENIED } = require('./routes/rules');

const LEAGUE_ADMIN_DENIED = '❌ You must be an admin or use this in the league admin channel.';
// One handler answers all three commands; each command gets the entry that matches its own rule (POST_REFACTOR.md, issue 1).
const autocompleteFor = (policy) => [{ name: 'league / leagueadmin / leaguedm', policy, handle: leagueAutocomplete }];

module.exports = {
    name: 'league',
    init,   // see the bottom of this file
    commands: [
        // Player commands (plan item 14): League Players or the Admins role, enforced by the router. Creating a character is for
        // Adventurers (the bot gives a new player the League Players role once the character exists). Whether a command also
        // needs an active character is still checked inside each handler, as before.
        {
            name: 'league', policy: 'league_player', denied: LEAGUE_PLAYER_DENIED, handler: league, autocomplete: autocompleteFor('league_player'),
            subcommands: { create: { policy: 'adventurer', denied: ADVENTURER_DENIED } },
        },
        // Everything under /leagueadmin, enforced by the router: admin role OR the league-admin / control channel
        // (the old quirk, kept on purpose). Every subcommand used to check this at the top of its handler.
        { name: 'leagueadmin', policy: 'league_legacy', denied: LEAGUE_ADMIN_DENIED, handler: leagueAdmin, autocomplete: autocompleteFor('league_legacy') },
        { name: 'leaguedm', policy: 'open', gate: 'own: DM role', handler: leagueDM, autocomplete: autocompleteFor('dm') },
    ],
    buttons: {
        exact: {
            ...shop.buttons.exact,
            ...downtime.buttons.exact,
            ...starterItems.buttons.exact,
            ...dashboard.buttons.exact,
        },
        prefix: {
            ...inventory.buttons.prefix,
            ...shop.buttons.prefix,
            ...starterItems.buttons.prefix,
            ...leaderboard.buttons.prefix,
            ...character.buttons.prefix,
            ...quests.buttons.prefix,
        },
    },
    modals: {
        exact: { ...character.modals.exact },
        prefix: {
            ...dashboard.modals.prefix,
            ...quests.modals.prefix,
        },
    },
    selects: {
        exact: {
            ...shop.selects.exact,
            ...starterItems.selects.exact,
            ...dashboard.selects.exact,
        },
        prefix: { ...quests.selects.prefix },
    },
    userSelects: {
        prefix: { ...quests.userSelects.prefix },
    },
};

// Starts what this feature runs by itself (listeners, schedulers, watchers). core/boot.js calls it once when the bot starts;
// the modules load only then, so loading the manifest (tests, deploy tooling) starts nothing.
function init(client) {
    require('./shop/restockScheduler').init(client);
}
