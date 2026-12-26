const { ownCharacters, charactersNamed } = require('../suggestions');
const { prefixFirst } = require('../../../shared/utilities/rank');

const nameOf = (c) => c.properties['Character Name']?.title?.[0]?.plain_text ?? '';

async function characterOwnAutocomplete(interaction) {
	const focused = interaction.options.getFocused().toLowerCase();

	const characters = await ownCharacters(interaction.user.id);
	const matches = characters.filter(c => nameOf(c).toLowerCase().includes(focused));

	const choices = prefixFirst(matches, focused, nameOf)
		.slice(0, 25)
		.map(c => ({
			name: `${c.properties['Character Name']?.title?.[0]?.plain_text ?? 'Unknown'} (${c.properties['Status']?.select?.name ?? 'Unknown'})`,
			value: c.id,
		}));

	await interaction.respond(choices);
}

async function characterLogAutocomplete(interaction) {
	const targetUser = interaction.options.getUser('player');
	const focused     = interaction.options.getFocused().toLowerCase();

	const characters = targetUser
		? (await ownCharacters(targetUser.id)).filter(c => nameOf(c).toLowerCase().includes(focused))
		: await charactersNamed(focused);

	const choices = prefixFirst(characters, focused, nameOf)
		.slice(0, 25)
		.map(c => ({
			name: `${c.properties['Character Name']?.title?.[0]?.plain_text ?? 'Unknown'} (${c.properties['Status']?.select?.name ?? 'Unknown'})`,
			value: c.id,
		}));

	await interaction.respond(choices);
}

module.exports = {
    characterOwnAutocomplete,
    characterLogAutocomplete,
};
