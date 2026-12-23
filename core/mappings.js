// ─── Imports ───
const { ChannelType } = require('discord.js');

// ─── Channel type groups ───

// Plain text and announcement channels
const TEXT = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
// Every kind of thread
const THREAD = [ChannelType.PublicThread, ChannelType.PrivateThread, ChannelType.AnnouncementThread];
// Forum channels
const FORUM = [ChannelType.GuildForum];
// Category containers
const CATEGORY = [ChannelType.GuildCategory];

// ─── Permission sets ───

// Permissions needed to post in a channel
const SEND = ['ViewChannel', 'SendMessages'];
// Permissions needed to create channels inside a category
const MAKE_CHANNELS = ['ViewChannel', 'ManageChannels'];

// ─── Fix messages ───

// Returns the standard "set it in .env" fix text for a key.
const envFix = (key) => `Set \`${key}\` in .env, then restart the bot.`;
// Returns the fix text for a key that also drives a permission gate.
const gateFix = (key) => `Permission gate: set \`${key}\` in .env, then restart the bot.`;

// ─── Ticket config readers ───

// Returns a reader for one ticket config field, which yields its value or null.
const ticket = (field) => () =>
    // Required inside the reader so the ticket config loads only when a value is actually read
    require('../shared/ticketConfig/guildConfig').getConfig()[field] || null;

// ─── Definitions ───

// Field guide for each entry below:
// key: env var name and unique id; label: display name; tier: 'core' (unset is an error) or 'feature' (unset is a warning)
// gate: true when a permission check depends on it; types: allowed channel types; needs: permissions the bot must hold
// usedBy: shown in reports; skipInDev: true to skip the check in DEV_MODE; managed: true when set by a bot command, not .env
// fix: custom fix text; read: custom reader for the channel ID; confirm: warning shown before setting it
const definitions = [
    // Core channels
    { key: 'BOT_LOG_CHANNEL_ID', label: 'Bot log', tier: 'core', types: TEXT, needs: SEND, usedBy: 'logs, alerts and trap channel reports' },
    { key: 'GUILDMASTER_CTRL_CHANNEL_ID', label: 'Guildmaster control', tier: 'core', gate: true, types: TEXT, needs: SEND, usedBy: 'admin checks and error reports' },
    // League and trap channels
    { key: 'LEAGUE_ADMIN_CHANNEL_ID', label: 'League admin', tier: 'feature', gate: true, types: TEXT, needs: SEND, usedBy: 'league admin checks and dashboards' },
    // Trap needs ManageMessages so the bot can remove what gets posted
    { key: 'TRAP_CHANNEL_ID', label: 'Trap channel', tier: 'feature', types: TEXT, needs: ['ViewChannel', 'ManageMessages'], usedBy: 'trap channel (kicks anyone who posts)', confirm: 'Anyone who posts in this channel (other than the bot) is sent a DM and kicked from the server, admins included.' },
    { key: 'INCIDENT_REPORT_CHANNEL_ID', label: 'Incident reports', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'trap channel incident reports' },
    // Quest board is skipped in DEV_MODE because the debugging channel replaces it
    { key: 'QUEST_BOARD_CHANNEL_ID', label: 'Quest board', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'game announcements and the scheduler', skipInDev: true },
    { key: 'BOT_DEBUGGING_CHANNEL_ID', label: 'Bot debugging', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'debug output; replaces the quest board and control channel in DEV_MODE' },
    // The Long Rest channels
    { key: 'THE_LONG_REST_CHANNEL_ID', label: 'The Long Rest', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'The Long Rest memorials' },
    { key: 'TLR_CONTROL_CHANNEL_ID', label: 'The Long Rest control', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'The Long Rest moderation' },
    // Submissions are read-only for the bot, so it only needs to see the channel
    { key: 'TLR_SUBMISSION_CHANNEL_ID', label: 'The Long Rest submissions', tier: 'feature', types: TEXT, needs: ['ViewChannel'], usedBy: 'The Long Rest submissions' },
    // Feeds and league storage
    { key: 'FEEDS_CHANNEL_ID', label: 'RSS feeds', tier: 'feature', types: TEXT, needs: SEND, usedBy: '/rss feeds' },
    { key: 'LEAGUE_PROFILES_FORUM_ID', label: 'League profiles forum', tier: 'feature', types: FORUM, needs: SEND, usedBy: 'character profile threads' },
    // Threads use their own send permission instead of SendMessages
    { key: 'LEAGUE_ART_ARCHIVE_THREAD_ID', label: 'Character art archive thread', tier: 'feature', types: THREAD, needs: ['ViewChannel', 'SendMessagesInThreads'], usedBy: 'character art storage' },
    // Managed entries are set by bot commands, so they read from config instead of .env
    { key: 'ARCHIVE_CATEGORY_ID', label: 'Archive category', tier: 'feature', types: CATEGORY, needs: MAKE_CHANNELS, usedBy: '/archive', managed: true, fix: 'Run `/archive-config`.', read: () => require('../shared/archive/config').getArchiveCategoryId() },
    { key: 'TICKET_CATEGORY_ID', label: 'Ticket category', tier: 'feature', types: CATEGORY, needs: MAKE_CHANNELS, usedBy: 'tickets', managed: true, fix: 'Run `/ticket config`.', read: ticket('categoryId') },
    { key: 'GRV_TICKET_CATEGORY_ID', label: 'Grievance ticket category', tier: 'feature', types: CATEGORY, needs: MAKE_CHANNELS, usedBy: 'Grievance tickets', managed: true, fix: 'Run `/ticket config`.', read: ticket('grvCategoryId') },
    { key: 'TICKET_LOG_CHANNEL_ID', label: 'Ticket log', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'ticket logs', managed: true, fix: 'Run `/ticket config`.', read: ticket('logChannelId') },
    { key: 'GRV_TICKET_LOG_CHANNEL_ID', label: 'Grievance ticket log', tier: 'feature', types: TEXT, needs: SEND, usedBy: 'Grievance ticket logs', managed: true, fix: 'Run `/ticket config`.', read: ticket('grvLogChannelId') },
];

// ─── Final mappings ───

// Fills defaults into each definition and returns the frozen list the checker uses.
const MAPPINGS = definitions.map((entry) => Object.freeze({
    // Defaults come first so any field set on the entry overrides them
    gate: false,
    managed: false,
    skipInDev: false,
    confirm: null,
    // Reads the env var at call time, so changes show up without rebuilding the list
    read: () => process.env[entry.key] || null,
    ...entry,
    // Built last so an explicit fix wins, then gate entries get the gate wording
    fix: entry.fix || (entry.gate ? gateFix(entry.key) : envFix(entry.key)),
}));

// ─── Exports ───
module.exports = { MAPPINGS };