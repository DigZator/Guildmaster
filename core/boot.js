const { createRegistry } = require('./registry');
const { createRouter } = require('./router');

// Interaction kinds that are handled by the registry/router instead of the legacy handlers
const MIGRATED = ['select', 'userSelect', 'modal', 'button', 'command'];

// Wires the feature registry and interaction router into `client`, then runs each feature's init hook (unless `start` is false)
function boot(client, { start = true } = {}) {
    // Collect every feature's routes and init hooks into one registry
    const registry = createRegistry(require('../features'));
    // Install the router so it only takes over the migrated interaction kinds
    createRouter(registry, { only: MIGRATED }).install(client);
    // Run feature setup (timers, listeners, etc.); tests pass start: false to skip side effects
    if (start) for (const { init } of registry.inits) init(client);
}
// Expose the migrated list so other modules and tests can see which kinds the router owns
boot.MIGRATED = MIGRATED;

module.exports = boot;