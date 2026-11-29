const { statePath } = require('../shared/data-access/paths');
const crypto = require('crypto');
const { EmbedBuilder, ChannelType, PermissionFlagsBits } = require('discord.js');
const { MAPPINGS } = require('./mappings');
const { createJsonStore } = require('../shared/data-access/jsonStore');

// ─── Constants ───

// Statuses that count as a problem worth reporting
const PROBLEM_STATUSES = new Set(['unset', 'not_found', 'wrong_type', 'wrong_guild', 'no_access', 'error']);

// Statuses left out of the "checked" count, so they don't skew the OK ratio
const SKIPPED_STATUSES = new Set(['unchecked', 'skipped']);

// ─── State store ───

// Holds the lazily created default store, so it is built only once
let defaultStoreInstance;

// Returns the shared store for the last posted report, creating it on first use.
function defaultStore() {
    // Create on demand so callers that pass their own store never touch the disk path
    if (!defaultStoreInstance) {

        // Empty signature means nothing has been posted yet
        defaultStoreInstance = createJsonStore(statePath('mappingReport.json'), { signature: '', postedAt: null, channelId: null });
    }
    return defaultStoreInstance;
}

// ─── Result helpers ───

// Classifies one result and returns 'ok', 'warn' or 'error'.
function severity(result) {
    if (!PROBLEM_STATUSES.has(result.status)) return 'ok';

    // Only optional (non-core) mappings may be unset without it being an error
    return result.status === 'unset' && result.tier !== 'core' ? 'warn' : 'error';
}

// Builds one uniform result record for a mapping and returns it.
function outcome(entry, status, detail, id = null) {
    return { key: entry.key, label: entry.label, tier: entry.tier, gate: entry.gate, usedBy: entry.usedBy, fix: entry.fix, id, status, detail };
}

// ─── Checking ───

// Checks one mapping against Discord and returns its outcome.
async function checkOne(client, guild, me, entry, dev) {
    // Entries that DEV_MODE doesn't use shouldn't be reported as problems
    if (dev && entry.skipInDev) return outcome(entry, 'skipped', 'not used in DEV_MODE');

    // Reading the setting can throw, so it becomes an error result instead of aborting the run
    let id;
    try { id = entry.read(); }
    catch (err) { return outcome(entry, 'error', `could not read the setting: ${err.message}`); }
    if (!id) return outcome(entry, 'unset', 'not set');

    // Map Discord API error codes to specific statuses so the report says what to fix
    let channel;
    try { channel = await client.channels.fetch(id); }
    catch (err) {
        if (err?.code === 10003) return outcome(entry, 'not_found', 'the channel no longer exists', id);
        if (err?.code === 50001) return outcome(entry, 'no_access', 'the bot cannot see it', id);
        if (err?.code === 50035 || err?.status === 400) return outcome(entry, 'not_found', 'not a valid channel ID', id);
        return outcome(entry, 'error', err?.message ?? String(err), id);
    }
    
    // A fetch can resolve empty, which is treated the same as a deleted channel
    if (!channel) return outcome(entry, 'not_found', 'the channel no longer exists', id);
    
    // A channel from another server is unusable for this guild's features
    if (channel.guildId !== guild.id) return outcome(entry, 'wrong_guild', 'it belongs to a different server', id);
    
    // The channel must be of a kind the feature can actually post to
    if (!entry.types.includes(channel.type)) {
        const expected = entry.types.map(t => ChannelType[t] ?? t).join(' / ');
        return outcome(entry, 'wrong_type', `it is a ${ChannelType[channel.type] ?? channel.type}, expected ${expected}`, id);
    }
    
    // Locked threads reject new messages even when permissions look fine
    if (channel.locked) return outcome(entry, 'no_access', 'the thread is locked', id);

    // Permissions can't be resolved without the bot's member, so that case is its own failure
    const permissions = me ? channel.permissionsFor(me) : null;
    if (!permissions) return outcome(entry, 'no_access', 'the bot permissions could not be read', id);
    
    // Report every missing permission at once
    const missing = entry.needs.filter(name => !permissions.has(PermissionFlagsBits[name]));
    if (missing.length) return outcome(entry, 'no_access', `the bot is missing ${missing.join(', ')}`, id);

    return outcome(entry, 'ok', 'ok', id);
}

