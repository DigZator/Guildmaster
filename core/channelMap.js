const { statePath } = require('../shared/data-access/paths');
const { MAPPINGS } = require('./mappings');
const { createJsonStore } = require('../shared/data-access/jsonStore');

// ─── Config ─────────────────────────────────────────────────────────────────
// Matches a 17-20 digit Discord snowflake ID
const SNOWFLAKE = /^\d{17,20}$/;
// No-op logger for read-only lookups
const QUIET = /** @type {any} */ ({ log() {}, warn() {} });

// ─── Store ──────────────────────────────────────────────────────────────────
let defaultStoreInstance;

// Lazily creates the JSON store for /config channel overrides
function defaultStore() {
    if (!defaultStoreInstance) defaultStoreInstance = createJsonStore(statePath('channelMap.json'), /** @type {any} */ ({ channels: {} }));
    return defaultStoreInstance;
}

// Swaps in a test store so tests never touch data/
function useStore(store) { defaultStoreInstance = store; }

// ─── Mapping rules ──────────────────────────────────────────────────────────
const byKey = (mappings, key) => mappings.find(m => m.key === key) || null;
const isSettable = (m) => Boolean(m) && !m.gate && !m.managed;
const settableMappings = (mappings = MAPPINGS) => mappings.filter(isSettable);

// Returns a refusal reason for keys /config cannot change, or null if allowed
function refusalFor(key, mappings = MAPPINGS) {
    const m = byKey(mappings, key);
    if (!m) return `\`${key}\` is not a known mapping.`;

    // Permission gates stay in .env to protect access control
    if (m.gate) return `\`${key}\` is a permission gate, so it can only be changed in .env.`;

    // Managed mappings have dedicated commands that explain how to update them
    if (m.managed) return `\`${key}\` is managed by another command. ${m.fix}`;
    return null;
}

// ─── Reading ────────────────────────────────────────────────────────────────
// Loads the channels map, treating missing or malformed data as empty
function readFile(store) {
    const raw = store.load();
    return raw && typeof raw === 'object' && raw.channels && typeof raw.channels === 'object' ? raw.channels : {};
}

// Returns valid, settable channel mappings and logs invalid entries
function readEntries({ store = defaultStore(), mappings = MAPPINGS, log = console } = {}) {
    const entries = {};
    for (const [key, entry] of Object.entries(readFile(store))) {
        // Support both legacy bare ID strings and { id, by, at } objects
        const id = typeof entry === 'string' ? entry : entry?.id;
        const problem = refusalFor(key, mappings) || (SNOWFLAKE.test(String(id ?? '')) ? null : `\`${key}\` has an invalid channel id in data/channelMap.json.`);

        // Skip bad entries rather than failing the whole file load
        if (problem) { log.warn(`[channelMap] Ignoring ${key}: ${problem.replace(/`/g, '')}`); continue; }
        entries[key] = { id: String(id), by: entry?.by ?? null, at: entry?.at ?? null };
    }
    return entries;
}

// ─── Startup ────────────────────────────────────────────────────────────────
// Tracks values overridden at startup and their original .env values
let boot = { applied: {}, original: {} };

// Applies saved mappings over process.env after dotenv loads
function applyToEnv({ env = process.env, store = defaultStore(), mappings = MAPPINGS, log = console } = {}) {
    boot = { applied: {}, original: {} };
    let entries;

    // Fall back to .env if the store cannot be read
    try { entries = readEntries({ store, mappings, log }); }
    catch (err) { log.warn(`[channelMap] Could not read data/channelMap.json, using .env only: ${err.message}`); return boot; }
    for (const [key, entry] of Object.entries(entries)) {
        // Save the original value before overriding process.env
        boot.original[key] = env[key];
        boot.applied[key] = entry.id;
        env[key] = entry.id;
    }
    const count = Object.keys(boot.applied).length;
    if (count) log.log(`[channelMap] ${count} mapping(s) set by /config override .env: ${Object.keys(boot.applied).join(', ')}`);
    return boot;
}

function getBootState() { return boot; }

// ─── Reporting ──────────────────────────────────────────────────────────────
// Compares active, saved, and next-restart values for a mapping key
function describe(key, { env = process.env, store = defaultStore(), mappings = MAPPINGS, log = QUIET } = {}) {
    const running = env[key] || null;

    // Use QUIET by default so status checks do not log warnings repeatedly
    const saved = readEntries({ store, mappings, log })[key] || null;

    // Fall back to the pre-override value when a mapping was applied at boot
    const original = key in boot.original ? (boot.original[key] || null) : running;
    const next = saved ? saved.id : original;
    return {
        key,
        running,
        runningSource: boot.applied[key] ? 'config' : (running ? 'env' : 'unset'),
        saved,
        next,
        nextSource: saved ? 'config' : (next ? 'env' : 'unset'),
        // Flag when a restart is needed for the saved value to take effect
        pending: (next || null) !== running,
    };
}

// ─── Writing ────────────────────────────────────────────────────────────────
// Mutates a shallow copy of channels and writes it back
function save(store, mutate) {
    const raw = store.load();
    const channels = raw && typeof raw === 'object' && raw.channels && typeof raw.channels === 'object' ? { ...raw.channels } : {};
    mutate(channels);
    store.save({ channels });
}

// Saves a channel override for /config; takes effect on next restart
function setMapping(key, id, by, { store = defaultStore(), mappings = MAPPINGS, now = () => new Date().toISOString() } = {}) {
    const refusal = refusalFor(key, mappings);
    if (refusal) throw new Error(refusal);
    if (!SNOWFLAKE.test(String(id))) throw new Error('That is not a valid channel id.');

    // Record author and timestamp for audit history
    save(store, (channels) => { channels[key] = { id: String(id), by: by ?? null, at: now() }; });
}

// Removes a saved override so the next start uses .env
function clearMapping(key, { store = defaultStore(), mappings = MAPPINGS } = {}) {
    const refusal = refusalFor(key, mappings);
    if (refusal) throw new Error(refusal);
    let had = false;

    // Track prior existence so callers know if a saved value was removed
    save(store, (channels) => { had = key in channels; delete channels[key]; });
    return had;
}

module.exports = { useStore, applyToEnv, getBootState, describe, readEntries, setMapping, clearMapping, settableMappings, refusalFor, isSettable, SNOWFLAKE };