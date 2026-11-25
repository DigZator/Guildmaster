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

    // Loads the JSON data from the file, or returns the default value if the file is missing or malformed
    function load() {
        ensureDir();

        if (!fs.existsSync(filePath)) {
            const initial = cloneDefault();
            save(initial);
            return initial;
        }

        // Read and parse the JSON file, handling errors
        try {
            const raw = fs.readFileSync(filePath, 'utf8');
            return JSON.parse(raw);
        } catch (err) {
            console.error(`[jsonStore] ${filePath} is missing or malformed, using default value:`, err.message);
            return cloneDefault();
        }
    }

    // Saves the JSON data to the file, using a temporary file to avoid corruption
    function save(data) {
        ensureDir();
        const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
        try {
            fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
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
