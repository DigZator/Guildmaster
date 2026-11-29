// ─── Public API ───

// The one public file of the archive feature (plan section 3, rule 1). Other code imports only this.
module.exports = {
    // definitions and help are plain data and light to load: deploy-commands.js and the /help data load them and must not
    // start anything.
    definitions: require('./definitions').definitions, // Slash command builders, loaded eagerly
    help: require('./help'), // Help text data for /help, loaded eagerly
    // The routes (policy, handler) of /archive, /archive-config and the archive buttons. Loaded on first use, because it
    // loads the handlers and the exports above must stay light.
    // Returns the feature manifest the router registers, loading the handlers only when it is first read.
    get manifest() { return require('./manifest'); },
};