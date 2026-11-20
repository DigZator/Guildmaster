const { createTtlStore } = require('../../../shared/utilities/ttlStore');

const pendingBuys = createTtlStore({ ttlMs: 60_000 });

function setPendingBuy(userId, data) {
	pendingBuys.set(userId, data);
}

function getPendingBuy(userId) {
	return pendingBuys.get(userId) ?? null;
}

function clearPendingBuy(userId) {
	pendingBuys.delete(userId);
}

module.exports = { setPendingBuy, getPendingBuy, clearPendingBuy };
