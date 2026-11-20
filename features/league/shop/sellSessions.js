const { createTtlStore } = require('../../../shared/utilities/ttlStore');

const pendingSells = createTtlStore({ ttlMs: 60_000 });

function setPendingSell(userId, data) {
	pendingSells.set(userId, data);
}

function getPendingSell(userId) {
	return pendingSells.get(userId) ?? null;
}

function clearPendingSell(userId) {
	pendingSells.delete(userId);
}

module.exports = { setPendingSell, getPendingSell, clearPendingSell };
