// ─── Imports ───

const { ChannelType, EmbedBuilder } = require('discord.js');
const { setArchiveCategoryId, getArchiveCategoryId } = require('../../shared/archive/config'); // Save and read the archive category ID
const { EPHEMERAL } = require('../../shared/utilities/ephemeral'); // Message flag that makes a reply visible only to the invoker

// ─── /archive-config command ───

// Saves the chosen category as the archive destination and confirms it to the invoker; returns nothing.
module.exports = async (interaction) => {

    const category = interaction.options.getChannel('category', true); // Required option, so this is never null

    // The command definition already limits the picker to categories, but re-check in case that filter is bypassed
    if (category.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: '❌ That has to be a category, not a channel.', flags: EPHEMERAL });
        return;
    }

    // Read the old ID before overwriting it, so the reply can show what was replaced
    const previousId = getArchiveCategoryId();
    setArchiveCategoryId(category.id);

    const embed = new EmbedBuilder()
        .setTitle('📦 Archive category configured')
        .setDescription(`\`/archive\` will now move archived channels into **${category.name}**.`)
        .addFields({ name: 'Category ID', value: category.id })
        .setColor(0x57f287); // Green for success

    // Only show the previous ID when it actually changed
    if (previousId && previousId !== category.id) {
        embed.addFields({ name: 'Previous category ID', value: previousId });
    }

    // Ephemeral so the config details stay with the invoker
    await interaction.reply({ embeds: [embed], flags: EPHEMERAL });
};