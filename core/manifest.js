// ─── Manifest shape ───
// Helpers for writing a feature manifest. A manifest is what a feature hands to the registry:
//
//   {
//     name: 'config',                                   // for error messages
//     commands: [{ name, policy, handler, denied?, subcommands?, autocomplete? }],
//     buttons:     { exact: { id: route }, prefix: { prefix: route } },
//     modals:      { exact: {...}, prefix: {...} },
//     selects:     { exact: {...}, prefix: {...} },     // string select menus
//     userSelects: { exact: {...}, prefix: {...} },
//     init?: (client) => void,                          // schedulers, watchers (core/boot.js calls it once at startup)
//   }

// ─── Route builders ───

// Builds one route for a single handler and returns { policy, handler, ...options }.
function route(policy, handler, options = {}) {
    // Policy is a required argument, so 'open' is always a visible decision, never a default
    // `denied` is the text shown to someone who fails the policy (each route keeps its current wording for now)
    // `falseMeansUnhandled` marks the one modal handler that returns false to say "not mine"
    // `gate` records where the permission check still lives inside the handler; tests check it, the router never enforces it
    // The router enforces `policy` only; a route-level `channels` restriction is reserved for later (refactor plan, section 6)
    return { policy, handler, ...options };
}

// Wrap a whole { id: handler } table (what the existing button files export as `exact` / `prefix`).
function routes(policy, table, options = {}) {
    // Turn the table into entries so each handler can be wrapped, then rebuild the object with the same ids
    return Object.fromEntries(Object.entries(table).map(([id, handler]) => [id, route(policy, handler, options)]));
}

// ─── Exports ───
module.exports = { route, routes };