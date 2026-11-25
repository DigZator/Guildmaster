const { ChannelType, PermissionFlagsBits, Routes } = require('discord.js');

const TEXT_WRITE_BITS = [
    PermissionFlagsBits.SendMessages,
    PermissionFlagsBits.SendMessagesInThreads,
    PermissionFlagsBits.CreatePublicThreads,
    PermissionFlagsBits.CreatePrivateThreads,
    PermissionFlagsBits.AddReactions,
    PermissionFlagsBits.AttachFiles,
    PermissionFlagsBits.EmbedLinks,
    PermissionFlagsBits.ManageMessages,
];

const VOICE_WRITE_BITS = [
    PermissionFlagsBits.Connect,
    PermissionFlagsBits.Speak,
    PermissionFlagsBits.Stream,
    PermissionFlagsBits.RequestToSpeak,
];

const VOICE_TYPES = [ChannelType.GuildVoice, ChannelType.GuildStageVoice];

// Chooses the correct set of participation flags for a given Discord channel.
function writeBitsFor(channel, includeTextBits = false) {
    if (!VOICE_TYPES.includes(channel.type)) return TEXT_WRITE_BITS;
    return includeTextBits ? [...VOICE_WRITE_BITS, ...TEXT_WRITE_BITS] : VOICE_WRITE_BITS;
}


async function lockChannelToReadOnly(channel, { reason = 'Channel archived: locked to read-only', includeTextBits = false } = {}) {
    // Get the bits
    const writeBits = writeBitsFor(channel, includeTextBits);
    const guild = channel.guild;
    const botMember = guild.members.me;
    const botHighestPosition = botMember?.roles.highest.position ?? 0;

    // check if the bot has permissions to manage roles in this channel
    const botPerms = channel.permissionsFor(botMember);
    if (!botPerms?.has(PermissionFlagsBits.ManageRoles)) {
        throw new Error(`Bot lacks "Manage Permissions" on #${channel.name} (channel/category-level overwrite likely denies it) - skipped.`);
    }

    // Lock the @everyone overwrite first
    await channel.permissionOverwrites.edit(guild.roles.everyone.id, Object.fromEntries(
        writeBits.map(bit => [bitName(bit), false])
    ), { reason });

    const skipped = [];

    // Store the existing overwrites so we can check them against the bot's role hierarchy
    const existingOverwrites = [...channel.permissionOverwrites.cache.values()];

    // Lock all other overwrites that allow participation, but only if the bot outranks them
    for (const overwrite of existingOverwrites) {
        // skip @everyone since we already handled it
        if (overwrite.id === guild.roles.everyone.id) continue;

        // skip overwrites that don't allow viewing the channel
        if (!overwrite.allow.has(PermissionFlagsBits.ViewChannel)) continue;

        let targetPosition = null;
        // Determine the position of the role or member associated with this overwrite
        if (overwrite.type === 0) {
            // Role overwrite
            const role = guild.roles.cache.get(overwrite.id);
            targetPosition = role ? role.position : null;
        } else {
            // Member overwrite
            let member = guild.members.cache.get(overwrite.id);
            if (!member) {
                try { member = await guild.members.fetch(overwrite.id); } catch { member = null; }
            }
            targetPosition = member ? member.roles.highest.position : null;
        }

        // If the target position is null or higher than the bot's highest role, skip locking this overwrite
        if (targetPosition === null || targetPosition >= botHighestPosition) {
            console.warn(`[archiveChannel] Skipped locking overwrite ${overwrite.id} in #${channel.name} — outranks or unresolved relative to bot's highest role.`);
            skipped.push({ id: overwrite.id, reason: 'outranks the bot or could not be resolved' });
            continue;
        }

        // Attempt to lock the overwrite
        try {
            await channel.permissionOverwrites.edit(overwrite.id, Object.fromEntries(
                writeBits.map(bit => [bitName(bit), false])
            ), { reason });
        } catch (err) {
            console.warn(`[archiveChannel] Failed to lock overwrite ${overwrite.id} in #${channel.name}: ${err.message}`);
            skipped.push({ id: overwrite.id, reason: err.message });
        }
    }
    return { skipped };
}

