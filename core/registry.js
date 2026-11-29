// ─── Imports ───
const { getPolicy } = require('../shared/auth');

// ─── Constants ───

// Maps each manifest key to the interaction kind used in route tables and error messages
const ROUTE_KINDS = Object.freeze({ buttons: 'button', modals: 'modal', selects: 'select', userSelects: 'userSelect' });

// ─── Validation helpers ───

// Checks a spec's documentary `gate` and records any problem, returning nothing.
function checkGate(where, spec, problems) {
    // Gate is optional, so a missing one is fine
    if (spec.gate === undefined) return;
    if (typeof spec.gate !== 'string') { problems.push(`${where}: gate must be a string`); return; }
    // 'own:' gates describe a custom check, so there is no policy to look up
    if (spec.gate.startsWith('own:')) return;
    // getPolicy throws on unknown names, which is how a bad gate is detected
    try { getPolicy(spec.gate); } catch { problems.push(`${where}: unknown gate "${spec.gate}"`); }
}

// Checks one route's gate, handler and policy and records problems, returning nothing.
function checkRoute(where, spec, problems) {
    // Gate is checked first so it is reported even when the handler is missing
    if (spec) checkGate(where, spec, problems);
    if (!spec || typeof spec.handler !== 'function') { problems.push(`${where}: no handler function`); return; }
    // A missing policy is an error so 'open' is always a deliberate choice
    if (typeof spec.policy !== 'string') { problems.push(`${where}: no policy (write 'open' if it really is open to everyone)`); return; }
    try { getPolicy(spec.policy); } catch { problems.push(`${where}: unknown policy "${spec.policy}"`); }
}

// ─── Registration ───

// Adds one manifest's exact and prefix routes for a kind to its table, recording clashes and problems.
function addCustomIdRoutes(table, kind, owner, def, problems) {
    // Exact and prefix share the same checks, so both are walked in one loop
    for (const [type, map] of [['exact', def.exact], ['prefix', def.prefix]]) {
        for (const [id, spec] of Object.entries(map || {})) {
            const where = `${owner} ${kind} ${type} "${id}"`;
            checkRoute(where, spec, problems);
            if (type === 'exact') {
                // Two owners for one id would make the winner depend on load order
                if (table.exact.has(id)) problems.push(`${where}: already registered by ${table.exact.get(id).owner}`);
                else table.exact.set(id, { ...spec, owner });
            } else {
                // Prefixes live in an array, so a duplicate is found by searching it
                const clash = table.prefix.find(p => p.id === id);
                if (clash) problems.push(`${where}: already registered by ${clash.owner}`);
                else table.prefix.push({ ...spec, id, owner });
            }
        }
    }
}

// Flags prefixes that shadow each other or exact ids, so at most one route can match.
function checkOverlaps(table, kind, problems) {
    const prefixes = table.prefix.map(p => p.id);
    // A prefix that starts with another prefix would match both, leaving order to decide
    for (const a of table.prefix) {
        for (const b of table.prefix) {
            if (a !== b && a.id !== b.id && a.id.startsWith(b.id)) {
                problems.push(`${kind} prefix "${a.id}" (${a.owner}) is also matched by the shorter prefix "${b.id}" (${b.owner}); the order would decide which one runs`);
            }
        }
    }
    // An exact id that a prefix also matches would be ambiguous too
    for (const id of table.exact.keys()) {
        const hit = prefixes.find(p => id.startsWith(p));
        if (hit) problems.push(`${kind} exact "${id}" (${table.exact.get(id).owner}) also starts with the prefix "${hit}"`);
    }
}

// Validates one command with its subcommands and autocompletes, then registers it, returning nothing.
function addCommand(commands, owner, cmd, problems) {
    const where = `${owner} command "${cmd?.name}"`;
    // Without a name the command can't be keyed or reported
    if (!cmd || !cmd.name) { problems.push(`${owner}: a command has no name`); return; }
    checkRoute(where, cmd, problems);
    // A duplicate is skipped so the first owner's entry is kept
    if (commands.has(cmd.name)) { problems.push(`${where}: already registered by ${commands.get(cmd.name).owner}`); return; }
    // Subcommands need their own policy; they have no handler of their own to check here
    for (const [key, spec] of Object.entries(cmd.subcommands || {})) {
        if (spec) checkGate(`${where} subcommand "${key}"`, spec, problems);
        if (!spec || typeof spec.policy !== 'string') problems.push(`${where} subcommand "${key}": no policy`);
        else { try { getPolicy(spec.policy); } catch { problems.push(`${where} subcommand "${key}": unknown policy "${spec.policy}"`); } }
    }
    // Autocomplete entries are numbered from 1 so messages match what a reader counts
    (cmd.autocomplete || []).forEach((entry, i) => {
        const at = `${where} autocomplete #${i + 1}`;
        checkGate(at, entry, problems);
        if (typeof entry.handle !== 'function') problems.push(`${at}: no handle function`);
        if (typeof entry.policy !== 'string') problems.push(`${at}: no policy`);
        else { try { getPolicy(entry.policy); } catch { problems.push(`${at}: unknown policy "${entry.policy}"`); } }
    });
    commands.set(cmd.name, { ...cmd, owner });
}

// ─── Registry building ───

// Builds the registry. Returns { problems, registry }; registry is null when there are problems.
function inspect(manifests) {
    // Problems are collected, not thrown, so one run shows everything that needs fixing
    const problems = [];
    // One exact map and one prefix list per route kind
    const tables = Object.fromEntries(Object.values(ROUTE_KINDS).map(kind => [kind, { exact: new Map(), prefix: [] }]));
    const commands = new Map();
    const inits = [];

    for (const manifest of manifests) {
        // Unnamed manifests still get a label so their problems can be traced
        const owner = manifest?.name || '(unnamed manifest)';
        for (const cmd of manifest.commands || []) addCommand(commands, owner, cmd, problems);
        for (const [key, kind] of Object.entries(ROUTE_KINDS)) {
            if (manifest[key]) addCustomIdRoutes(tables[kind], kind, owner, manifest[key], problems);
        }
        if (manifest.init) inits.push({ owner, init: manifest.init });
    }
    // Overlaps are checked after loading because they depend on every manifest's routes
    for (const [kind, table] of Object.entries(tables)) checkOverlaps(table, kind, problems);

    // No registry is handed out when anything is wrong, so a broken one can't be used
    return { problems, registry: problems.length ? null : { commands, tables, inits } };
}

// The load-time gate: any problem is a startup error that lists all of them.
function createRegistry(manifests) {
    const { problems, registry } = inspect(manifests);
    // Thrown as one error so the full list shows in a single startup failure
    if (problems.length) throw new Error(`[registry] ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`);
    return registry;
}

// ─── Lookup ───

// Exact id first, then the prefix; the overlap check guarantees at most one prefix can match.
function findCustomIdRoute(registry, kind, id) {
    const table = registry.tables[kind];
    return table.exact.get(id) ?? table.prefix.find(p => id.startsWith(p.id));
}

// ─── Exports ───
module.exports = { createRegistry, inspect, findCustomIdRoute, ROUTE_KINDS };