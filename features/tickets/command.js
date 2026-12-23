const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const {
    loadTicketTypes,
    addTicketType,
    updateTicketType,
    removeTicketType,
} = require('./ticketTypes');
const { getConfig, setConfig } = require('../../shared/ticketConfig/guildConfig');
const { ticketCreateCustomId } = require('./buttons');
const ticketStore = require('./store');
const ticketFlow = require('./flow');
const { getTicketType } = require('./ticketTypes');
const { buildCreateModal } = require('./modals');
const { EPHEMERAL } = require('../../shared/utilities/ephemeral');

const CLOSE_MODAL_WHEN_FEEDBACK_MISSING = false;

function buildDashboardEmbed() {
    return new EmbedBuilder()
        .setTitle('🎫 Support Tickets')
        .setDescription('Click a button below to open a ticket. A private channel will be created for you.')
        .setColor(0x5865f2);
}

function buildDashboardRow() {
    const buttons = loadTicketTypes().map(type =>
        new ButtonBuilder()
            .setCustomId(ticketCreateCustomId(type.key))
            .setLabel(type.label)
            .setEmoji(type.buttonEmoji)
            .setStyle(ButtonStyle.Primary),
    );

    const rows = [];
    for (let i = 0; i < buttons.length; i += 5) {
        rows.push(new ActionRowBuilder().addComponents(...buttons.slice(i, i + 5)));
    }
    return rows;
}

async function refreshDashboard(guild) {
    const existing = getConfig();
    if (!existing.dashboardChannelId || !existing.dashboardMessageId) return false;

    try {
        const channel = await guild.channels.fetch(existing.dashboardChannelId);
        const message = await channel.messages.fetch(existing.dashboardMessageId);
        await message.edit({ embeds: [buildDashboardEmbed()], components: buildDashboardRow() });
        return true;
    } catch (err) {
        console.warn('[ticket] Could not auto-refresh dashboard after ticket type change:', err.message);
        return false;
    }
}

async function handleSetup(interaction) {
    const relocate = interaction.options.getBoolean('relocate') || false;
    const existing = getConfig();

    if (!relocate && existing.dashboardChannelId && existing.dashboardMessageId) {
        try {
            const oldChannel = await interaction.guild.channels.fetch(existing.dashboardChannelId);
            const oldMessage = await oldChannel.messages.fetch(existing.dashboardMessageId);
            await oldMessage.edit({ embeds: [buildDashboardEmbed()], components: buildDashboardRow() });
            await interaction.reply({ content: `✅ Dashboard refreshed in ${oldChannel}.`, flags: EPHEMERAL });
            return;
        } catch {  }
    }

    if (relocate && existing.dashboardChannelId && existing.dashboardMessageId) {
        try {
            const oldChannel = await interaction.guild.channels.fetch(existing.dashboardChannelId);
            const oldMessage = await oldChannel.messages.fetch(existing.dashboardMessageId);
            await oldMessage.delete();
        } catch {  }
    }

    const message = await interaction.channel.send({ embeds: [buildDashboardEmbed()], components: buildDashboardRow() });
    setConfig({ dashboardChannelId: interaction.channel.id, dashboardMessageId: message.id });
    await interaction.reply({ content: `✅ Ticket dashboard posted here.${relocate ? ' Old dashboard removed.' : ''}`, flags: EPHEMERAL });
}

async function handleConfig(interaction) {
    const category = interaction.options.getChannel('category');
    const grvCategory = interaction.options.getChannel('grv_category');
    const logChannel = interaction.options.getChannel('log_channel');
    const grvLogChannel = interaction.options.getChannel('grv_log_channel');

    if (!category && !grvCategory && !logChannel && !grvLogChannel) {
        const current = getConfig();
        return interaction.reply({
            content: `Current config:\n• Category (normal): ${current.categoryId ? `<#${current.categoryId}>` : '*not set*'}\n• Category (Grievance): ${current.grvCategoryId ? `<#${current.grvCategoryId}>` : '*not set*'}\n• Log channel (normal): ${current.logChannelId ? `<#${current.logChannelId}>` : '*not set*'}\n• Log channel (Grievance): ${current.grvLogChannelId ? `<#${current.grvLogChannelId}>` : '*not set*'}`,
            flags: EPHEMERAL,
        });
    }

    const patch = {};
    if (category) patch.categoryId = category.id;
    if (grvCategory) patch.grvCategoryId = grvCategory.id;
    if (logChannel) patch.logChannelId = logChannel.id;
    if (grvLogChannel) patch.grvLogChannelId = grvLogChannel.id;
    setConfig(patch);

    await interaction.reply({ content: '✅ Ticket config updated.', flags: EPHEMERAL });
}

