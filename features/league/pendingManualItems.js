const { createTtlStore } = require('../../shared/utilities/ttlStore');

const pending = createTtlStore({ ttlMs: 5 * 60_000 });

function setPendingManualItem(userId, data) {
    pending.set(userId, data);
}

function getPendingManualItem(userId) {
    return pending.get(userId) ?? null;
}

function clearPendingManualItem(userId) {
    pending.delete(userId);
}

module.exports = { setPendingManualItem, getPendingManualItem, clearPendingManualItem };
