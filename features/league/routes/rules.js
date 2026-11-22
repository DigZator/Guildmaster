// Who may use the player side of the league (plan item 14). League Players, or the Admins role; the bot gives a new player the
// League Players role when their character has been created. Creating a character is for Adventurers, because someone
// who has no character yet cannot be a League Player. The DM dashboard (quests.js) keeps its own check inside its handlers.
const { route, routes } = require('../../../core/manifest');

const LEAGUE_PLAYER_DENIED = '❌ This is for League Players. Use `/league create` to make a character and join the league, or ask an admin if you already have one.';
const ADVENTURER_DENIED = '❌ You need the Adventurer role to create a league character.';

const playerRoutes = (table) => routes('league_player', table, { denied: LEAGUE_PLAYER_DENIED });
const playerRoute = (handler, options = {}) => route('league_player', handler, { denied: LEAGUE_PLAYER_DENIED, ...options });
const creatorRoute = (handler) => route('adventurer', handler, { denied: ADVENTURER_DENIED });

module.exports = { LEAGUE_PLAYER_DENIED, ADVENTURER_DENIED, playerRoutes, playerRoute, creatorRoute };
