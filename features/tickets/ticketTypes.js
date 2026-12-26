// Ticket type definitions — config-driven, not hardcoded per-type logic.
// Persisted to data/ticketTypes.json so admins can add/edit/remove types at
// runtime via `/ticket type add|edit|remove|list` without a redeploy.
//
//   key           - internal id, used in ticketStore records + customIds
//   label         - shown on the dashboard button + embeds
//   buttonEmoji   - emoji shown on the dashboard button
//   slug          - used in the channel name, e.g. `#grv-000-janedoe`
//   channelTag    - short tag used in the channel name (falls back to slug)
//   modalTitle    - optional override for the creation modal title
//   viewerRoleId  - role pinged/referenced for this ticket type (does NOT grant channel perms — see categoryGroup)
//                   Omitted by default: resolved from .env via ENV_ROLE_FALLBACKS below. Only present
//                   in data/ticketTypes.json if an admin explicitly overrides it with `/ticket type edit`.
//   pingTargetId  - role or user id pinged on creation (may differ from viewerRoleId). Same default-from-.env behavior.
//   categoryGroup - which ticket category this type's channels are created under ('normal' | 'grv').

const { statePath } = require('../../shared/data-access/paths');
const { createJsonStore } = require('../../shared/data-access/jsonStore');
const { roleId } = require('../../shared/auth');

const DEFAULT_TICKET_TYPES = [
    {
        key: 'game_support',
        label: 'Game - Announcement, Digital Asset Req and Support',
        modalTitle: 'Game - Announcement / Asset / Support',
        buttonEmoji: '🎮',
        slug: 'game-support',
        channelTag: 'GA',
        categoryGroup: 'normal',
    },
    {
        key: 'discord_support',
        label: 'Discord Support',
        buttonEmoji: '💬',
        slug: 'discord-support',
        channelTag: 'DS',
        categoryGroup: 'normal',
    },
    {
        key: 'grv',
        label: 'Grievance Ticket',
        buttonEmoji: '🗂️',
        slug: 'grv',
        categoryGroup: 'grv',
    },
    {
        key: 'physical_asset',
        label: 'Physical Asset Request',
        buttonEmoji: '📦',
        slug: 'asset-request',
        channelTag: 'PAR',
        categoryGroup: 'normal',
    },
    {
        key: 'misc',
        label: 'Miscellaneous',
        buttonEmoji: '❓',
        slug: 'misc',
        channelTag: 'MISC',
        categoryGroup: 'normal',
    },
];

const typesStore = createJsonStore(statePath('ticketTypes.json'), DEFAULT_TICKET_TYPES);

const EDITABLE_FIELDS = ['label', 'modalTitle', 'buttonEmoji', 'slug', 'channelTag', 'viewerRoleId', 'pingTargetId', 'categoryGroup'];
const VALID_CATEGORY_GROUPS = ['normal', 'grv'];

const ENV_ROLE_FALLBACKS = {
    game_support:     { viewerRoleId: 'ADMINS_ROLE_ID',   pingTargetId: 'CMD_ROLE_ID' },
    discord_support:  { viewerRoleId: 'ADMINS_ROLE_ID',   pingTargetId: 'CMD_ROLE_ID' },
    grv:               { viewerRoleId: 'GRV_ROLE_ID',       pingTargetId: 'GRV_ROLE_ID' },
    physical_asset:   { viewerRoleId: 'ADMINS_ROLE_ID',   pingTargetId: 'INVENTORY_ROLE_ID' },
    misc:             { viewerRoleId: 'ADMINS_ROLE_ID',   pingTargetId: 'ADMINS_ROLE_ID' },
};

function applyEnvFallbacks(type) {
    const fallback = ENV_ROLE_FALLBACKS[type.key];
    if (!fallback) return type;

    const resolved = { ...type };
    if (resolved.viewerRoleId === undefined && fallback.viewerRoleId) {
        resolved.viewerRoleId = roleId(fallback.viewerRoleId) || null;
    }
    if (resolved.pingTargetId === undefined && fallback.pingTargetId) {
        resolved.pingTargetId = roleId(fallback.pingTargetId) || null;
    }
    return resolved;
}

