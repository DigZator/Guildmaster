const { peekCachedGames } = require('../../shared/data-access/cache');
const { canSeeUnreleased } = require('./listGamesHelper');

const MAX_NAME = 100;   // Discord's limit for a choice name

async function gameAutocomplete(interaction) {
    const focusedValue = interaction.options.getFocused().toLowerCase();
    const isAdmin = canSeeUnreleased(interaction);
    const allGames = peekCachedGames();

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
