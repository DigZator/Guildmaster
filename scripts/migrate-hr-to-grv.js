// One-off: renames HR to GRV in the saved state. Stop the bot first.
//   node scripts/migrate-hr-to-grv.js          dry run, writes nothing
//   node scripts/migrate-hr-to-grv.js --apply  writes, after copying each changed file to <file>.pre-grv.bak
require('dotenv').config();
const fs = require('node:fs');
const { statePath } = require('../shared/data-access/paths');

const apply = process.argv.includes('--apply');
const swapWord = v => (typeof v === 'string' ? v.replace(/\bHR\b/g, 'Grievance') : v);
const swapId = v => (v === 'hr' ? 'grv' : v);

function moveKey(obj, from, to) {
    if (!(from in obj)) return;
    // Keep a value already stored under the new name, unless it is empty.
    if (obj[to] === undefined || obj[to] === null) obj[to] = obj[from];
    else if (obj[from] !== null && obj[from] !== obj[to]) throw new Error(`Both "${from}" and "${to}" are set and differ. Resolve this by hand.`);
    delete obj[from];
}

const steps = {
    'ticketTypes.json': types => {
        if (types.some(t => t.key === 'hr') && types.some(t => t.key === 'grv')) throw new Error('Both "hr" and "grv" ticket types exist. Resolve this by hand.');
        for (const t of types) {
            if (t.key === 'hr') t.key = 'grv';
            for (const f of ['slug', 'channelTag']) if (/^hr$/i.test(t[f] ?? '')) t[f] = 'grv';
            if ('categoryGroup' in t) t.categoryGroup = swapId(t.categoryGroup);
            for (const f of ['label', 'modalTitle']) if (f in t) t[f] = swapWord(t[f]);
        }
    },
    'tickets.json': tickets => { for (const t of tickets) t.type = swapId(t.type); },
    'ticketCounters.json': counters => {
        if (!('hr' in counters)) return;
        counters.grv = Math.max(counters.hr, counters.grv ?? 0);   // numbering carries on
        delete counters.hr;
    },
    'ticketGuildConfig.json': config => {
        moveKey(config, 'hrCategoryId', 'grvCategoryId');
        moveKey(config, 'hrLogChannelId', 'grvLogChannelId');
    },
    'channelMap.json': map => {
        const entries = map.channels ?? {};
        moveKey(entries, 'HR_TICKET_CATEGORY_ID', 'GRV_TICKET_CATEGORY_ID');
        moveKey(entries, 'HR_TICKET_LOG_CHANNEL_ID', 'GRV_TICKET_LOG_CHANNEL_ID');
    },
};

// Work out every change first, so a problem in one file means nothing is written.
const changes = [];
for (const [name, migrate] of Object.entries(steps)) {
    const file = statePath(name);
    if (!fs.existsSync(file)) { console.log(`skip     ${name} (not found)`); continue; }
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const before = JSON.stringify(data);
    migrate(data);
    if (JSON.stringify(data) === before) { console.log(`no change ${name}`); continue; }
    changes.push({ name, file, data });
}

for (const { name, file, data } of changes) {
    if (apply) {
        fs.copyFileSync(file, `${file}.pre-grv.bak`, fs.constants.COPYFILE_EXCL);
        fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    }
    console.log(`${apply ? 'updated ' : 'would update'} ${file}`);
}
