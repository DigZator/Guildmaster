const { routes } = require('../../core/manifest');
const direct_line = require('./command');
const directLine = require('./buttons');

module.exports = {
    name: 'directLine',
    // The command is enforced by the router (Grievance role only; the Admins role does not pass).
    commands: [{ name: 'direct_line', policy: 'grv', denied: '❌ Only the Grievance team can use this command.', handler: direct_line }],
    // The dl: buttons check that the record exists BEFORE the Grievance check, so their check stays in the handler.
    buttons: { prefix: routes('open', directLine.prefix, { gate: 'grv' }) },
};
