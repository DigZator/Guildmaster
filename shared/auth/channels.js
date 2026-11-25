const CHANNEL_ENV = Object.freeze({
    ctrl: 'GUILDMASTER_CTRL_CHANNEL_ID',
    league_admin: 'LEAGUE_ADMIN_CHANNEL_ID',
});

// Returns the IDs of the channels that correspond to the given keys.
function channelIdsFor(keys, env = process.env) {
    return keys.map(key => env[CHANNEL_ENV[key]]).filter(Boolean);
}

// Returns the IDs of the channels this interaction counts as being "in".
function currentChannelIds(interaction) {
    const ids = [];
    const id = interaction?.channelId ?? interaction?.channel?.id;
    if (id) ids.push(id);
    const channel = interaction?.channel;
    if (channel?.isThread?.() && channel.parentId) ids.push(channel.parentId);
    return ids;
}

module.exports = { CHANNEL_ENV, channelIdsFor, currentChannelIds };