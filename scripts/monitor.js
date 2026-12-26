require('dotenv').config({ quiet: true });
const fs = require('fs');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { heartbeatFile } = require('../shared/health/health');

const run = promisify(execFile);
const BOT_NAME = process.env.BOT_PM2_NAME || 'guildmaster';
const CHECK_MS = Number(process.env.MONITOR_CHECK_MS) || 30 * 1000;
const STALE_MS = Number(process.env.MONITOR_STALE_MS) || 3 * 60 * 1000;

function shouldRestart({ proc, beat, now, staleMs = STALE_MS }) {
    const lastSign = Math.max(proc.startedAt, beat?.pid === proc.pid ? beat.at : 0);
    return proc.status === 'online' && now - lastSign > staleMs;
}

async function readProcess() {
    const { stdout } = await run('pm2', ['jlist'], { timeout: 20000, maxBuffer: 20 * 1024 * 1024 });
    const app = JSON.parse(stdout.slice(stdout.indexOf('[{'))).find(a => a.name === BOT_NAME);
    return app && { pid: app.pid, status: app.pm2_env.status, startedAt: app.pm2_env.pm_uptime };
}

function readHeartbeat() {
    try { return JSON.parse(fs.readFileSync(heartbeatFile(), 'utf8')); } catch { return null; }
}

async function main() {
    for (;;) {
        try {
            const proc = await readProcess();
            if (!proc) console.warn(`[Monitor] No pm2 process named "${BOT_NAME}".`);
            else if (shouldRestart({ proc, beat: readHeartbeat(), now: Date.now() })) {
                console.warn('[Monitor] No heartbeat from the bot. Restarting it.');
                await run('pm2', ['restart', BOT_NAME], { timeout: 30000 });
            }
        } catch (e) {
            console.error('[Monitor] Check failed:', e.message);
        }
        await new Promise(resolve => setTimeout(resolve, CHECK_MS));
    }
}

if (process.env.MONITOR_NO_MAIN !== '1') main();

module.exports = { shouldRestart };
