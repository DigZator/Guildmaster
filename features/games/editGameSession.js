const { createTtlStore } = require('../../shared/utilities/ttlStore');

const sessions = createTtlStore({ ttlMs: 10 * 60 * 1000 }); // 10 minutes

function set(userId, data) {
	sessions.set(userId, data);
}

function get(userId) {
	return sessions.get(userId);
}

function has(userId) {
	return sessions.has(userId);
}

function remove(userId) {
	sessions.delete(userId);
}

module.exports = { set, get, has, remove };
