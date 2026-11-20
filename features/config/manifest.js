const { routes } = require('../../core/manifest');
const config = require('./command');
const configButtons = require('./buttons');
const configCommand = require('./configCommand');

module.exports = {
    name: 'config',
    init,   // see the bottom of this file
    commands: [{
        // Enforced by the router (Admins role in the control channel, plan item 11), with the router's default refusal text.
        name: 'config', policy: 'admin_ctrl', handler: config,
        // Enforced by the router: anyone who does not pass is offered an empty list.
        autocomplete: [{ name: 'key', policy: 'admin_ctrl', handle: (i) => configCommand.autocomplete(i) }],
    }],
    buttons: { prefix: routes('open', configButtons.prefix, { gate: 'admin_ctrl' }) },
};

// Starts what this feature runs by itself (listeners, schedulers, watchers). core/boot.js calls it once when the bot starts;
// the modules load only then, so loading the manifest (tests, deploy tooling) starts nothing.
function init(client) {
    require('../../core/mappingCheck').init(client);
}
