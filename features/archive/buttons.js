// ─── Imports ───

const { ChannelType } = require('discord.js');
const { getArchiveCategoryId } = require('../../shared/archive/config');
const { archiveSingleChannel, archiveCategoryChannels } = require('../../shared/archive/channel');
const { postLog, MAX_CHANNELS_PER_CATEGORY } = require('./command'); // postLog writes the audit entry; MAX_CHANNELS_PER_CATEGORY is the Discord per-category channel cap

// ─── Button handlers ───

module.exports = {

    // ─── Prefix handlers ───

    prefix: { // Handlers matched when the button's customId starts with the key

        // Runs the confirmed archive of a channel or category after the user clicks confirm; returns nothing.
        'archive_confirm_': async (interaction) => {
            // The channel/category ID is everything after the prefix
            const targetId = interaction.customId.replace('archive_confirm_', '');
            const guild = interaction.guild;

            // Acknowledge inside Discord's 3-second window, before the slow work, and drop the buttons so they can't be clicked twice
            await interaction.update({ content: '⏳ Archiving…', embeds: [], components: [] });

            // ─── Archive category check ───

            // Re-read the config because it may have changed since the prompt was shown
            const archiveCategoryId = getArchiveCategoryId();
            const archiveCategory = archiveCategoryId ? guild.channels.cache.get(archiveCategoryId) : null;
            if (!archiveCategory || archiveCategory.type !== ChannelType.GuildCategory) {
                await interaction.editReply({ content: '❌ The configured archive category is no longer valid. Run `/archive-config` to fix it. Aborted.' });
                return;
            }

            // ─── Target lookup ───

            // Fetch fresh from the API because the target may have been deleted since the prompt
            let target;
            try {
                target = await guild.channels.fetch(targetId);
            } catch {
                target = null;
            }

            if (!target) {
                await interaction.editReply({ content: '❌ That channel/category no longer exists. Aborted.' });
                return;
            }

            // Skip targets already inside the archive so they aren't moved twice
            if (target.parentId === archiveCategory.id) {
                await interaction.editReply({ content: `❌ **${target.name}** is already archived.` });
                return;
            }

            const isCategory = target.type === ChannelType.GuildCategory; // Decides between the category and single-channel flows

            try {
                if (isCategory) {
                    // ─── Category flow ───

                    const childCount = target.children.cache.size; // Channels that would move
                    const currentArchiveCount = archiveCategory.children.cache.size; // Channels already in the archive

                    if (childCount === 0) {
                        await interaction.editReply({ content: `❌ **${target.name}** has no channels in it — nothing to archive.` });
                        return;
                    }
                    // Check room up front so the move never fails halfway on the cap
                    if (currentArchiveCount + childCount > MAX_CHANNELS_PER_CATEGORY) {
                        await interaction.editReply({ content: `❌ **${archiveCategory.name}** doesn't have room for ${childCount} more channel(s). Aborted, nothing was changed.` });
                        return;
                    }

                    // Save the name now because the category may be deleted after the move
                    const targetName = target.name;
                    const { moved, skipped } = await archiveCategoryChannels(target, archiveCategory); // moved: archived channels; skipped: failures with their channel

                    // Pick the message by outcome: nothing moved, all moved, or a mix
                    let content;
                    if (moved.length === 0) {
                        content = `⚠️ Could not archive any channels in **${targetName}** — all ${skipped.length} channel(s) failed (likely a permissions issue). Category left in place. Check the bot logs for details.`;
                    } else if (skipped.length === 0) {
                        content = `✅ Archived category **${targetName}** — moved ${moved.length} channel(s) into **${archiveCategory.name}** and deleted the empty category.`;
                    } else {
                        const skippedNames = skipped.map(s => s.channel.name).join(', ');
                        content = `⚠️ Partially archived **${targetName}** — moved ${moved.length} channel(s), but ${skipped.length} failed and were left behind (${skippedNames}). The **${targetName}** category was kept since it's not empty. Check the bot logs for why those failed (likely a permissions issue).`;
                    }

                    await interaction.editReply({ content });
                    await postLog(guild, {
                        actor: interaction.user, // Who confirmed the archive
                        targetName, // Saved name, since the category may be gone
                        targetType: 'category', // Label used in the log entry
                        channelCount: moved.length, // Only channels actually moved
                    });
                } else {
                    // ─── Single channel flow ───

                    const currentArchiveCount = archiveCategory.children.cache.size;
                    // Same cap check as the category flow, for one channel
                    if (currentArchiveCount + 1 > MAX_CHANNELS_PER_CATEGORY) {
                        await interaction.editReply({ content: `❌ **${archiveCategory.name}** is at the channel cap. Aborted, nothing was changed.` });
                        return;
                    }

                    await archiveSingleChannel(target, archiveCategory);

                    await interaction.editReply({ content: `✅ Archived **${target.name}** — locked to read-only and moved into **${archiveCategory.name}**.` });
                    await postLog(guild, {
                        actor: interaction.user, // Who confirmed the archive
                        targetName: target.name, // Channel name for the log entry
                        targetType: 'channel', // Label used in the log entry
                        channelCount: 1, // A single channel was archived
                    });
                }
            } catch (err) {
                // Log the full error for admins, show only the message to the user
                console.error('[archive] Failed to archive target:', err);
                await interaction.editReply({ content: `❌ Something went wrong while archiving: ${err.message}` });
            }
        },
    },

    // ─── Exact handlers ───

    exact: { // Handlers matched when the button's customId equals the key

        // Dismisses the confirmation prompt without changing anything; returns nothing.
        'archive_cancel': async (interaction) => {
            await interaction.update({ content: 'Archive cancelled.', embeds: [], components: [] });
        },
    },
};