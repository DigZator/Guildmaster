// When a file moves, a path written relative to it ('../data/x.json') silently points somewhere else.
// These tests pin where each moved feature reads and writes, by absolute location, so a move cannot change it.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { stateDir, stateFile } = require('./helpers/repo');

const root = path.resolve(__dirname, '..');

test('messaging: the RSS and anonymous-message stores still use <state>/rssFeeds.json and <state>/anonMessages.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        for (const mod of ['../features/messaging/rss/store', '../features/messaging/anon/store']) {
            delete require.cache[require.resolve(mod)];
            require(mod);
        }
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen.sort(), [stateFile('anonMessages.json'), stateFile('rssFeeds.json')].sort());
});

test('messaging: anonymous-message attachments are still swept from temp/ in the project root', async () => {
    const helperPath = require.resolve('../features/messaging/anon/helper');
    delete require.cache[helperPath];
    const { sweepStaleTemp } = require(helperPath);
    const realReaddir = fs.promises.readdir;
    const asked = [];
    fs.promises.readdir = async (dir) => { asked.push(dir); throw new Error('no such directory'); };
    try {
        await sweepStaleTemp();
    } finally {
        fs.promises.readdir = realReaddir;
    }
    assert.deepEqual(asked, [path.join(root, 'temp')]);
});

test('direct line: the store still uses <state>/directLines.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        delete require.cache[require.resolve('../features/directLine/store')];
        require('../features/directLine/store');
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen, [stateFile('directLines.json')]);
});

test('tickets: the store still uses <state>/tickets.json and <state>/ticketCounters.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        delete require.cache[require.resolve('../features/tickets/store')];
        require('../features/tickets/store');
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen.sort(), [stateFile('ticketCounters.json'), stateFile('tickets.json')].sort());
});

// channel file: both locations can be overridden by an environment variable (the dev scripts in test/ do), so the
// default and the override are both pinned.
function freshChannelFile(env, load) {
    const keys = ['CHANNEL_FILE_JOBS_DIR', 'CHANNEL_FILE_PROTECTED_PATH'];
    const saved = Object.fromEntries(keys.map(k => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, env);
    for (const m of ['jobs', 'guards']) delete require.cache[require.resolve(`../features/channelFile/${m}`)];
    try { return load(); } finally {
        for (const k of keys) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
        for (const m of ['jobs', 'guards']) delete require.cache[require.resolve(`../features/channelFile/${m}`)];
    }
}

test('channel file: jobs still live in <state>/channelFileJobs, and CHANNEL_FILE_JOBS_DIR still overrides it', () => {
    assert.equal(freshChannelFile({}, () => require('../features/channelFile/jobs').JOBS_DIR), stateFile('channelFileJobs'));
    assert.equal(freshChannelFile({ CHANNEL_FILE_JOBS_DIR: '/tmp/somewhere-else' }, () => require('../features/channelFile/jobs').JOBS_DIR), '/tmp/somewhere-else');
});

test('channel file: the protect list is still <state>/channelFileProtected.json, and CHANNEL_FILE_PROTECTED_PATH still overrides it', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seenWith = (env) => {
        const seen = [];
        require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
        try { freshChannelFile(env, () => require('../features/channelFile/guards')); } finally { require.cache[jsonStorePath].exports = real; }
        return seen;
    };
    assert.deepEqual(seenWith({}), [stateFile('channelFileProtected.json')]);
    assert.deepEqual(seenWith({ CHANNEL_FILE_PROTECTED_PATH: '/tmp/protected-elsewhere.json' }), ['/tmp/protected-elsewhere.json']);
});

test('verification: the settings and the member store still use <state>/verificationConfig.json and <state>/verification.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        for (const mod of ['../features/verification/config', '../features/verification/store']) {
            delete require.cache[require.resolve(mod)];
            require(mod);
        }
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen.sort(), [stateFile('verification.json'), stateFile('verificationConfig.json')].sort());
});

test('the long rest: the dashboard settings and the memorial index still use <state>/tlrDashboardConfig.json and <state>/memorialIndex.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        for (const mod of ['../features/theLongRest/dashboardConfig', '../features/theLongRest/memorialIndex']) {
            delete require.cache[require.resolve(mod)];
            require(mod);
        }
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen.sort(), [stateFile('memorialIndex.json'), stateFile('tlrDashboardConfig.json')].sort());
});