// Checks every mapping in turn and returns one outcome per entry (options: mappings, guildId, dev).
async function checkMappings(client, { mappings = MAPPINGS, guildId = process.env.GUILD_ID, dev = process.env.DEV_MODE === 'true' } = {}) {
    // Prefer the cache, then fetch, so a configured guild costs no API call when already known
    let guild = guildId ? client.guilds.cache.get(guildId) ?? await client.guilds.fetch(guildId).catch(() => null) : null;
    
    // Fall back to any cached guild when no GUILD_ID is set
    if (!guild) guild = client.guilds.cache.first?.() ?? null;
    
    // Without a guild nothing can be verified, so every entry is marked unchecked
    if (!guild) return mappings.map(entry => outcome(entry, 'unchecked', 'the server is not available'));

    // The bot's own member is needed for permission checks
    const me = guild.members.me ?? await guild.members.fetchMe().catch(() => null);
    const results = [];
    
    // Run one at a time to keep API calls gentle
    for (const entry of mappings) results.push(await checkOne(client, guild, me, entry, dev));
    return results;
}

// ─── Change detection ───

// Hashes the current problems and returns a hex string, or '' when there are none.
function signature(results) {
    
    // Only problems count, so fixing one changes the hash while healthy entries never do
    const lines = results
        .filter(r => severity(r) !== 'ok')
        .map(r => `${r.key}|${r.status}|${r.id ?? ''}`)
        // Sorted so result order can't change the hash
        .sort();
    // Empty string for "all good" matches the store's initial state
    return lines.length ? crypto.createHash('sha1').update(lines.join('\n')).digest('hex') : '';
}

// ─── Report building ───

// Splits lines into blocks under max characters and returns the array of blocks.
function chunkLines(lines, max = 1000) {
    const chunks = [];
    let current = '';
    for (const line of lines) {
        // Flush before overflowing
        if (current && current.length + line.length + 2 > max) { chunks.push(current); current = ''; }
        current += (current ? '\n\n' : '') + line;
    }
    if (current) chunks.push(current);
    return chunks;
}

// Builds the problem report embed and returns it.
function buildReportEmbed(results) {
    const errors = results.filter(r => severity(r) === 'error');
    const warnings = results.filter(r => severity(r) === 'warn');
    
    // Skipped entries are left out so the "looks good" ratio is honest
    const checked = results.filter(r => !SKIPPED_STATUSES.has(r.status));
    const okCount = checked.filter(r => r.status === 'ok').length;

    // Red when anything is broken, yellow when there are only warnings
    const embed = new EmbedBuilder()
        .setTitle('Channel mapping check')
        .setColor(errors.length ? 0xED4245 : 0xFEE75C)
        .setDescription(`${okCount} of ${checked.length} mapped channels look good.`)
        .setFooter({ text: 'Shown again only when this list changes.' })
        .setTimestamp();

    // Adds one titled group of fields to the embed and returns nothing.
    const addGroup = (title, items, format) => {
        // Chunked because a single embed field value has a length cap
        chunkLines(items.map(format)).forEach((value, i) => {
            embed.addFields({ name: i === 0 ? `${title} (${items.length})` : `${title} (cont.)`, value });
        });
    };
    addGroup('❌ Needs attention', errors, r => `**${r.label}** (\`${r.key}\`): ${r.detail}\n↳ ${r.fix}`);
    addGroup('⚠️ Not set', warnings, r => `**${r.label}** (\`${r.key}\`): used by ${r.usedBy}\n↳ ${r.fix}`);
    return embed;
}

