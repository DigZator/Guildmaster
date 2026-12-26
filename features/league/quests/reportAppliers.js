const { adjustCharacterNumber, createInventoryItem, getActiveCharacter } = require('../notion');
const { applyMilestones } = require('../milestones');
const { isSafeToRetry, isPossiblyApplied } = require('../../../shared/notion/retryPolicy');

const DEFAULT_RETRY_ATTEMPTS = 3;
const DEFAULT_RETRY_BACKOFF_MS = 500;

// ── Retry helper ──────────────────────────────────────────────────────────
async function withRetry(fn, { attempts = DEFAULT_RETRY_ATTEMPTS, backoffMs = DEFAULT_RETRY_BACKOFF_MS } = {}) {
    let lastErr;
    for (let attempt = 1; attempt <= attempts; attempt++) {
        try {
            return await fn();
        } catch (err) {
            lastErr = err;
            if (!isSafeToRetry(err)) throw err;
            if (attempt < attempts) {
                await new Promise(resolve => setTimeout(resolve, backoffMs * attempt));
            }
        }
    }
    throw lastErr;
}

// ── Per-type appliers ─────────────────────────────────────────────────────
async function applyGoldLine(line, ctx) {
    const { characterPageId, payload } = line;
    const { amount } = payload;

    await adjustCharacterNumber(characterPageId, 'Gold', amount);
    if (ctx.entry.quest?.questPageId) {
        try {
            await adjustCharacterNumber(ctx.entry.quest.questPageId, 'Gold Awarded', amount);
        } catch (err) {
            // The character already has the gold, so this must not be retried as a whole
            throw Object.assign(new Error(`Gold was added, but the quest total was not updated: ${err.message}`), { partlyApplied: true });
        }
    }
    return { summary: `${amount > 0 ? '+' : ''}${amount} gp` };
}

async function applyRepLine(line, _ctx) {
    const { characterPageId, payload } = line;
    const { amount } = payload;

    await adjustCharacterNumber(characterPageId, 'Reputation Points', amount);
    return { summary: `+${amount} rep` };
}

async function applyMilestoneLine(line, ctx) {
    const { discordId, characterName, payload } = line;
    const { amount } = payload;

    const character = await getActiveCharacter(discordId);
    if (!character) {
        throw new Error(`${characterName} no longer has an active character.`);
    }

    const result = await applyMilestones(ctx.client, ctx.guild, character, characterName, amount);
    const { currentLevel, newLevel, milestonesConsumed, milestonesRemaining, levelUps } = result;
    const levelMsg = levelUps > 0 ? ` (Level ${currentLevel} → ${newLevel})` : '';
    return {
        summary: `+${amount} milestone(s), ${milestonesConsumed} consumed, ${milestonesRemaining} remaining${levelMsg}`,
        raw: result,
    };
}

async function applyItemLine(line, ctx) {
    const { characterPageId, payload } = line;
    const { itemName, type, subtype, rarity, itemValue, source, notes } = payload;

    const page = await createInventoryItem({
        itemName, type, subtype, rarity, itemValue, source, notes,
        characterPageId,
        sourceQuestId: ctx.entry.quest?.questPageId ?? null,
        status: 'Owned',
    });
    return { summary: `${itemName} (${rarity})`, notionId: page.id };
}

const APPLIERS = {
    gold: applyGoldLine,
    rep: applyRepLine,
    milestone: applyMilestoneLine,
    item: applyItemLine,
};

// ── Admin-only single-line rejection (pre-approval correction) ───────────
function rejectReportLine(entry, lineId, reason) {
    if (!Array.isArray(entry.payload?.lines)) {
        throw new Error(`[questReportAppliers] Entry ${entry.id} has no reward lines to reject.`);
    }
    const line = entry.payload.lines.find(l => l.lineId === lineId);
    if (!line) {
        throw new Error(`[questReportAppliers] No line "${lineId}" found on report ${entry.id}.`);
    }
    if (line.lineStatus === 'rejected') {
        return line;
    }

    line.lineStatus = 'rejected';
    line.rejectedReason = reason;
    line.rejectedAt = new Date().toISOString();
    return line;
}

// ── Bundled report ───────────────────────────────────────────
/** @param {any} entry @param {any} [options] */
async function applyReportLines(entry, options = {}) {
    const { client, guild, retry, save = () => {} } = options;
    if (!Array.isArray(entry.payload?.lines)) {
        throw new Error(`[questReportAppliers] Entry ${entry.id} has no reward lines to apply.`);
    }

    const ctx = { entry, client, guild };
    const applied = [];
    const failed = [];
    const skipped = [];

    for (const line of entry.payload.lines) {
        if (line.lineStatus === 'rejected') {
            skipped.push(line);
            continue;
        }
        if (line.applyStatus === 'applied') {
            applied.push(line);
            continue;
        }

        // Still marked from an earlier run: the bot stopped mid-write, so the reward may or may not have been given
        if (line.applyStatus === 'applying') {
            line.applyStatus = 'failed';
            line.applyError = 'The bot stopped while applying this line. Check Notion; approving again applies it.';
            line.mayHaveSaved = true;
            failed.push(line);
            save();
            continue;
        }

        const applier = APPLIERS[line.type];
        if (!applier) {
            line.applyStatus = 'failed';
            line.applyError = `Unknown line type "${line.type}".`;
            failed.push(line);
            continue;
        }

        line.applyStatus = 'applying';
        save();
        try {
            const result = await withRetry(() => applier(line, ctx), retry);
            line.applyStatus = 'applied';
            line.applyResult = result.summary;
            delete line.applyError;
            delete line.mayHaveSaved;
            applied.push(line);
        } catch (err) {
            line.applyStatus = 'failed';
            line.applyError = err.message;
            // the write may have landed before the error (a timeout, a dropped connection): the admin is warned before applying it again
            if (err.partlyApplied || isPossiblyApplied(err)) line.mayHaveSaved = true; else delete line.mayHaveSaved;
            failed.push(line);
        }
        save();
    }

    return {
        applied,
        failed,
        skipped,
        allResolved: failed.length === 0,
    };
}

module.exports = {
    withRetry,
    rejectReportLine,
    applyReportLines,
};
