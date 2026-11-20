const { statePath } = require('../data-access/paths');
const { createJsonStore } = require('../data-access/jsonStore');

const configStore = createJsonStore(statePath('archiveConfig.json'), {
    categoryId: null,
});

function getArchiveCategoryId() {
    const stored = configStore.load();
    return stored.categoryId || process.env.ARCHIVE_CATEGORY_ID || null;
}

function setArchiveCategoryId(categoryId) {
    const next = { categoryId };
    configStore.save(next);
    return next;
}

module.exports = {
    getArchiveCategoryId,
    setArchiveCategoryId,
};
