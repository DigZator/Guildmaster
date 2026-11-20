const { statePath } = require('../../../shared/data-access/paths');
const { randomBytes } = require('crypto');
const { createJsonStore } = require('../../../shared/data-access/jsonStore');

const STATUSES = Object.freeze({
    DRAFT: 'draft',
    SUBMITTED: 'submitted',
    PARTIALLY_FAILED: 'partially_failed',
});

const LINE_APPLY_STATUSES = Object.freeze({
    PENDING: 'pending',
    APPLIED: 'applied',
    FAILED: 'failed',
});

const LINE_TYPES = Object.freeze(['gold', 'rep', 'item', 'milestone']);

const store = createJsonStore(statePath('questRewardDrafts.json'), {});

function makeLineId() {
    return randomBytes(2).toString('hex');
}

function now() {
    return new Date().toISOString();
}

function getDraft(questId) {
    const drafts = store.load();
    return drafts[questId] ?? null;
}

// Deep copy of a draft's lines, safe to embed in a pendingActions payload.
function snapshotLines(questId) {
	const draft = getDraft(questId);
	if (!draft) return [];
	return JSON.parse(JSON.stringify(draft.lines));
}

function createDraft(questId, { questPageId, questName, dm }) {
    const drafts = store.load();
    if (drafts[questId]) return drafts[questId];

    const draft = {
        questId,
        questPageId,
        questName,
        dm,
        status: STATUSES.DRAFT,
        createdAt: now(),
        updatedAt: now(),
        lines: [],
    };
    drafts[questId] = draft;
    store.save(drafts);
    return draft;
}

function getOrCreateDraft(questId, meta) {
    return getDraft(questId) ?? createDraft(questId, meta);
}

function addLine(questId, { characterPageId, characterName, discordId, type, payload }) {
    if (!LINE_TYPES.includes(type)) {
        throw new Error(`[questDrafts] Unknown line type "${type}". Expected one of: ${LINE_TYPES.join(', ')}`);
    }

    const drafts = store.load();
    const draft = drafts[questId];
    if (!draft) throw new Error(`[questDrafts] No draft exists for quest "${questId}". Create it first.`);

    const line = {
        lineId: makeLineId(),
        characterPageId,
        characterName,
        discordId,
        type,
        payload,
        addedAt: now(),
        applyStatus: LINE_APPLY_STATUSES.PENDING,
    };
    draft.lines.push(line);
    draft.updatedAt = now();
    store.save(drafts);
    return line;
}

function addOrReplaceLine(questId, { characterPageId, characterName, discordId, type, payload }) {
    if (!LINE_TYPES.includes(type)) {
        throw new Error(`[questDrafts] Unknown line type "${type}". Expected one of: ${LINE_TYPES.join(', ')}`);
    }

    if (type === 'item') {
        const line = addLine(questId, { characterPageId, characterName, discordId, type, payload });
        return { line, replaced: false, previousPayload: null };
    }

    const drafts = store.load();
    const draft = drafts[questId];
    if (!draft) throw new Error(`[questDrafts] No draft exists for quest "${questId}". Create it first.`);

    const existing = draft.lines.find((l) => l.characterPageId === characterPageId && l.type === type);
    if (!existing) {
        const line = addLine(questId, { characterPageId, characterName, discordId, type, payload });
        return { line, replaced: false, previousPayload: null };
    }

    const previousPayload = existing.payload;
    existing.payload = payload;
    existing.characterName = characterName;
    existing.updatedAt = now();
    draft.updatedAt = now();
    store.save(drafts);
    return { line: existing, replaced: true, previousPayload };
}

function removeLine(questId, lineId) {
    const drafts = store.load();
    const draft = drafts[questId];
    if (!draft) return false;

    const before = draft.lines.length;
    draft.lines = draft.lines.filter((l) => l.lineId !== lineId);
    draft.updatedAt = now();
    store.save(drafts);
    return draft.lines.length < before;
}

function setStatus(questId, status) {
    if (!Object.values(STATUSES).includes(status)) {
        throw new Error(`[questDrafts] Unknown draft status "${status}".`);
    }
    const drafts = store.load();
    const draft = drafts[questId];
    if (!draft) return null;

    draft.status = status;
    draft.updatedAt = now();
    store.save(drafts);
    return draft;
}

function restoreDraft(questId) {
    return setStatus(questId, STATUSES.DRAFT);
}

function deleteDraft(questId) {
    const drafts = store.load();
    if (!drafts[questId]) return false;
    delete drafts[questId];
    store.save(drafts);
    return true;
}

module.exports = {
    STATUSES,
    getDraft,
    snapshotLines,
    getOrCreateDraft,
    addOrReplaceLine,
    removeLine,
    setStatus,
    restoreDraft,
    deleteDraft,
};
