// The public file of the league feature (plan section 3, rule 1). Other code imports only this.
// help is plain data and light to load: the /help data loads it at boot and it must not start anything.
module.exports = {
    // The /help families of the three league groups, in order.
    help: require('./help'),
    // The /league, /leagueadmin and /leaguedm command definitions. Loaded on first use, because the class choices of
    // /league starter-items are read from 5etools-src on disk when they load, and only deploy-commands.js needs them.
    get definitions() { return require('./definitions').definitions; },
    // The routes (policy, handler) of the three league commands and the league buttons, modals and selects. Loaded on first
    // use, because it loads the handlers and the exports above must stay light.
    get manifest() { return require('./manifest'); },
    // Cached lists for autocomplete; index.js loads them once the bot is ready.
    get suggestions() { return require('./suggestions'); },
};