function loadTicketTypes() {
    let types;
    try {
        types = typesStore.load();
    } catch (err) {
        if (err.code !== 'STORE_DAMAGED') throw err;
        // Read at startup, so a damaged file must not stop the bot. Changes are still refused until it is restored.
        console.error(err.message);
        types = DEFAULT_TICKET_TYPES;
    }
    return types.map(applyEnvFallbacks);
}

// Runs at load so data/ticketTypes.json is created with the defaults on first boot.
loadTicketTypes();

function getTicketType(key) {
    return loadTicketTypes().find(t => t.key === key) || null;
}

function slugifyKey(input) {
    return String(input || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');
}

function validateCategoryGroup(group) {
    return VALID_CATEGORY_GROUPS.includes(group) ? group : null;
}

function addTicketType(input) {
    const types = typesStore.load(); // raw, unresolved — never persist resolved env values

    const key = slugifyKey(input.key || input.label);
    if (!key) return { ok: false, error: 'Could not derive a valid key from the label/key provided.' };
    if (types.some(t => t.key === key)) return { ok: false, error: `A ticket type with key \`${key}\` already exists.` };

    const slug = slugifyKey(input.slug || key).replace(/_/g, '-');
    if (!slug) return { ok: false, error: 'Could not derive a valid slug.' };
    if (types.some(t => t.slug === slug)) return { ok: false, error: `A ticket type with slug \`${slug}\` already exists.` };

    const categoryGroup = validateCategoryGroup(input.categoryGroup) || 'normal';

    const type = {
        key,
        label: input.label || key,
        modalTitle: input.modalTitle || null,
        buttonEmoji: input.buttonEmoji || '🎫',
        slug,
        channelTag: input.channelTag || null,
        categoryGroup,
    };
    if (input.viewerRoleId) type.viewerRoleId = input.viewerRoleId;
    if (input.pingTargetId) type.pingTargetId = input.pingTargetId;

    types.push(type);
    typesStore.save(types);
    return { ok: true, type };
}

function updateTicketType(key, patch) {
    const types = typesStore.load(); // raw, unresolved — never persist resolved env values
    const idx = types.findIndex(t => t.key === key);
    if (idx === -1) return { ok: false, error: `No ticket type with key \`${key}\` found.` };

    const next = { ...types[idx] };

    for (const field of EDITABLE_FIELDS) {
        if (patch[field] === undefined) continue;
        if (field === 'categoryGroup') {
            const group = validateCategoryGroup(patch.categoryGroup);
            if (!group) return { ok: false, error: `categoryGroup must be one of: ${VALID_CATEGORY_GROUPS.join(', ')}` };
            next.categoryGroup = group;
            continue;
        }
        if (field === 'slug') {
            const slug = slugifyKey(patch.slug).replace(/_/g, '-');
            if (!slug) return { ok: false, error: 'Could not derive a valid slug.' };
            if (types.some((t, i) => i !== idx && t.slug === slug)) return { ok: false, error: `A ticket type with slug \`${slug}\` already exists.` };
            next.slug = slug;
            continue;
        }
        next[field] = patch[field];
    }

    types[idx] = next;
    typesStore.save(types);
    return { ok: true, type: next };
}

function removeTicketType(key) {
    const types = typesStore.load(); // raw, unresolved — never persist resolved env values
    const idx = types.findIndex(t => t.key === key);
    if (idx === -1) return { ok: false, error: `No ticket type with key \`${key}\` found.` };

    const [removed] = types.splice(idx, 1);
    typesStore.save(types);
    return { ok: true, type: removed };
}

module.exports = {
    loadTicketTypes,
    getTicketType,
    addTicketType,
    updateTicketType,
    removeTicketType,
    VALID_CATEGORY_GROUPS,
};
