const { EmbedBuilder } = require('discord.js');
const {
    getActiveCharacter,
    adjustCharacterNumber,
    createInventoryItem,
    setDowntimeStatus,
    createDowntimeProgress,
} = require('../../notion');
const leagueNotion = require('../../notion');
const { applyMilestones } = require('../../milestones');
const { getById, removeById, updateById } = require('../../pendingActions');
const { applyReportLines } = require('../../quests/reportAppliers');
const { failedLinesFields } = require('./failedLines');
const { buildByCharacterEmbed } = require('../../quests/reportEmbed');
const questDrafts = require('../../quests/drafts');
const { approveQuestLink, approveQuestComplete, approveQuestCancel } = require('../../quests/command');
const { getBlueprint, nextDtaId, getBlueprintById, resolveCostFromUID, applyDowntimeOutput } = require('../../downtime/engine');
const { sendAdminLog } = require('../../adminLog');
const { EPHEMERAL } = require('../../../../shared/utilities/ephemeral');
const { tryAcquire, release } = require('../../../../shared/utilities/interactionLock');
const { track } = require('../../../../shared/health/shutdown');
const { isSafeToRetry } = require('../../../../shared/notion/retryPolicy');

async function applyOnce(entry, write) {
    updateById(entry.id, a => { a.applying = new Date().toISOString(); });
    try {
        return await write();
    } catch (err) {
        if (!err.partlyApplied && isSafeToRetry(err)) updateById(entry.id, a => { delete a.applying; });
        throw err;
    }
}