// ─── Permission bit name mapping ─────────────────────────────────────────────
const BIT_NAME_MAP = new Map(
    Object.entries(PermissionFlagsBits).map(([name, value]) => [value, name])
);

function bitName(bit) {
    const name = BIT_NAME_MAP.get(bit);
    if (!name) throw new Error(`Unknown permission bit: ${bit}`);
    return name;
}

// ─── Permission snapshot / restore ──────────────────────────────────────────
function snapshotOverwrites(channel) {
    return {
        channelId: channel.id,
        guildId: channel.guild.id,
        takenAt: Date.now(),
        // Store the overwrites as an array of objects with id, type, allow, and deny properties
        overwrites: [...channel.permissionOverwrites.cache.values()].map(o => ({
            id: o.id,
            type: o.type,
            allow: o.allow.bitfield.toString(),
            deny: o.deny.bitfield.toString(),
        })),
    };
}

// Converts a channel's permission overwrites into a Map for easy comparison
function overwriteMap(channel) {
    return new Map([...channel.permissionOverwrites.cache.values()].map(o => [
        o.id, { type: o.type, allow: o.allow.bitfield.toString(), deny: o.deny.bitfield.toString() },
    ]));
}

// Restores a channel's permission overwrites from a snapshot, returning an object indicating success and any failures
async function restoreOverwrites(channel, snapshot, { reason = 'Channel filing aborted: restoring permissions' } = {}) {
    const failed = [];
    const wanted = new Map(snapshot.overwrites.map(o => [o.id, o]));
    const current = overwriteMap(channel);

    // Apply the desired overwrites
    for (const [id, want] of wanted) {
        const have = current.get(id);
        if (have && have.allow === want.allow && have.deny === want.deny) continue;
        try {
            await channel.client.rest.put(Routes.channelPermission(channel.id, id), {
                body: { type: want.type, allow: want.allow, deny: want.deny },
                reason,
            });
        } catch (err) {
            failed.push({ id, action: 'restore', error: err.message });
        }
    }

    // Remove any overwrites that are not in the snapshot
    for (const id of current.keys()) {
        if (wanted.has(id)) continue;
        try {
            await channel.client.rest.delete(Routes.channelPermission(channel.id, id), { reason });
        } catch (err) {
            failed.push({ id, action: 'delete', error: err.message });
        }
    }

    let verified = false;
    // Verify that the current overwrites match the snapshot
    try {
        const fresh = await channel.guild.channels.fetch(channel.id, { force: true });
        const now = overwriteMap(fresh);
        verified = now.size === wanted.size && [...wanted].every(([id, w]) => {
            const n = now.get(id);
            return n && n.allow === w.allow && n.deny === w.deny;
        });
    } catch (err) {
        failed.push({ id: channel.id, action: 'verify', error: err.message });
    }

    return { ok: failed.length === 0 && verified, verified, failed };
}

// ─── Archive functions ──────────────────────────────────────────────────────
// Moves a single channel to the archive category and locks it to read-only
async function archiveSingleChannel(channel, archiveCategory) {
    await lockChannelToReadOnly(channel);
    await channel.setParent(archiveCategory.id, {
        lockPermissions: false,
        reason: 'Channel archived',
    });
}

async function archiveCategoryChannels(category, archiveCategory) {
    const children = [...category.children.cache.values()];
    const moved = [];
    const skipped = [];

    // Lock and move each child channel to the archive category
    for (const child of children) {
        try {
            await lockChannelToReadOnly(child);
            await child.setParent(archiveCategory.id, {
                lockPermissions: false,
                reason: 'Category archived',
            });
            moved.push(child);
        } catch (err) {
            console.warn(`[archiveChannel] Skipped #${child.name} while archiving category "${category.name}": ${err.message}`);
            skipped.push({ channel: child, reason: err.message });
        }
    }

    if (skipped.length === 0) {
        await category.delete('Category archived — contents moved to archive category');
    } else {
        console.warn(`[archiveChannel] Left category "${category.name}" in place — ${skipped.length} channel(s) could not be archived.`);
    }

    return { moved, skipped };
}

module.exports = {
    lockChannelToReadOnly,
    archiveSingleChannel,
    archiveCategoryChannels,
    snapshotOverwrites,
    restoreOverwrites,
};
