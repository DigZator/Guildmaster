// Character, quest and inventory lists for autocomplete only. Commands that change data read Notion directly.
const { createCache } = require('../../shared/data-access/swrCache');

const REFRESH_MS = 2 * 60 * 1000;
// Required on first use, so that loading this module does not load the Notion layer
const notionCore = () => require('./notion/core');
const notion = () => require('./notion');

const characters = createCache(() => notionCore().queryAllPages(notionCore().DB.characters), { ttlMs: REFRESH_MS });
const activeQuests = createCache(() => notion().queryActiveQuests().catch((err) => {
    console.error('[leaguedm dashboard autocomplete] Notion error:', err);
    throw err;
}), { ttlMs: REFRESH_MS });
const inventories = new Map();   // character page ID -> cache

const nameOf = (page) => page.properties['Character Name']?.title?.[0]?.plain_text ?? '';
const ownerOf = (page) => page.properties['Discord ID']?.rich_text?.[0]?.plain_text;

async function ownCharacters(discordId) {
    return ((await characters.get()) ?? []).filter(page => ownerOf(page) === discordId);
}

async function charactersNamed(query) {
    const q = query.toLowerCase();
    return ((await characters.get()) ?? []).filter(page => nameOf(page).toLowerCase().includes(q));
}

async function activeCharacter(discordId) {
    return (await ownCharacters(discordId)).find(page => page.properties['Status']?.select?.name === 'Active') ?? null;
}

async function activeQuestPages() {
    return (await activeQuests.get())?.results ?? [];
}

async function inventoryOf(characterPageId) {
    if (!inventories.has(characterPageId)) {
        inventories.set(characterPageId, createCache(() => notion().getCharacterInventory(characterPageId), { ttlMs: REFRESH_MS, waitMs: 1500 }));
    }
    return (await inventories.get(characterPageId).get()) ?? [];
}

// Loads the shared lists at startup and keeps them fresh
function start() {
    const load = () => { characters.refresh(); activeQuests.refresh(); };
    load();
    setInterval(load, REFRESH_MS).unref();
}

module.exports = { start, ownCharacters, charactersNamed, activeCharacter, activeQuestPages, inventoryOf };
