// ─── Imports ───

const { routes } = require('../../core/manifest'); // Builds a button route map with one access policy applied to every handler
const archive = require('./command'); // /archive handler
const archiveConfig = require('./configCommand'); // /archive-config handler
const archiveButtons = require('./buttons'); // Button handlers, split into exact and prefix maps

// ─── Helpers ───

// Wraps a command handler with the admin-only policy so both commands share one gate; returns the manifest entry.
// Enforced by the router; the refusal is the router's default text, which is what each handler used to say.
const admin = (name, handler) => ({ name, policy: 'admin', handler }); // name: slash command name; handler: function the router runs once the policy passes

// ─── Feature manifest ───

module.exports = {
    name: 'archive', // Feature name the router and boot use to identify this module
    commands: [ // Slash commands this feature handles
        admin('archive', archive),
        admin('archive-config', archiveConfig),
    ],
    buttons: {
        exact: routes('open', archiveButtons.exact), // Matched on the full customId; 'open' lets anyone use it, which only covers the harmless cancel button
        // archive_confirm_*: Admins only, enforced by the router (a deliberate change, plan item 15).
        prefix: routes('admin', archiveButtons.prefix), // Matched on the customId prefix
    },
};