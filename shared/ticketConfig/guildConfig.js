const { statePath } = require('../data-access/paths');
const { createJsonStore } = require('../data-access/jsonStore');

// Persistent store for ticket guild channel, category, and dashboard IDs.
const configStore = createJsonStore(statePath('ticketGuildConfig.json'), {
    categoryId: null,
    grvCategoryId: null,
    logChannelId: null,
    grvLogChannelId: null,
    dashboardChannelId: null,
    dashboardMessageId: null,
});

// Maps ticket groups to their stored category ID property names.
const CATEGORY_GROUP_KEYS = {
    normal: 'categoryId',
    grv: 'grvCategoryId',
};

// Maps ticket groups to their stored log channel ID property names
const LOG_CHANNEL_GROUP_KEYS = {
    normal: 'logChannelId',
    grv: 'grvLogChannelId',
};

// Returns the configured category ID for `group`, falling back to `normal` when `group` is unrecognized.
function getConfig() {
    const stored = configStore.load();
    return {
        ...stored,
        categoryId: stored.categoryId || process.env.TICKET_CATEGORY_ID || null,
        grvCategoryId: stored.grvCategoryId || process.env.GRV_TICKET_CATEGORY_ID || null,
        logChannelId: stored.logChannelId || process.env.TICKET_LOG_CHANNEL_ID || null,
        grvLogChannelId: stored.grvLogChannelId || process.env.GRV_TICKET_LOG_CHANNEL_ID || null,
    };
}

// Returns the configured category ID for `group`, falling back to `normal` when `group` is unrecognized.
function getCategoryIdForGroup(group) {
    const config = getConfig();
    const key = CATEGORY_GROUP_KEYS[group] || CATEGORY_GROUP_KEYS.normal;
    return config[key] || null;
}

// Returns the configured log channel ID for `group`, falling back to `normal` when `group` is unrecognized.
function getLogChannelIdForGroup(group) {
    const config = getConfig();
    const key = LOG_CHANNEL_GROUP_KEYS[group] || LOG_CHANNEL_GROUP_KEYS.normal;
    return config[key] || null;
}

// Merges `patch` into the current stored config, saves it to disk, and returns the updated state.
function setConfig(patch) {
    const current = configStore.load();
    const next = { ...current, ...patch };
    configStore.save(next);
    return next;
}

module.exports = {
    getConfig,
    setConfig,
    getCategoryIdForGroup,
    getLogChannelIdForGroup,
};
