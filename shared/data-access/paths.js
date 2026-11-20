// Where the bot keeps its files. Every live state file is reached through statePath(), every tracked static data file
// through staticDataPath(), so the state folder can move without touching the features.
//
// The state folder is, in this order:
//   1. GUILDMASTER_STATE_DIR, when it is set;
//   2. <project>/state, when that folder exists;
//   3. <project>/data (today's folder; the fallback, so a deploy can never boot against a state folder that was never made).
// Static files that are tracked in git (downtimeBlueprints.json, downtimeQuotes.json, gameFields.json, channels.js) stay in <project>/data.
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

function isDirectory(p) {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function resolveStateDir({ env = process.env, root = ROOT, exists = isDirectory } = {}) {
    if (env.GUILDMASTER_STATE_DIR) return path.resolve(env.GUILDMASTER_STATE_DIR);
    const state = path.join(root, 'state');
    return exists(state) ? state : path.join(root, 'data');
}

const STATE_DIR = resolveStateDir();

function statePath(...parts) {
    return path.join(STATE_DIR, ...parts);
}

function staticDataPath(...parts) {
    return path.join(ROOT, 'data', ...parts);
}

module.exports = { statePath, staticDataPath, resolveStateDir, STATE_DIR };
