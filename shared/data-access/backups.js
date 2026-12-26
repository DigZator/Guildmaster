const fs = require('fs');
const path = require('path');
const { STATE_DIR } = require('./paths');
const { reportError } = require('../utilities/errorReporter');

const EVERY_MS = 6 * 60 * 60 * 1000;
const KEEP = 28;   // one week

// Returns the names of damaged files.
function backupState({ dir = STATE_DIR, now = new Date(), keep = KEEP, copyTo = process.env.BACKUP_COPY_DIR } = {}) {
    const root = path.join(dir, 'backups');
    const target = path.join(root, now.toISOString().replace(/[:.]/g, '-'));
    const damaged = [];
    fs.mkdirSync(target, { recursive: true });

    for (const name of fs.readdirSync(dir)) {
        if (!name.endsWith('.json') || name === 'heartbeat.json') continue;
        try {
            const text = fs.readFileSync(path.join(dir, name), 'utf8');
            JSON.parse(text);
            fs.writeFileSync(path.join(target, name), text);
        } catch {
            damaged.push(name);
        }
    }

    // A second copy somewhere else (another disk or a synced folder) survives the loss of this disk
    if (copyTo) {
        try { fs.cpSync(target, path.join(copyTo, path.basename(target)), { recursive: true }); }
        catch (err) { console.error('[Backups] Could not write the second copy:', err.message); }
    }

    // While damaged keep every backup, last good copy is not pruned
    if (!damaged.length) {
        const old = fs.readdirSync(root).sort().slice(0, -keep);
        for (const name of old) fs.rmSync(path.join(root, name), { recursive: true, force: true });
    }
    return damaged;
}

function startBackups(client) {
    const run = async () => {
        try {
            const damaged = backupState();
            if (damaged.length) {
                await reportError(client, /** @type {any} */ ({ scope: '[Backups]', message: 'Damaged data files: restore them from the backups folder', error: new Error(damaged.join(', ')) }));
            }
        } catch (err) {
            console.error('[Backups] Failed:', err);
        }
    };
    client.once('clientReady', () => {
        run();
        setInterval(run, EVERY_MS).unref();
    });
}

module.exports = { startBackups, backupState };
