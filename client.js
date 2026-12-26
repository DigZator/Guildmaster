const { Client, GatewayIntentBits } = require('discord.js');

// Single shared Discord client; the intents declare which gateway events the bot receives
const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,            // Guild, channel and role data
        GatewayIntentBits.GuildMessages,     // Messages sent in server channels
        GatewayIntentBits.MessageContent,    // Message text itself (privileged intent)
        GatewayIntentBits.GuildMembers,      // Member join/update events and member data (privileged intent)
        GatewayIntentBits.GuildVoiceStates,  // Voice channel joins, leaves and moves
    ],
});

// Without this listener, a rejected async event handler becomes an uncaught 'error' event and ends the process
client.on('error', (error) => console.error('Discord client error:', error));

// Logs once when the bot has connected and is ready to handle events
client.once('clientReady', () => {
    console.log(`Logged in as ${client.user.tag}`);
});

// Holds active leaderboard sessions on the client so any handler can reach them without extra imports
client.leaderboardSessions = new Map();

module.exports = client;