test('general: the keep-alive store still uses <state>/keepAliveThreads.json', () => {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        delete require.cache[require.resolve('../features/general/keepAlive/store')];
        require('../features/general/keepAlive/store');
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    assert.deepEqual(seen, [stateFile('keepAliveThreads.json')]);
});

// Which json file a module's store is built on, by absolute location.
function storePathsOf(modulePath) {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return real.createJsonStore(filePath, def); } };
    try {
        delete require.cache[require.resolve(modulePath)];
        require(modulePath);
    } finally {
        require.cache[jsonStorePath].exports = real;
    }
    return seen;
}

test('tickets: the ticket types still live in <state>/ticketTypes.json', () => {
    assert.deepEqual(storePathsOf('../features/tickets/ticketTypes'), [stateFile('ticketTypes.json')]);
});

test('shared ticket config: the per-guild ticket settings still live in <state>/ticketGuildConfig.json', () => {
    assert.deepEqual(storePathsOf('../shared/ticketConfig/guildConfig'), [stateFile('ticketGuildConfig.json')]);
});

test('shared archive: the archive category setting still lives in <state>/archiveConfig.json', () => {
    assert.deepEqual(storePathsOf('../shared/archive/config'), [stateFile('archiveConfig.json')]);
});

test('shared transcript: a large attachment batch is still staged under temp/transcript-* in the project root', async () => {
    const modulePath = require.resolve('../shared/transcript');
    delete require.cache[modulePath];
    const { postAttachmentGroups } = require(modulePath);
    const staged = [];
    const big = { name: 'big.bin', url: 'https://example.invalid/big.bin', size: 40 * 1024 * 1024 };
    await postAttachmentGroups({ guild: {}, send: async () => ({}) }, [{ label: 'g', files: [big] }], {
        header: false,
        retryBaseMs: 1,
        download: async (url, dest) => { staged.push(dest); throw new Error('stop here'); },
    });
    assert.ok(staged.length >= 1);
    const workDir = path.dirname(staged[0]);
    assert.equal(path.dirname(workDir), path.join(root, 'temp'));
    assert.match(path.basename(workDir), /^transcript-[0-9a-f-]{36}$/);
});

test('games: the activation queue and schedule settings still live in <state>/activationQueue.json', () => {
    assert.deepEqual(storePathsOf('../features/games/activation/activationQueue'), [stateFile('activationQueue.json')]);
});

test('league starter items: class and background data is still read from 5etools-src next to the project folder', async () => {
    const seen = [];
    const dataPath = require.resolve('../features/league/starterItems/equipmentData');
    const realData = require(dataPath);
    require.cache[dataPath].exports = {
        ...realData,
        loadClasses: (dir) => { seen.push(dir); return []; },
        loadBackgrounds: (dir) => { seen.push(dir); return []; },
        loadCategoryIndex: (dir) => { seen.push(dir); return {}; },
    };
    try {
        const commandPath = require.resolve('../features/league/starterItems/command');
        delete require.cache[commandPath];
        const command = require(commandPath);
        command.buildClassChoices();
        await command.backgroundAutocomplete({ options: { getFocused: () => '' }, respond: async () => {} });
    } finally {
        require.cache[dataPath].exports = realData;
        delete require.cache[require.resolve('../features/league/starterItems/command')];
    }
    assert.ok(seen.length >= 2);
    for (const dir of seen) assert.equal(dir, path.join(path.dirname(root), '5etools-src', 'data'));
});

test('league shop: the shop floor and the price overrides still live in <state>/shopFloor.json and <state>/priceOverrides.json', () => {
    assert.deepEqual(storePathsOf('../features/league/shop/floor'), [stateFile('shopFloor.json'), stateFile('priceOverrides.json')]);
});


