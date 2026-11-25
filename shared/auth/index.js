const { can, getPolicy, knownPolicies, validate } = require('./check');
const { POLICIES, COMBINE_MODES } = require('./policies');
const { CHANNEL_ENV, currentChannelIds } = require('./channels');
const roleVars = require('../../core/roleVars');

// Single point of access for all auth-related functionality
module.exports = {
    can, getPolicy, knownPolicies, validate,
    POLICIES, COMBINE_MODES, CHANNEL_ENV, currentChannelIds,
    ROLE_VARS: roleVars.ROLE_VARS, roleId: roleVars.roleId, 
    missingRoles: roleVars.missingRoles, reportMissingRoles: roleVars.report,
};
