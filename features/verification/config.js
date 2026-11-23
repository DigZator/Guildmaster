const { statePath } = require('../../shared/data-access/paths');
const { createJsonStore } = require('../../shared/data-access/jsonStore');
const { roleId } = require('../../shared/auth');

const DEFAULTS = {
    dashboardChannelId: null,
    dashboardMessageId: null,
    adventurerRoleId: null,
    logChannelId: null,
    questionTimeLimitMin: 3,
    lockoutMin: 5,
    maxAttempts: 3,
    deadlineDays: 14,
    reminderDays: [7, 3, 1],
    cleanupMode: 'disabled', // 'enabled' | 'dryrun' | 'disabled'
    cleanupEnabledAt: null,  // timestamp of the last disabled-active switch
};

// Min/max bounds for every editable setting (inclusive)
const BOUNDS = {
    questionTimeLimitMin: [1, 30],
    lockoutMin: [1, 1440],
    maxAttempts: [1, 10],
    deadlineDays: [1, 90],
};

const configStore = createJsonStore(statePath('verificationConfig.json'), DEFAULTS);

function getConfig() {
    const stored = configStore.load();
    return {
        ...DEFAULTS,
        ...stored,
        adventurerRoleId: stored.adventurerRoleId || roleId('ADVENTURER_ROLE_ID') || null,
        logChannelId: stored.logChannelId || process.env.BOT_LOG_CHANNEL_ID || null,
    };
}

function setConfig(patch) {
    const current = configStore.load();
    const next = { ...DEFAULTS, ...current, ...patch };
    configStore.save(next);
    return next;
}

module.exports = { getConfig, setConfig, BOUNDS };