// ─── /leagueadmin approve ─────────────────────────────────────────────────────
async function handleApprove(interaction, client) {
    const ids = interaction.options.getString('id').split(',').map(s => s.trim()).filter(Boolean);
    await interaction.deferReply({ flags: EPHEMERAL });

    const results = [];

    for (const id of ids) {
        if (!tryAcquire(`approval:${id}`)) {
            results.push(`⏳ \`${id}\` — someone else is handling this right now.`);
            continue;
        }
        try {
            const entry = getById(id);
            if (!entry) {
                results.push(`❌ \`${id}\` — not found.`);
                continue;
            }

            if (entry.applying) {
                updateById(id, a => { delete a.applying; });
                results.push(`⚠️ \`${id}\` — an earlier approval stopped partway, so it may already be applied. Check Notion, then approve again to apply it, or \`/leagueadmin clear\` it.`);
                continue;
            }

            if (entry.type === 'reputation') {
	            await applyOnce(entry, () => adjustCharacterNumber(entry.target.characterPageId, 'Reputation Points', entry.payload.amount));
	            removeById(id);
	            try {
	                await sendAdminLog(interaction.guild, new EmbedBuilder()
	                    .setColor(0x57f287)
	                    .setTitle('✅ Reputation Grant Approved')
	                    .addFields(
	                        { name: 'Quest',        value: entry.quest ? `${entry.quest.questName} (\`${entry.quest.questId}\`)` : 'N/A', inline: false },
	                        { name: 'Character',    value: entry.target.characterName,     inline: true },
	                        { name: 'Player',       value: `<@${entry.target.discordId}>`, inline: true },
	                        { name: 'Approved By',  value: `<@${interaction.user.id}>`,    inline: true },
	                        { name: 'Requested By', value: `<@${entry.dm.discordId}>`,     inline: true },
	                        { name: 'Amount',       value: `+${entry.payload.amount}`,     inline: true },
	                        { name: 'Action ID',    value: `\`${entry.id}\``,             inline: false },
	                    )
	                    .setTimestamp()
	                );
	            } catch (logErr) {
	                console.warn(`[leagueadmin approve] Reputation applied for ${id} but admin log failed:`, logErr.message);
	            }
	            results.push(`✅ \`${id}\` — **${entry.target.characterName}** (reputation) approved.`);
	            continue;
	        }

            if (entry.type === 'gold') {
	            await applyOnce(entry, async () => {
                    await adjustCharacterNumber(entry.target.characterPageId, 'Gold', entry.payload.amount);
                    if (!entry.quest?.questPageId) return;
                    try {
                        await adjustCharacterNumber(entry.quest.questPageId, 'Gold Awarded', entry.payload.amount);
                    } catch (err) {
                        throw Object.assign(err, { partlyApplied: true });
                    }
                });
	            removeById(id);
	            try {
	                await sendAdminLog(interaction.guild, new EmbedBuilder()
	                    .setColor(0x57f287)
	                    .setTitle('✅ Gold Grant Approved')
	                    .addFields(
	                        { name: 'Quest',        value: entry.quest ? `${entry.quest.questName} (\`${entry.quest.questId}\`)` : 'N/A', inline: false },
	                        { name: 'Character',    value: entry.target.characterName,     inline: true },
	                        { name: 'Player',       value: `<@${entry.target.discordId}>`, inline: true },
	                        { name: 'Approved By',  value: `<@${interaction.user.id}>`,    inline: true },
	                        { name: 'Requested By', value: `<@${entry.dm.discordId}>`,     inline: true },
	                        { name: 'Amount',       value: `+${entry.payload.amount} gp`,  inline: true },
	                        { name: 'Action ID',    value: `\`${entry.id}\``,             inline: false },
	                    )
	                    .setTimestamp()
	                );
	            } catch (logErr) {
	                console.warn(`[leagueadmin approve] Gold applied for ${id} but admin log failed:`, logErr.message);
	            }
	            results.push(`✅ \`${id}\` — **${entry.target.characterName}** (gold) approved.`);
	            continue;
	        }

            if (entry.type === 'milestone') {
                const character = await getActiveCharacter(entry.target.discordId);
                if (!character) {
                    results.push(`❌ \`${id}\` — **${entry.target.characterName}** no longer has an active character, skipped.`);
                    continue;
                }

                // several writes: any failure partway leaves the mark in place
                const result = await applyOnce(entry, () => applyMilestones(client, interaction.guild, character, entry.target.characterName, entry.payload.amount)
                    .catch(err => { throw Object.assign(err, { partlyApplied: true }); }));
                removeById(id);
                const { currentLevel, newLevel, milestonesConsumed, milestonesRemaining, levelUps } = result;

                const embedFields = [
                    { name: 'Quest',                value: entry.quest ? `${entry.quest.questName} (\`${entry.quest.questId}\`)` : 'N/A', inline: false },
                    { name: 'Character',            value: entry.target.characterName,     inline: true },
                    { name: 'Player',               value: `<@${entry.target.discordId}>`, inline: true },
                    { name: 'Approved By',          value: `<@${interaction.user.id}>`,    inline: true },
                    { name: 'Requested By',         value: `<@${entry.dm.discordId}>`,     inline: true },
                    { name: 'Milestones Granted',   value: `+${entry.payload.amount}`,     inline: true },
                    { name: 'Milestones Consumed',  value: `${milestonesConsumed}`,        inline: true },
                    { name: 'Milestones Remaining', value: `${milestonesRemaining}`,       inline: true },
                ];
                if (levelUps > 0) {
                    embedFields.push({ name: 'Level', value: `${currentLevel} → ${newLevel}`, inline: true });
                }

                try {
                    await sendAdminLog(interaction.guild, new EmbedBuilder()
                        .setColor(0x57f287)
                        .setTitle('✅ Milestone Grant Approved')
                        .addFields(...embedFields)
                        .setTimestamp()
                    );
                } catch (logErr) {
                    console.warn(`[leagueadmin approve] Milestone applied for ${id} but admin log failed:`, logErr.message);
                }
                results.push(`✅ \`${id}\` — **${entry.target.characterName}** (milestone) approved.${levelUps > 0 ? ` Levelled up to **Level ${newLevel}**!` : ''}`);
                continue;
            }

            if (entry.type === 'item') {
	            const { itemName, type, subtype, rarity, itemValue, source, notes } = entry.payload;
	            const page = await applyOnce(entry, () => createInventoryItem({
	                itemName, type, subtype, rarity, itemValue, source, notes,
	                characterPageId: entry.target.characterPageId,
	                sourceQuestId: entry.quest?.questPageId ?? null,
	                status: 'Owned',
	            }));
	            removeById(id);
	            try {
	                await sendAdminLog(interaction.guild, new EmbedBuilder()
	                    .setColor(0x57f287)
	                    .setTitle('✅ Item Grant Approved')
	                    .addFields(
	                        { name: 'Quest',        value: entry.quest ? `${entry.quest.questName} (\`${entry.quest.questId}\`)` : 'N/A', inline: false },
	                        { name: 'Item',         value: itemName,                           inline: true },
	                        { name: 'Rarity',       value: rarity,                             inline: true },
	                        { name: 'Character',    value: entry.target.characterName,         inline: true },
	                        { name: 'Player',       value: `<@${entry.target.discordId}>`,     inline: true },
	                        { name: 'Approved By',  value: `<@${interaction.user.id}>`,        inline: true },
	                        { name: 'Requested By', value: `<@${entry.dm.discordId}>`,         inline: true },
	                        { name: 'Notion ID',    value: `\`${page.id}\``,                  inline: false },
	                    )
	                    .setTimestamp()
	                );
	            } catch (logErr) {
	                console.warn(`[leagueadmin approve] Item created for ${id} but admin log failed:`, logErr.message);
	            }
	            results.push(`✅ \`${id}\` — **${entry.target.characterName}** (item) approved.`);
	            continue;
	        }

            
            if (entry.type === 'quest-link') {
                const { questId } = await applyOnce(entry, () => approveQuestLink(entry, interaction));
                results.push(`✅ \`${id}\` — **${entry.payload.adventureName}** linked. Quest ID: \`${questId}\``);
                removeById(id);
                continue;
            }
            
            if (entry.type === 'quest-complete') {
                const summary = await applyReportLines(entry, { client, guild: interaction.guild, save: () => updateById(id, () => entry) });
                updateById(id, () => entry);

                if (summary.allResolved) {
                    const appliedLines = entry.payload.lines.filter(l => l.applyStatus === 'applied');
                    const appliedLinesText = appliedLines.length > 0
                        ? appliedLines.map(l => `**${l.characterName}** — ${l.type}: ${l.applyResult}`).join('\n')
                        : 'None';

                    await applyOnce(entry, () => approveQuestComplete(entry, interaction, { appliedLinesText }));
                    removeById(id);
                    results.push(`✅ \`${id}\` — **${entry.quest.questName}** completed, ${appliedLines.length} reward line(s) applied.`);
                } else {
                    entry.status = 'partially_failed';
                    updateById(id, () => entry);

                    await sendAdminLog(interaction.guild, new EmbedBuilder()
                        .setColor(0xe67e22)
                        .setTitle(`⚠️ Manual Attention Needed — Quest Completion ${entry.quest?.questId ?? ''}`)
                        .setDescription('The quest has **not** been marked Completed yet — fix the failed line(s) below and re-approve to finish closing it out.')
                        .addFields(
                            { name: 'Requested By', value: `<@${entry.dm.discordId}>`, inline: true },
                            { name: 'Action ID',    value: `\`${entry.id}\``,          inline: true },
                            { name: 'Applied',      value: `${summary.applied.length}`, inline: true },
                            ...failedLinesFields(summary.failed),
                        )
                        .setTimestamp()
                    );

                    try {
                        const dmUser = await interaction.client.users.fetch(entry.dm.discordId);
                        await dmUser.send({ content: `Your completion for \`${entry.quest?.questId}\` hit an error on one or more reward lines — the quest hasn't been closed yet. Admins have been notified and are looking into it.` });
                    } catch (err) {
                        console.warn(`[leagueadmin approve] Failed to DM ${entry.dm.discordId} about partial failure:`, err.message);
                    }

                    results.push(`⚠️ \`${id}\` — quest completion partially applied (${summary.applied.length} ok, ${summary.failed.length} failed). Quest NOT marked completed — left pending for manual fix + re-approve.`);
                }
                continue;
            }

            if (entry.type === 'quest-cancel') {
                await applyOnce(entry, () => approveQuestCancel(entry, interaction));
                results.push(`✅ \`${id}\` — **${entry.quest.questName}** cancelled.`);
                removeById(id);
                continue;
            }

            if (entry.type === 'quest-report') {
                const summary = await applyReportLines(entry, { client, guild: interaction.guild, save: () => updateById(id, () => entry) });
                updateById(id, () => entry);

                const skippedNote = summary.skipped.length > 0
                    ? ` (${summary.skipped.length} admin-rejected line(s) left out)`
                    : '';

                if (summary.allResolved) {
                    if (entry.quest?.questId) questDrafts.deleteDraft(entry.quest.questId);
                    removeById(id);

                    const appliedLines = entry.payload.lines.filter(l => l.applyStatus === 'applied');
                    await sendAdminLog(interaction.guild, buildByCharacterEmbed(
                        { ...entry.payload, lines: appliedLines, questId: entry.quest?.questId, questName: entry.quest?.questName, status: 'approved' },
                        [...new Map(appliedLines.map(l => [l.characterPageId, { characterPageId: l.characterPageId, characterName: l.characterName }])).values()],
                    ).setTitle(`✅ Quest Report Approved — ${entry.quest?.questName ?? ''} (\`${entry.quest?.questId ?? '?'}\`)${skippedNote}`));

                    results.push(`✅ \`${id}\` — quest report for **${entry.quest?.questName ?? entry.quest?.questId}** approved${skippedNote}.`);
                } else {
                    entry.status = 'partially_failed';
                    updateById(id, () => entry);

                    await sendAdminLog(interaction.guild, new EmbedBuilder()
                        .setColor(0xe67e22)
                        .setTitle(`⚠️ Manual Attention Needed — Quest Report ${entry.quest?.questId ?? ''}`)
                        .addFields(
                            { name: 'Requested By', value: `<@${entry.dm.discordId}>`, inline: true },
                            { name: 'Action ID',    value: `\`${entry.id}\``,          inline: true },
                            { name: 'Applied',      value: `${summary.applied.length}`, inline: true },
                            ...failedLinesFields(summary.failed),
                        )
                        .setTimestamp()
                    );

                    try {
                        const dmUser = await interaction.client.users.fetch(entry.dm.discordId);
                        await dmUser.send({ content: `Your report for \`${entry.quest?.questId}\` was approved — most rewards were granted, but one or more items hit an error. Admins have been notified and are looking into it.` });
                    } catch (err) {
                        console.warn(`[leagueadmin approve] Failed to DM ${entry.dm.discordId} about partial failure:`, err.message);
                    }

                    results.push(`⚠️ \`${id}\` — quest report partially applied (${summary.applied.length} ok, ${summary.failed.length} failed)${skippedNote}. Left pending for manual fix + re-approve.`);
                }
                continue;
            }

            if (entry.type === 'downtime-start') {
                const { uid, quantity } = entry.payload;
                const resolved = getBlueprintById(uid);
                if (!resolved) {
                    results.push(`❌ \`${id}\` — refers to a UID (\`${uid}\`) that no longer exists. Not approved — consider rejecting it instead.`);
                    continue;
                }
                const { key, blueprint } = resolved;
                const cost = resolveCostFromUID(uid, quantity ?? 1);
                if (!cost) {
                    results.push(`❌ \`${id}\` — could not resolve a valid cost for **${blueprint.name}** (UID \`${uid}\`). Not approved.`);
                    continue;
                }

                const dtaId = nextDtaId();
                try {
                    await applyOnce(entry, () => createDowntimeProgress({
                        dtaId, activityId: key, activityName: blueprint.name, characterPageId: entry.target.characterPageId,
                        activityType: blueprint.category, daysRequired: cost.daysRequired,
                        daysInvested: 0, goldRequired: cost.gpTotal, goldInvested: 0, paramValue: cost.tierValue,
                        quantity: quantity ?? 1, spellName: entry.payload.spellName ?? null, itemChoice: entry.payload.itemChoice ?? null,
                    }));
                } catch (err) {
                    console.error(`[leagueadmin approve] Notion error creating downtime progress for ${id}:`, err);
                    results.push(`❌ \`${id}\` — failed to create the downtime activity. Please try again.`);
                    continue;
                }

                removeById(id);
                await sendAdminLog(interaction.guild, new EmbedBuilder()
                    .setColor(0x57f287)
                    .setTitle('✅ Downtime Start Approved')
                    .addFields(
                        { name: 'Action ID',  value: `\`${id}\``, inline: true },
                        { name: 'DTA ID',     value: `\`${dtaId}\``, inline: true },
                        { name: 'Activity',   value: blueprint.name, inline: true },
                        { name: 'Character',  value: entry.target.characterName, inline: true },
                        { name: 'Player',     value: `<@${entry.dm.discordId}>`, inline: true },
                        { name: 'Approved By',value: `<@${interaction.user.id}>`, inline: true },
                    )
                    .setTimestamp()
                );
                results.push(`✅ \`${id}\` — **${blueprint.name}** approved and started as \`${dtaId}\`.`);
                continue;
            }

            if (entry.type === 'downtime-completion') {
                const { dtaId, notionPageId, activityId, activityName, tierValue, quantity, spellName, itemChoice } = entry.payload;

                await setDowntimeStatus(notionPageId, 'Completed');

                let outputResult = null;
                const blueprint = activityId ? getBlueprint(activityId) : null;
                if (blueprint?.output) {
                    try {
                        outputResult = await applyOnce(entry, () => applyDowntimeOutput({
                            output: blueprint.output, characterPageId: entry.target.characterPageId, activityName, tierValue,
                            quantity, spellName, itemChoice, sourceQuestId: null,
                        }, leagueNotion, interaction.client, interaction.guild));
                    } catch (err) {
                        console.error(`[leagueadmin approve] Failed to apply downtime output for ${id}:`, err);
                    }
                }

                removeById(id);
                await sendAdminLog(interaction.guild, new EmbedBuilder()
                    .setColor(outputResult?.needsManualGrant ? 0xe67e22 : 0x57f287)
                    .setTitle(outputResult?.needsManualGrant ? '🎒 Downtime Output — Manual Grant Needed' : '✅ Downtime Completion Approved')
                    .addFields(
                        { name: 'Action ID',  value: `\`${id}\``, inline: true },
                        { name: 'DTA ID',     value: `\`${dtaId}\``, inline: true },
                        { name: 'Activity',   value: activityName, inline: true },
                        { name: 'Character',  value: entry.target.characterName, inline: true },
                        { name: 'Player',     value: `<@${entry.dm.discordId}>`, inline: true },
                        { name: 'Approved By',value: `<@${interaction.user.id}>`, inline: true },
                        ...(outputResult ? [{ name: 'Output', value: outputResult.message, inline: false }] : []),
                    )
                    .setTimestamp()
                );
                results.push(`✅ \`${id}\` — **${activityName}** completion approved.${outputResult ? ` ${outputResult.message}` : ''}`);
                continue;
            }

            removeById(id);
            results.push(`✅ \`${id}\` — **${entry.target.characterName}** (${entry.type}) approved.`);

        } catch (err) {
            console.error(`[leagueadmin approve] Error applying action ${id}:`, err);
            results.push(`❌ \`${id}\` — error applying, skipped. Check logs.`);
        } finally {
            release(`approval:${id}`);
        }
    }

    return interaction.editReply({ content: results.join('\n') });
}

module.exports = {
    handleApprove: track(handleApprove),
};