async function handleResetCounter(interaction) {
    const slug = interaction.options.getString('type');
    if (slug) {
        await ticketStore.resetCounter(slug);
        return interaction.reply({ content: `✅ Counter for \`${slug}\` reset to \`000\`.`, flags: EPHEMERAL });
    }

    await ticketStore.resetAllCounters();
    await interaction.reply({ content: '✅ All ticket counters reset to `000`.', flags: EPHEMERAL });
}

function formatTypeLine(type) {
    return `${type.buttonEmoji || '🎫'} **${type.label}** — key: \`${type.key}\`, slug: \`${type.slug}\`, group: \`${type.categoryGroup}\`` +
        (type.channelTag ? `, tag: \`${type.channelTag}\`` : '') +
        (type.viewerRoleId ? `, viewer role: <@&${type.viewerRoleId}>` : '') +
        (type.pingTargetId ? `, ping target: <@&${type.pingTargetId}>` : '');
}

async function handleTypeList(interaction) {
    const types = loadTicketTypes();
    if (!types.length) {
        return interaction.reply({ content: 'No ticket types configured.', flags: EPHEMERAL });
    }

    return interaction.reply({ content: types.map(formatTypeLine).join('\n'), flags: EPHEMERAL });
}

async function handleTypeAdd(interaction) {
    const label = interaction.options.getString('label', true);
    const result = addTicketType({
        key: interaction.options.getString('key') || label,
        label,
        buttonEmoji: interaction.options.getString('emoji') || undefined,
        slug: interaction.options.getString('slug') || undefined,
        channelTag: interaction.options.getString('channel_tag') || undefined,
        modalTitle: interaction.options.getString('modal_title') || undefined,
        categoryGroup: interaction.options.getString('category_group') || 'normal',
        viewerRoleId: interaction.options.getRole('viewer_role')?.id || undefined,
        pingTargetId: interaction.options.getRole('ping_target_role')?.id || undefined,
    });

    if (!result.ok) {
        return interaction.reply({ content: `❌ ${result.error}`, flags: EPHEMERAL });
    }

    const refreshed = await refreshDashboard(interaction.guild);
    return interaction.reply({
        content: `✅ Ticket type \`${result.type.key}\` added.${refreshed ? ' Dashboard refreshed.' : ' (No dashboard is posted yet — run `/ticket setup` to post one.)'}`,
        flags: EPHEMERAL,
    });
}

async function handleTypeEdit(interaction) {
    const key = interaction.options.getString('key', true);
    const patch = {};
    const label = interaction.options.getString('label');
    const emoji = interaction.options.getString('emoji');
    const slug = interaction.options.getString('slug');
    const channelTag = interaction.options.getString('channel_tag');
    const modalTitle = interaction.options.getString('modal_title');
    const categoryGroup = interaction.options.getString('category_group');
    const viewerRole = interaction.options.getRole('viewer_role');
    const pingTargetRole = interaction.options.getRole('ping_target_role');

    if (label !== null) patch.label = label;
    if (emoji !== null) patch.buttonEmoji = emoji;
    if (slug !== null) patch.slug = slug;
    if (channelTag !== null) patch.channelTag = channelTag;
    if (modalTitle !== null) patch.modalTitle = modalTitle;
    if (categoryGroup !== null) patch.categoryGroup = categoryGroup;
    if (viewerRole !== null) patch.viewerRoleId = viewerRole.id;
    if (pingTargetRole !== null) patch.pingTargetId = pingTargetRole.id;

    if (!Object.keys(patch).length) {
        return interaction.reply({ content: '❌ Provide at least one field to change.', flags: EPHEMERAL });
    }

    const result = updateTicketType(key, patch);
    if (!result.ok) {
        return interaction.reply({ content: `❌ ${result.error}`, flags: EPHEMERAL });
    }

    const refreshed = await refreshDashboard(interaction.guild);
    return interaction.reply({
        content: `✅ Ticket type \`${key}\` updated.${refreshed ? ' Dashboard refreshed.' : ''}`,
        flags: EPHEMERAL,
    });
}

