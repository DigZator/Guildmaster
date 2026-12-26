/**
 * Usage:
 *   const { createJsonStore } = require('./jsonStore');
 *   const store = createJsonStore(statePath('foo.json'), []);   // statePath is in ./paths
 *   const items = store.load();
 *   store.save(items);
 */

const fs = require('fs');
const path = require('path');

// Creates a JSON store that reads/writes to a file, with default value and error handling
function createJsonStore(filePath, defaultValue = []) {
    // Deep clone the default value to avoid accidental mutations
    function cloneDefault() {
        return JSON.parse(JSON.stringify(defaultValue));
    }

    // Ensures the directory for the file exists, creating it if necessary
    function ensureDir() {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    }

    // Returns the parsed file, or throws if it exists but cannot be read. A damaged file is never treated as empty.
    function read() {
        try {
            return JSON.parse(fs.readFileSync(filePath, 'utf8'));
        } catch (err) {
            const error = Object.assign(new Error(`[jsonStore] ${filePath} is damaged or unreadable (${err.message}). Restore it from the backups folder.`), { code: 'STORE_DAMAGED' });
            throw error;
        }
    }

    // Loads the JSON data from the file. A missing file is created with the default value.
    function load() {
        ensureDir();

        if (!fs.existsSync(filePath)) {
            const initial = cloneDefault();
            save(initial);
            return initial;
        }

        return read();
    }

    // Saves the JSON data to the file, using a temporary file to avoid corruption
    function save(data) {
        ensureDir();
        if (fs.existsSync(filePath)) read();   // refuse to overwrite a damaged file
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        try {
            // Flush to disk before the rename, so a power cut cannot leave an empty file behind
            fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), { encoding: 'utf8', flush: true });
            fs.renameSync(tmpPath, filePath);
        } catch (err) {
            console.error(`[jsonStore] Failed to write ${filePath}:`, err.message);
            try { fs.unlinkSync(tmpPath); } catch { /* best effort cleanup */ }
            throw err;
        }
    }

    return { load, save };
}

module.exports = { createJsonStore };
