const { route, routes } = require('../../core/manifest');
const verification = require('./command');
const verificationButtons = require('./buttons');

const ownVerify = { gate: 'own: roles and Discord permissions (features/verification/service.js)' };

module.exports = {
    name: 'verification',
    init,   // see the bottom of this file
    // Enforced by the router: the Admins role in the control channel, OR the Discord Administrator permission from
    // anywhere (plan item 11; anyone Discord lets administer the server has always passed). The refusal text is the command's own.
    commands: [{ name: 'verification', policy: 'admin_ctrl_or_discord_admin', denied: '❌ You don\'t have permission to run this.', handler: verification }],
    buttons: {
        exact: routes('open', verificationButtons.exact, ownVerify),
        prefix: {
            ...routes('open', verificationButtons.prefix, ownVerify),
            // The pager of /verification pending: same rule as the command, its own refusal text.
            'verification:pending:': route('admin_or_discord_admin', verificationButtons.prefix['verification:pending:'], { denied: '❌ You don\'t have permission to do that.' }),
        },
    },
    modals: { exact: { 'verification:modal': route('open', (i, c) => require('./buttons').handleModalSubmit(i, c), ownVerify) } },
};

// Starts what this feature runs by itself (listeners, schedulers, watchers). core/boot.js calls it once when the bot starts;
// the modules load only then, so loading the manifest (tests, deploy tooling) starts nothing.
function init(client) {
    require('./watcher').init(client);
}
