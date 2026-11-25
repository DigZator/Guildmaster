const { statePath } = require('../data-access/paths');
const { createJsonStore } = require('../data-access/jsonStore');

// Create a JSON store for archive configuration
const configStore = createJsonStore(statePath('archiveConfig.json'), {
    categoryId: null,
});

// Retrieves the archive category ID
function getArchiveCategoryId() {
    const stored = configStore.load();
    return stored.categoryId || process.env.ARCHIVE_CATEGORY_ID || null;
}

// Sets the archive category ID
function setArchiveCategoryId(categoryId) {
    const next = { categoryId };
    configStore.save(next);
    return next;
}

module.exports = {
    getArchiveCategoryId,
    setArchiveCategoryId,
};
