const { createTtlStore } = require('../../shared/utilities/ttlStore');

const store = createTtlStore({ ttlMs: 30 * 60 * 1000 }); // 30 minutes

function set(userId, value) {
    store.set(userId, value);
}

function get(userId) {
    return store.get(userId);
}

function has(userId) {
    return store.has(userId);
}

function del(userId) {
    return store.delete(userId);
}

module.exports = { set, get, has, delete: del };
