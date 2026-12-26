const fs = require('fs');
const path = require('path');
const { Status } = require('discord.js');
const { statePath } = require('../data-access/paths');
const { shutdown } = require('./shutdown');

const HEARTBEAT_MS = 30 * 1000;
const NOT_CONNECTED_LIMIT_MS = 5 * 60 * 1000;
const heartbeatFile = () => statePath('heartbeat.json');

function isConnected(client) {
    const shards = client.ws?.shards;
    return Boolean(shards?.size) && [...shards.values()].every(shard => shard.status === Status.Ready);
}

function writeHeartbeat() {
    try {
        const file = heartbeatFile();
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, JSON.stringify({ pid: process.pid, at: Date.now() }));
    } catch (e) {
        console.error('[Health] Could not write the heartbeat:', e.message);
    }
}

function startHealth(client, { beat = writeHeartbeat, stop = (code) => shutdown(code, client), heartbeatMs = HEARTBEAT_MS, limitMs = NOT_CONNECTED_LIMIT_MS } = {}) {
    let lastConnected = Date.now();
    const fail = (why) => {
        console.error(`[Health] ${why}. Exiting so pm2 restarts the bot.`);
        stop(1);
    };
    const check = () => {
        beat();
        if (isConnected(client)) lastConnected = Date.now();
        else if (Date.now() - lastConnected > limitMs) fail('Not connected to Discord for too long');
    };
    client.on('shardDisconnect', (event) => fail(`Discord closed the connection for good (code ${event?.code})`));
    client.on('invalidated', () => fail('The Discord session was invalidated'));
    check();
    return setInterval(check, heartbeatMs);
}

module.exports = { startHealth, isConnected, heartbeatFile };
