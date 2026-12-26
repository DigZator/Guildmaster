const { randomBytes } = require('crypto');
const { notion, DB, withPageLock } = require('./core');
const { afterWrite } = require('../../../shared/data-access/swrCache');

// ─── the quest register (the same data source as the character quest log in questLog.js, a different set of properties) ───

async function generateQuestId() {
    let id, exists;
    do {
        id = randomBytes(2).toString('hex').toUpperCase();
        const response = await notion.dataSources.query({
            data_source_id: DB.questLog,
            filter: { property: 'Quest ID', rich_text: { equals: id } },
            page_size: 1,
        });
        exists = response.results.length > 0;
    } while (exists);
    return id;
}

async function getQuestById(questId) {
    const response = await notion.dataSources.query({
        data_source_id: DB.questLog,
        filter: { property: 'Quest ID', rich_text: { equals: questId.toUpperCase() } },
        page_size: 1,
    });
    return response.results[0] ?? null;
}

async function createQuestEntry({ questId, adventureName, date, tier, notes, goldAwarded }) {
    const properties = {
        'Adventure Name': { title: [{ text: { content: adventureName } }] },
        'Quest ID':       { rich_text: [{ text: { content: questId } }] },
        'Date':           { date: { start: date } },
        'Status':         { select: { name: 'Active' } },
        'Verified':       { checkbox: false },
    };
    if (tier)         properties['Tier']          = { select: { name: tier } };
    if (notes)        properties['Notes']         = { rich_text: [{ text: { content: notes } }] };
    if (goldAwarded)  properties['Gold Awarded']  = { number: goldAwarded };

    return afterWrite(notion.pages.create({
        parent: { data_source_id: DB.questLog },
        properties,
    }));
}

async function createQuestEntryWithUniqueId(opts) {
    return withPageLock('__lock:quest-log-id', async () => {
        const questId = await generateQuestId();
        const page = await createQuestEntry({ ...opts, questId });
        return { questId, page };
    });
}

// the names of the items that came from one quest (the inventory rows whose Source Quest is this page)
async function getQuestItemNames(questPageId) {
    const itemsResponse = await notion.dataSources.query({
        data_source_id: DB.inventory,
        filter: { property: 'Source Quest', relation: { contains: questPageId } },
        page_size: 50,
    });
    return itemsResponse.results.map(page =>
        page.properties['Item Name']?.title?.[0]?.plain_text ?? 'Unknown Item'
    );
}

// raw Notion answers: the callers keep their own error handling and wording
function queryActiveQuests() {
    return notion.dataSources.query({
        data_source_id: DB.questLog,
        filter: { property: 'Status', select: { equals: 'Active' } },
        sorts: [{ property: 'Date', direction: 'descending' }],
        page_size: 50,
    });
}

function queryRecentQuests() {
    return notion.dataSources.query({
        data_source_id: DB.questLog,
        sorts: [{ property: 'Date', direction: 'descending' }],
        page_size: 15,
    });
}

module.exports = {
    generateQuestId,
    getQuestById,
    createQuestEntry,
    createQuestEntryWithUniqueId,
    getQuestItemNames,
    queryActiveQuests,
    queryRecentQuests,
};