test('league downtime: the blueprints, the quotes and the id sequence still live in <state>/downtime*.json', () => {
    const enginePath = require.resolve('../features/league/downtime/engine');
    const seen = [];
    const real = { read: fs.readFileSync, write: fs.writeFileSync, mkdir: fs.mkdirSync };
    fs.readFileSync = function (p, ...rest) {
        if (typeof p === 'string' && p.endsWith('.json') && p.includes('downtime')) { seen.push(['read', p]); throw Object.assign(new Error('stubbed'), { code: 'ENOENT' }); }
        return real.read.call(this, p, ...rest);
    };
    fs.writeFileSync = function (p, ...rest) {
        if (typeof p === 'string' && p.endsWith('.json') && p.includes('downtime')) { seen.push(['write', p]); return; }
        return real.write.call(this, p, ...rest);
    };
    fs.mkdirSync = function (p, ...rest) {
        if (typeof p === 'string' && p.endsWith('.json') && p.includes('downtime')) return undefined;
        return real.mkdir.call(this, p, ...rest);
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
        delete require.cache[enginePath];
        const engine = require(enginePath);
        engine.loadQuotes();
        assert.throws(() => engine.loadBlueprints());
        engine.nextDtaId();
    } finally {
        console.warn = warn;
        fs.readFileSync = real.read; fs.writeFileSync = real.write; fs.mkdirSync = real.mkdir;
        delete require.cache[enginePath];
    }
    const data = (name) => path.join(root, 'data', name);   // the two tracked static files stay in data/
    assert.deepEqual(seen, [
        ['read', data('downtimeQuotes.json')],
        ['read', data('downtimeBlueprints.json')],
        ['read', stateFile('downtimeSequence.json')],
        ['write', stateFile('downtimeSequence.json')],
    ]);
});

test('league quests: the quest reward drafts still live in <state>/questRewardDrafts.json', () => {
    assert.deepEqual(storePathsOf('../features/league/quests/drafts'), [stateFile('questRewardDrafts.json')]);
});

test('league: the pending actions queue still lives in <state>/pendingActions.json', () => {
    assert.deepEqual(storePathsOf('../features/league/pendingActions'), [stateFile('pendingActions.json')]);
});

// The catalogue, the spell list and the level-up quotes are read with fs directly; record the path each one asks for.
function pathsReadBy(modulePath, call) {
    const seen = [];
    const realRead = fs.readFileSync;
    fs.readFileSync = function (p, ...rest) {
        if (typeof p === 'string' && (p.startsWith(path.join(root, 'data')) || p.startsWith(stateDir))) { seen.push(p); throw new Error('stubbed'); }
        return realRead.call(this, p, ...rest);
    };
    const warn = console.warn;
    console.warn = () => {};
    try {
        delete require.cache[require.resolve(modulePath)];
        call(require(modulePath));
    } finally {
        fs.readFileSync = realRead;
        console.warn = warn;
        delete require.cache[require.resolve(modulePath)];
    }
    return seen;
}

test('league: the item catalogue, the spell list and the level-up quotes still live in <state>/', () => {
    assert.deepEqual(pathsReadBy('../features/league/fiveEtools/catalogue', (m) => m.loadCatalogue()), [stateFile('catalogue.json')]);
    assert.deepEqual(pathsReadBy('../features/league/fiveEtools/spells', (m) => m.getSpellsMeta()), [stateFile('spells.json')]);
    assert.deepEqual(pathsReadBy('../features/league/milestones', (m) => m.loadQuotes()), [path.join(root, 'data', 'downtimeQuotes.json')]);
});

test('general: the thread activity report still keeps its schedule in <state>/threadReport.json', () => {
    assert.deepEqual(storePathsOf('../features/general/threadActivityReport'), [stateFile('threadReport.json')]);
});

// Which file a core module's default store is built on, by absolute location (the store is stubbed, nothing is read or written).
async function defaultStorePathOf(modulePath, use) {
    const jsonStorePath = require.resolve('../shared/data-access/jsonStore');
    const real = require(jsonStorePath);
    const seen = [];
    require.cache[jsonStorePath].exports = { ...real, createJsonStore: (filePath, def) => { seen.push(filePath); return { load: () => JSON.parse(JSON.stringify(def)), save() {} }; } };
    try {
        delete require.cache[require.resolve(modulePath)];
        await use(require(modulePath));
    } finally {
        require.cache[jsonStorePath].exports = real;
        delete require.cache[require.resolve(modulePath)];
    }
    return seen;
}

test('startup: the channel map still lives in <state>/channelMap.json', async () => {
    assert.deepEqual(await defaultStorePathOf('../core/channelMap', (m) => m.readEntries({ log: { log() {}, warn() {} } })), [stateFile('channelMap.json')]);
});

test('startup: the mapping report state still lives in <state>/mappingReport.json', async () => {
    const quiet = { log() {}, warn() {} };
    assert.deepEqual(await defaultStorePathOf('../core/mappingCheck', (m) => m.runMappingCheck({ guilds: { cache: new Map(), fetch: async () => null } }, { mappings: [], log: quiet })), [stateFile('mappingReport.json')]);
});
