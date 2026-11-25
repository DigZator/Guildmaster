const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');

// Returns true if the path exists and is a directory, false otherwise.
function isDirectory(p) {
    try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

// Returns the path to the state folder, as described above.
function resolveStateDir({ env = process.env, root = ROOT, exists = isDirectory } = {}) {
    if (env.GUILDMASTER_STATE_DIR) return path.resolve(env.GUILDMASTER_STATE_DIR);
    const state = path.join(root, 'state');
    return exists(state) ? state : path.join(root, 'data');
}

// The state folder is where the app stores its state, such as the cache and the JSON store. 
// It is either the "state" folder in the root of the project, or the "data" folder if "state" does not exist.
const STATE_DIR = resolveStateDir();

// Returns the path to a file or folder in the state folder.
function statePath(...parts) {
    return path.join(STATE_DIR, ...parts);
}

// Returns the path to a file or folder in the static data folder, which is always "data" in the root of the project.
function staticDataPath(...parts) {
    return path.join(ROOT, 'data', ...parts);
}

module.exports = { statePath, staticDataPath, resolveStateDir, STATE_DIR };
