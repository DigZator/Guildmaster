// Which role each built-in ticket type falls back to when no role id is stored for it (the ENV_ROLE_FALLBACKS table
// in features/tickets/ticketTypes.js). Pinned because the role ids now come from roleId() and a swap went unnoticed.
require('./helpers/env');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.GUILDMASTER_STATE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'gm-ticket-types-'));   // never the real state folder
Object.assign(process.env, {
    ADMINS_ROLE_ID: 'R-admins', GRV_ROLE_ID: 'R-grv', CMD_ROLE_ID: 'R-cmd', INVENTORY_ROLE_ID: 'R-inventory',
});
const { loadTicketTypes, getTicketType } = require('../features/tickets/ticketTypes');

test('each built-in ticket type falls back to the right viewer and ping roles', () => {
    const expected = {
        game_support:    { viewerRoleId: 'R-admins', pingTargetId: 'R-cmd' },
        discord_support: { viewerRoleId: 'R-admins', pingTargetId: 'R-cmd' },
        grv:              { viewerRoleId: 'R-grv',     pingTargetId: 'R-grv' },
        physical_asset:  { viewerRoleId: 'R-admins', pingTargetId: 'R-inventory' },
        misc:            { viewerRoleId: 'R-admins', pingTargetId: 'R-admins' },
    };
    for (const [key, want] of Object.entries(expected)) {
        const type = getTicketType(key);
        assert.ok(type, key);
        assert.deepEqual({ viewerRoleId: type.viewerRoleId, pingTargetId: type.pingTargetId }, want, key);
    }
});

test('a role that is not set in .env resolves to null, not undefined', () => {
    const saved = process.env.INVENTORY_ROLE_ID;
    try {
        delete process.env.INVENTORY_ROLE_ID;
        assert.equal(loadTicketTypes().find(t => t.key === 'physical_asset').pingTargetId, null);
    } finally { process.env.INVENTORY_ROLE_ID = saved; }
});
