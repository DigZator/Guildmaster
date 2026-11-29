// ─── Imports ───

const { EmbedBuilder, ChannelType, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { GUILDMASTER_CTRL_CHANNEL_ID } = require('../../data/channels'); // Channel ID where archive audit entries are posted
const { getArchiveCategoryId } = require('../../shared/archive/config'); // Reads the saved archive category ID
const { EPHEMERAL } = require('../../shared/utilities/ephemeral'); // Message flag that makes a reply visible only to the invoker

// ─── Constants ───

const MAX_CHANNELS_PER_CATEGORY = 50; // Discord's hard cap on channels per category (count)

// ─── Audit log ───

// Posts an "archived" entry to the guildmaster channel so admins can see who archived what; returns nothing.
async function postLog(guild, { actor, targetName, targetType, channelCount }) { // actor: user who confirmed; targetName/targetType: what was archived; channelCount: channels moved
    // Logging is optional, so skip quietly when no log channel is configured or found
    if (!GUILDMASTER_CTRL_CHANNEL_ID) return;
    const logChannel = guild.channels.cache.get(GUILDMASTER_CTRL_CHANNEL_ID);
    if (!logChannel) return;

    const embed = new EmbedBuilder()
        .setTitle('📦 Channel Archived')
        .setColor(0x99aab5) // Neutral grey
        .addFields(
            { name: 'Archived by', value: `<@${actor.id}>`, inline: true },
            { name: 'Target', value: `${targetName} (${targetType})`, inline: true },
            { name: 'Channels affected', value: String(channelCount), inline: true }, // Discord field values must be strings
        )
        .setTimestamp();

    // A failed log post must not break an archive that already succeeded, so warn and move on
    try {
        await logChannel.send({ embeds: [embed] });
    } catch (err) {
        console.warn('[archive] Could not post to GUILDMASTER_CTRL_CHANNEL_ID:', err.message);
    }
}

// ─── /archive command ───

// Validates an /archive request and shows the confirm/cancel prompt; returns nothing.
module.exports = async (interaction) => {

    // ─── Archive category check ───

    const ARCHIVE_CATEGORY_ID = getArchiveCategoryId();

    if (!ARCHIVE_CATEGORY_ID) {
        await interaction.reply({ content: '❌ No archive category is configured yet. Run `/archive-config` and pick a category first.', flags: EPHEMERAL });
        return;
    }

    const guild = interaction.guild;
    const archiveCategory = guild.channels.cache.get(ARCHIVE_CATEGORY_ID);

    // The saved ID can go stale if the category was deleted or changed type
    if (!archiveCategory || archiveCategory.type !== ChannelType.GuildCategory) {
        await interaction.reply({ content: '❌ The configured archive category no longer exists or isn\'t a category anymore. Run `/archive-config` to fix it.', flags: EPHEMERAL });
        return;
    }

    // ─── Target checks ───

    const target = interaction.options.getChannel('target', true); // Required option, so this is never null

    // Can't archive the archive category itself.
    if (target.id === archiveCategory.id) {
        await interaction.reply({ content: `❌ That is the configured archive category (**${archiveCategory.name}**) — it can't be archived.`, flags: EPHEMERAL });
        return;
    }

    // target is already inside the archive category.
    if (target.parentId === archiveCategory.id) {
        await interaction.reply({ content: `❌ **${target.name}** is already archived.`, flags: EPHEMERAL });
        return;
    }

    const isCategory = target.type === ChannelType.GuildCategory; // Decides between the category and single-channel flows

    // ─── Capacity checks ───

    // Fail here, before confirm, so the user isn't asked to approve something that can't fit
    if (isCategory) {
        const childCount = target.children.cache.size; // Channels that would move
        const currentArchiveCount = archiveCategory.children.cache.size; // Channels already in the archive

        if (childCount === 0) {
            await interaction.reply({ content: `❌ **${target.name}** has no channels in it — nothing to archive. You can delete the empty category manually if you'd like.`, flags: EPHEMERAL });
            return;
        }

        if (currentArchiveCount + childCount > MAX_CHANNELS_PER_CATEGORY) {
            await interaction.reply({
                content: `❌ Can't archive **${target.name}**: it has ${childCount} channel(s), but **${archiveCategory.name}** already has ${currentArchiveCount}/${MAX_CHANNELS_PER_CATEGORY} channels. Discord caps categories at ${MAX_CHANNELS_PER_CATEGORY} channels.`,
                flags: EPHEMERAL,
            });
            return;
        }
    } else {
        const currentArchiveCount = archiveCategory.children.cache.size;
        if (currentArchiveCount + 1 > MAX_CHANNELS_PER_CATEGORY) {
            await interaction.reply({ content: `❌ Can't archive **${target.name}**: **${archiveCategory.name}** is already at the ${MAX_CHANNELS_PER_CATEGORY}-channel cap.`, flags: EPHEMERAL });
            return;
        }
    }

    // ── Confirmation step ────────────────────────────────────────────────
    const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
            .setCustomId(`archive_confirm_${target.id}`) // Carries the target ID to the confirm handler, which matches on this prefix
            .setLabel(isCategory ? 'Archive category' : 'Archive channel')
            .setStyle(ButtonStyle.Danger), // Red to signal a destructive action
        new ButtonBuilder()
            .setCustomId('archive_cancel') // Matched exactly by the cancel handler
            .setLabel('Cancel')
            .setStyle(ButtonStyle.Secondary),
    );

    // Spell out the consequences, since the category flow also deletes the category
    const description = isCategory
        ? `This will lock every channel in **${target.name}** to read-only, move them into **${archiveCategory.name}**, and delete the now-empty **${target.name}** category.`
        : `This will lock **${target.name}** to read-only (existing viewers keep read access, no one can send messages) and move it into **${archiveCategory.name}**.`;

    const confirmEmbed = new EmbedBuilder()
        .setTitle('⚠️ Confirm archive')
        .setDescription(description)
        .setColor(0xed4245); // Red, matches the danger button

    // Ephemeral so only the invoker sees and can click the prompt
    await interaction.reply({
        embeds: [confirmEmbed],
        components: [confirmRow],
        flags: EPHEMERAL,
    });
};

// ─── Exports ───

// Shared with the button handlers, which log archives and re-check the cap
module.exports.postLog = postLog;
module.exports.MAX_CHANNELS_PER_CATEGORY = MAX_CHANNELS_PER_CATEGORY;