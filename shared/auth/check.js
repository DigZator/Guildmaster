const { POLICIES, COMBINE_MODES } = require('./policies');
const { CHANNEL_ENV, channelIdsFor, currentChannelIds } = require('./channels');
const { ROLE_VARS } = require('../../core/roleVars');
const { PermissionFlagsBits } = require('discord.js');

// Returns the names of all known policies, for error messages.
function knownPolicies() {
    return Object.keys(POLICIES);
}

// An unknown policy name is a programming error, so it throws instead of silently denying everyone.
function getPolicy(name) {
    const policy = POLICIES[name];
    if (!policy) throw new Error(`[auth] Unknown policy "${name}". Known policies: ${knownPolicies().join(', ')}.`);
    return policy;
}

// Returns the role IDs for the given list of role variables.
function roleIdsFor(keys, env = process.env) {
    return keys.map(key => env[key]).filter(Boolean); // filter out undefined/null
}

// Returns the effective combine mode for this policy
function effectiveCombine(policy, env = process.env) {
    if (!policy.modeEnv) return policy.combine;
    const configured = env[policy.modeEnv] || policy.combine;
    return COMBINE_MODES.includes(configured) ? configured : 'channel';
}

// Checks where the caller has any of the roles listed in the policy
function hasRole(interaction, policy, env) {
    const roleIds = roleIdsFor(policy.who, env);
    if (roleIds.length === 0) return false;
    return interaction?.member?.roles?.cache?.some(role => roleIds.includes(role.id)) ?? false;
}

// Checks where the caller has any of the permissions listed in the policy
function hasPermission(interaction, policy) {
    const perms = interaction?.memberPermissions;
    if (!perms || typeof perms.has !== 'function') return false;
    return policy.permissions.some(name => perms.has(name));
}

// Checks whether the interaction is in any of the channels listed in the policy
function inChannel(interaction, policy, env) {
    const channels = channelIdsFor(policy.where, env);
    return currentChannelIds(interaction).some(id => channels.includes(id));
}

// Returns true if the interaction is allowed by the policy, false otherwise.
function can(policyName, interaction, env = process.env) {
    const policy = getPolicy(policyName);
    if (policy.permissions.length > 0 && hasPermission(interaction, policy)) return true;
    switch (effectiveCombine(policy, env)) {
        case 'open':
            return true;
        case 'role':
            return hasRole(interaction, policy, env);
        case 'either':
            return hasRole(interaction, policy, env) || inChannel(interaction, policy, env);
        case 'both':
            return hasRole(interaction, policy, env) && inChannel(interaction, policy, env);
        case 'channel':
        default:
            return inChannel(interaction, policy, env);
    }
}

// Validates a given policy set
function validate(policies = POLICIES, env = process.env) {
    const problems = [];
    const registered = new Set(ROLE_VARS.map(entry => entry.key));
    // Check each policy for problems
    for (const policy of Object.values(policies)) {
        // Checking for missing role variables - defined in core/roleVars.js
        for (const key of policy.who) {
            if (!registered.has(key)) problems.push(`policy "${policy.name}" uses role variable ${key}, which is not in core/roleVars.js`);
        }

        // Checking for missing channel keys - defined in shared/auth/channels.js
        for (const key of policy.where) {
            if (!CHANNEL_ENV[key]) problems.push(`policy "${policy.name}" uses unknown channel key "${key}"`);
        }

        // Checking for unknown Discord permissions - defined in discord.js
        for (const name of policy.permissions ?? []) {
            if (!(name in PermissionFlagsBits)) problems.push(`policy "${policy.name}" uses unknown Discord permission "${name}"`);
        }

        // Checking for unknown combine modes - defined in shared/auth/combineModes.js
        if (policy.combine !== 'open' && !COMBINE_MODES.includes(policy.combine)) {
            problems.push(`policy "${policy.name}" has unknown combine mode "${policy.combine}"`);
        }

        // Checking for unknown combine modes in the environment variable - defined in shared/auth/combineModes.js
        if (policy.modeEnv && env[policy.modeEnv] && !COMBINE_MODES.includes(env[policy.modeEnv])) {
            problems.push(`${policy.modeEnv}="${env[policy.modeEnv]}" is not one of ${COMBINE_MODES.join('/')}; the check falls back to channel-only`);
        }
    }
    return problems;
}

module.exports = { can, getPolicy, knownPolicies, validate };
