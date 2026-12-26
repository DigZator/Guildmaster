// ─── Environment ───

// Load .env first so every later require sees its values
require('dotenv').config();
require('./core/channelMap').applyToEnv();
const client = require('./client');

// ─── Process-level error handlers ───

// Logs promise rejections nobody caught so they stay visible; returns nothing.
process.on('unhandledRejection', (error) => {
    console.error('Unhandled promise rejection:', error);
});

// Logs a synchronous crash and shuts down; returns nothing.
process.on('uncaughtException', (error) => {
    console.error('Uncaught exception:', error);
    process.exit(1);
});

// Logs error events emitted on the process object; returns nothing.
process.on('error', (error) => {    
    console.error('Process error:', error);
});

// ─── Boot ───

require('./core/roleVars').report();
require('./core/boot')(client);

// ─── Login and cache ───

const token = process.env.DISCORD_TOKEN; // Bot auth token used by client.login

const { refreshCache } = require('./shared/data-access/cache'); // Loads shared data into the in-memory cache

// Warms the cache once the client is ready
client.once('clientReady', () => {
    league.suggestions.start();
    return refreshCache();
});

const league = require('./features/league');
const { startHealth } = require('./shared/health/health');
const { shutdown } = require('./shared/health/shutdown');
const { startBackups } = require('./shared/data-access/backups');
startHealth(client);
startBackups(client);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => shutdown(0, client));

// Exit on a failed login so pm2 restarts the bot
client.login(token).catch((error) => {
    console.error('Discord login failed, exiting:', error);
    process.exit(1);
});