// Builds the all-clear embed posted once problems are fixed and returns it.
function buildResolvedEmbed() {
    return new EmbedBuilder()
        .setTitle('Channel mapping check')
        .setColor(0x57F287)
        .setDescription('All mapped channels look good now.')
        .setTimestamp();
}

// ─── Delivery ───

// Picks the channel IDs to post to, in priority order, and returns them without duplicates.
function reportTargets(mappings, dev) {
    // Reads one mapping's channel ID and returns it, or null if missing or unreadable.
    const read = (key) => { try { return mappings.find(m => m.key === key)?.read() ?? null; } catch { return null; } };
    
    // DEV puts the debugging channel first so test reports stay out of real channels
    const order = dev
        ? ['BOT_DEBUGGING_CHANNEL_ID', 'GUILDMASTER_CTRL_CHANNEL_ID', 'BOT_LOG_CHANNEL_ID']
        : ['GUILDMASTER_CTRL_CHANNEL_ID', 'BOT_LOG_CHANNEL_ID'];
    
    // A Set drops repeats when two keys point at the same channel
    return [...new Set(order.map(read).filter(Boolean))];
}

// Tries each channel until one accepts the post and returns its ID, or null if none do.
async function deliver(client, channelIds, payload, log) {
    for (const id of channelIds) {
        try {
            const channel = await client.channels.fetch(id);
            // Skip channels that can't take messages (e.g. categories or voice)
            if (typeof channel?.send !== 'function') continue;
            await channel.send(payload);
            // Stop at the first success so the report is never posted twice
            return id;
        } catch (err) {
            // Log and try the next target instead of failing the whole delivery
            log.warn(`[mappingCheck] Could not post to ${id}: ${err.message}`);
        }
    }
    return null;
}

// ─── Main check ───

// Runs the check, posts a report only when the problem set changed, and returns { results, posted, ... }.
async function runMappingCheck(client, { mappings = MAPPINGS, store, log = console, guildId, dev = process.env.DEV_MODE === 'true' } = {}) {
    const results = await checkMappings(client, { mappings, guildId, dev });
    const problems = results.filter(r => severity(r) !== 'ok');
    const checked = results.filter(r => !SKIPPED_STATUSES.has(r.status));
    const okCount = checked.filter(r => r.status === 'ok').length;

    // Always log to the console, even when nothing is posted to Discord
    log.log(`[mappingCheck] ${okCount}/${checked.length} mappings OK${problems.length ? `, ${problems.length} need attention` : ''}`);
    for (const p of problems) log.warn(`[mappingCheck] ${p.key}: ${p.detail}`);

    // Compare with the last posted signature so unchanged problems don't repost on every start
    const state = store ?? defaultStore();
    const sig = signature(results);
    if (sig === (state.load().signature || '')) return { results, posted: false, reason: 'unchanged' };

    // An empty signature means everything is fixed, so post the all-clear instead
    const payload = { embeds: [sig ? buildReportEmbed(results) : buildResolvedEmbed()] };
    const channelId = await deliver(client, reportTargets(mappings, dev), payload, log);
    if (!channelId) {
        // State is left unsaved on purpose so the next start tries again
        log.warn('[mappingCheck] The report could not be delivered; it will be retried on the next start.');
        return { results, posted: false, reason: 'undelivered' };
    }

    // Saved only after a successful post, so the signature always reflects what was delivered
    state.save({ signature: sig, postedAt: new Date().toISOString(), channelId });
    return { results, posted: true, channelId };
}

// ─── Startup hook ───

// Schedules one check when the client is ready and returns nothing.
function init(client, options) {
    // Waits for the client to be ready because channel and guild lookups need a live connection
    client.once('clientReady', () => {

        // Caught so a failed check is logged instead of becoming an unhandled rejection
        runMappingCheck(client, options).catch(err => console.error('[mappingCheck] Check failed:', err));
    });
}

// ─── Exports ───
module.exports = { init, runMappingCheck, checkMappings, buildReportEmbed, signature, severity, chunkLines };