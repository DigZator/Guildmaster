// ─── Definitions ───

// Field guide for each entry below:
// key: env var name and unique id; tier: 'core' (error when unset) or 'feature' (warning when unset)
// usedBy: where the role is used; effect: what happens when the variable is unset
const definitions = [
    // Core role: the admin checks depend on it
    { key: 'ADMINS_ROLE_ID', tier: 'core', usedBy: 'bot admin checks, The Long Rest moderation, verification staff, ticket viewers, /create_campaign', effect: 'the role-only admin checks (botAdmin, botChannelAdmin) deny everyone, /create_campaign refuses to run, and the control/league channel checks still work' },

    // Staff and command roles
    { key: 'GRV_ROLE_ID', tier: 'feature', usedBy: 'the grv check (/direct_line), Grievance tickets, verification staff', effect: 'the grv check denies everyone and Grievance tickets have no viewer role' },
    { key: 'CMD_ROLE_ID', tier: 'feature', usedBy: 'the cmd check (/channel_file file and its buttons)', effect: 'the cmd check denies everyone' },
    { key: 'DM_ROLE_ID', tier: 'feature', usedBy: '/leaguedm quest checks, /create_campaign', effect: 'DM checks deny everyone and /create_campaign refuses to run' },

    // The Long Rest and verification roles
    { key: 'CLERK_OF_MORTAL_AFFAIRS_ROLE_ID', tier: 'feature', usedBy: 'The Long Rest moderation', effect: 'only the admin role can moderate The Long Rest' },
    { key: 'CLANKERS_ROLE_ID', tier: 'feature', usedBy: 'verification staff, /create_campaign', effect: 'Clankers are not treated as verification staff and /create_campaign refuses to run' },

    // Member roles
    { key: 'ADVENTURER_ROLE_ID', tier: 'feature', usedBy: '/verification, /create_campaign, /the_long_rest add, /keep_alive', effect: '/verification needs the role passed in by hand, /create_campaign refuses to run and /the_long_rest add and /keep_alive deny everyone' },
    { key: 'LEAGUE_PLAYERS_ROLE_ID', tier: 'feature', usedBy: '/league create (grants it) and every /league command, button and form', effect: 'new league members are not given the player role, and only admins can use /league' },

    // Ping-only roles: nothing breaks when unset
    { key: 'INVENTORY_ROLE_ID', tier: 'feature', usedBy: 'physical asset tickets', effect: 'physical asset tickets ping nobody' },
    { key: 'TLR_MOD_PING_ROLE_ID', tier: 'feature', usedBy: 'The Long Rest submissions', effect: 'new memorial submissions do not ping a mod role' },
];

// ─── Frozen list ───

// Holds the frozen role definitions, with each entry copied so the originals stay editable
const ROLE_VARS = Object.freeze(definitions.map(entry => Object.freeze({ ...entry })));

// ─── Lookup ───

// Returns the env value for a registered role key, or undefined when it is unset.
function roleId(key, env = process.env) {
    // Unregistered keys throw so a typo can't silently read an unchecked variable
    if (!ROLE_VARS.some(entry => entry.key === key)) throw new Error(`roleId: "${key}" is not a registered role variable (add it to core/roleVars.js)`);
    return env[key];
}

// Returns the definitions whose env variable is not set.
function missingRoles(env = process.env) {
    return ROLE_VARS.filter(entry => !env[entry.key]);
}

// ─── Reporting ───

// Builds the multi-line report text for the missing roles and returns it.
function formatReport(missing) {
    const lines = missing.map(entry => `  - ${entry.key} (${entry.tier}): ${entry.effect}.`);
    return `[roleCheck] ${missing.length} of ${ROLE_VARS.length} role variables are not set in .env:\n${lines.join('\n')}`;
}

// Logs any missing roles and returns the missing list.
function report(log = console, env = process.env) {
    const missing = missingRoles(env);

    // Nothing to log when every role is set
    if (!missing.length) return missing;
    const text = formatReport(missing);

    // A missing core role is an error; feature roles only warn
    if (missing.some(entry => entry.tier === 'core')) log.error(text); else log.warn(text);
    return missing;
}

// ─── Exports ───
module.exports = { ROLE_VARS, roleId, missingRoles, formatReport, report };