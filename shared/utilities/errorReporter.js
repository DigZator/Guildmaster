const { EmbedBuilder } = require('discord.js');
const { GUILDMASTER_CTRL_CHANNEL_ID } = require('../../data/channels');

const REPEAT_WINDOW_MS = 10 * 60 * 1000;
const posted = new Map();   // report -> { at, skipped }

// Logs an error to the console and mirrors it the CTRL channel so failures are visible
async function reportError(client, { scope = '', message, error, context = {} } = {}) {
    // Tag the console line
    const prefix = scope ? `${scope} ` : '';
    console.error(`${prefix}${message}:`, error);

    // Skip the Discord report when there is no client or no configured log channel
    if (!client || !GUILDMASTER_CTRL_CHANNEL_ID) return;

    // Post the same failure at most once per window, so an error loop cannot flood the channel
    const key = `${scope}|${message}|${error?.message}`;
    const last = posted.get(key);
    if (last && Date.now() - last.at < REPEAT_WINDOW_MS) {
        last.skipped++;
        return;
    }
    posted.set(key, { at: Date.now(), skipped: 0 });

    try {
        const channel = await client.channels.fetch(GUILDMASTER_CTRL_CHANNEL_ID);
        if (!channel) return;

        // Flatten the context object into "**key:** value" lines for embed
        const contextLines = Object.entries(context)
            .map(([k, v]) => `**${k}:** ${v}`)
            .join('\n');

        // Red embed with the scope as title and readable message as body
        const embed = new EmbedBuilder()
            .setTitle(`⚠️ ${scope || 'Error'}`.trim())
            .setColor(0xED4245)
            .setDescription(last?.skipped ? `${message}\n(${last.skipped} repeat(s) not posted)` : message)
            .setTimestamp();

        // Truncate to 1024 chars, the DIscord limit for an embed field value
        if (contextLines) embed.addFields({ name: 'Context', value: contextLines.slice(0, 1024) });
        // Show the raw error text in a code block, cut to stay under the field limit including the fences
        if (error?.message) embed.addFields({ name: 'Error', value: `\`\`\`${String(error.message).slice(0, 1000)}\`\`\`` });

        await channel.send({ embeds: [embed] });
    } catch (reportingError) {
        // Fall back to the console only, since the Discord channel itself is what failed
        console.error('[errorReporter] Failed to post error to log channel:', reportingError.message);
    }
}

module.exports = { reportError };