async function handleTypeRemove(interaction) {
    const key = interaction.options.getString('key', true);
    const result = removeTicketType(key);
    if (!result.ok) {
        return interaction.reply({ content: `❌ ${result.error}`, flags: EPHEMERAL });
    }

    const refreshed = await refreshDashboard(interaction.guild);
    return interaction.reply({
        content: `✅ Ticket type \`${key}\` removed. Existing tickets of this type are unaffected.${refreshed ? ' Dashboard refreshed.' : ''}`,
        flags: EPHEMERAL,
    });
}

// ─── Player-facing commands ─────────────────────────────────────────────────
function resolveType(input) {
    const wanted = String(input || '').trim().toLowerCase();
    if (!wanted) return null;
    return getTicketType(wanted)
        || loadTicketTypes().find(t => t.key.toLowerCase() === wanted || t.slug.toLowerCase() === wanted || t.label.toLowerCase() === wanted)
        || null;
}

async function handleRaise(interaction) {
    const type = resolveType(interaction.options.getString('type', true));
    if (!type) {
        return interaction.reply({ content: '❌ Unknown ticket type — pick one from the list as you type.', flags: EPHEMERAL });
    }

    const reason = interaction.options.getString('reason')?.trim() || '';
    const identification = interaction.options.getString('identification')?.trim() || '';
    const details = interaction.options.getString('details')?.trim() || '';

    if (reason && identification) {
        await interaction.deferReply({ flags: EPHEMERAL });
        return ticketFlow.createTicket(interaction, type.key, { reason, identification, details });
    }

    return interaction.showModal(buildCreateModal(type, { reason, identification, details }));
}

async function handleClose(interaction) {
    const ticket = ticketStore.getTicketByChannelId(interaction.channelId);
    if (!ticket) {
        return interaction.reply({ content: '❌ This command only works inside a ticket channel.', flags: EPHEMERAL });
    }

    // Anyone standing in the ticket's own channel may close it (plan item 13): only the staff roles, the raiser and the bot
    // can see a ticket channel, and the lookup above already refuses every other channel.

    if (ticket.status !== 'open') {
        return interaction.reply({
            content: `⚠️ This ticket is ${ticketFlow.describeStatus(ticket.status)} — it can only be closed while it's open.`,
            flags: EPHEMERAL,
        });
    }

    const reason = interaction.options.getString('reason')?.trim() || '';
    const feedback = interaction.options.getString('feedback')?.trim() || '';

    if (!reason || (CLOSE_MODAL_WHEN_FEEDBACK_MISSING && !feedback)) {
        return ticketFlow.promptCloseFeedbackModal(interaction, ticket, { reason, feedback });
    }

    await interaction.deferReply({ flags: EPHEMERAL });
    const result = await ticketFlow.finalizeClose(interaction, ticket, { reason, feedback });
    if (!result.ok) {
        const latest = ticketStore.getTicketById(ticket.id);
        return interaction.editReply({
            content: latest
                ? `⚠️ This ticket is ${ticketFlow.describeStatus(latest.status)} — it can no longer be closed.`
                : '❌ This ticket record no longer exists.',
        });
    }
    return interaction.editReply({ content: `🔒 Ticket closed.${ticketFlow.formatWarnings(result.warnings)}` });
}

module.exports = async function ticket(interaction) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand();

    if (group === 'type') {
        if (sub === 'add') return handleTypeAdd(interaction);
        if (sub === 'edit') return handleTypeEdit(interaction);
        if (sub === 'remove') return handleTypeRemove(interaction);
        if (sub === 'list') return handleTypeList(interaction);
    }

    if (sub === 'raise') return handleRaise(interaction);
    if (sub === 'close') return handleClose(interaction);
    if (sub === 'setup') return handleSetup(interaction);
    if (sub === 'config') return handleConfig(interaction);
    if (sub === 'reset_counter') return handleResetCounter(interaction);

    return interaction.reply({ content: '❌ Unknown subcommand.', flags: EPHEMERAL });
};

module.exports.buildDashboardEmbed = buildDashboardEmbed;
module.exports.buildDashboardRow = buildDashboardRow;
module.exports.refreshDashboard = refreshDashboard;
