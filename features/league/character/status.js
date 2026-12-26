const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getActiveCharacter, getPageById } = require('../notion');
const { EPHEMERAL } = require('../../../shared/utilities/ephemeral');

async function changeCharacterStatus(interaction) {
	const characterId = interaction.options.getString('character');
	const newStatus   = interaction.options.getString('new_status');

	await interaction.deferReply({ flags: EPHEMERAL });

	let character;
	try {
		character = await getPageById(characterId);
	} catch (err) {
		console.error('[league character status] Notion error fetching character:', err);
		return interaction.editReply({ content: '❌ Could not reach the database. Please try again.' });
	}

	const ownerDiscordId = character?.properties?.['Discord ID']?.rich_text?.[0]?.plain_text ?? null;
	if (!character || ownerDiscordId !== interaction.user.id) {
		return interaction.editReply({ content: '❌ That character was not found among your own characters.' });
	}

	const characterName  = character.properties['Character Name']?.title?.[0]?.plain_text ?? 'Unknown';
	const currentStatus  = character.properties['Status']?.select?.name ?? 'Unknown';

	if (currentStatus === newStatus) {
		return interaction.editReply({ content: `**${characterName}** is already **${newStatus}**.` });
	}

	let warningLine = '';
	if (newStatus === 'Active') {
		let currentlyActive;
		try {
			currentlyActive = await getActiveCharacter(interaction.user.id);
		} catch (err) {
			console.error('[league character status] Notion error checking active character:', err);
			return interaction.editReply({ content: '❌ Could not reach the database. Please try again.' });
		}
		if (currentlyActive && currentlyActive.id !== character.id) {
			const otherName = currentlyActive.properties['Character Name']?.title?.[0]?.plain_text ?? 'your other character';
			warningLine = `\n\nSince you can only have one active character, **${otherName}** will be moved to **Passive**.`;
		}
	}

	const embed = new EmbedBuilder()
		.setColor(0x5865f2)
		.setTitle('Confirm Status Change')
		.setDescription(`**${characterName}**: \`${currentStatus}\` → \`${newStatus}\`${warningLine}`);

	const row = new ActionRowBuilder().addComponents(
		new ButtonBuilder()
			.setCustomId(`charstatus_confirm:${character.id}:${newStatus}`)
			.setLabel('Confirm')
			.setStyle(ButtonStyle.Danger),
		new ButtonBuilder()
			.setCustomId(`charstatus_cancel:${character.id}`)
			.setLabel('Cancel')
			.setStyle(ButtonStyle.Secondary),
	);

	return interaction.editReply({ embeds: [embed], components: [row] });
}

module.exports = {
    changeCharacterStatus,
};
