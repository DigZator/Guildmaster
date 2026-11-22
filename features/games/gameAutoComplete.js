const { getCachedGames } = require('../../shared/data-access/cache');
const { canSeeUnreleased } = require('./listGamesHelper');

const MAX_NAME = 100;   // Discord's limit for a choice name

// The game picker of /game_info and of the admin game commands. It offers each person what /list_games shows them:
// everyone sees the released games; the Admins role also sees the unreleased ones, marked [HIDDEN] as in /list_games.
// (The admin commands refuse everyone else before this runs; see the manifest.)
async function gameAutocomplete(interaction) {
    const focusedValue = interaction.options.getFocused().toLowerCase();
    const isAdmin = canSeeUnreleased(interaction);
    const allGames = await getCachedGames();

    const filtered = allGames
        .filter(g => isAdmin || g.show)
        .sort((a,b) => b.createdTime - a.createdTime)
        .filter(g => g.title.toLowerCase().includes(focusedValue))
        .slice(0, 25)
        .map(g => {
            const marker = isAdmin && !g.show ? ' [HIDDEN]' : '';
            const base = `${g.title.trim()} (${g.type} | ${g.format})`;
            return { name: base.slice(0, MAX_NAME - marker.length) + marker, value: g.uid };
        });

    await interaction.respond(filtered);
}

module.exports = { gameAutocomplete };
