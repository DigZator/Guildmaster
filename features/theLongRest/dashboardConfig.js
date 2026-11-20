const { statePath } = require('../../shared/data-access/paths');
const { createJsonStore } = require('../../shared/data-access/jsonStore');

const configStore = createJsonStore(statePath('tlrDashboardConfig.json'), {
    dashboardChannelId: null,
    dashboardMessageId: null,
});

function getConfig() {
    return configStore.load();
}

function setConfig(patch) {
    const current = configStore.load();
    const next = { ...current, ...patch };
    configStore.save(next);
    return next;
}

module.exports = {
    getConfig,
    setConfig,
};
