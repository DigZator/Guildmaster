// How a quest report's failed reward lines are shown to the admin ("Manual Attention Needed"). A line whose failure may
// have left the change saved (a timeout, a dropped connection; see isPossiblyApplied) gets a short marker, and one
// warning field explains it once: applying such a line again could pay it twice.
const FIELD_LIMIT = 1024;   // Discord's limit for an embed field value

const CHECK_BEFORE_APPLYING = 'Lines marked ⚠️ failed in a way that can leave the change saved (a timeout or a dropped connection). ' +
    'Check the character\'s gold, items or milestones in Notion before applying them again, or they may be applied twice.';

function describeFailedLines(failed) {
    const lines = failed.map(l => `**${l.characterName}** — ${l.type}: ${l.applyError}${l.mayHaveSaved ? ' ⚠️' : ''}`);
    let detail = lines.join('\n');
    if (detail.length > FIELD_LIMIT) detail = detail.slice(0, FIELD_LIMIT - 1) + '…';
    const warning = failed.some(l => l.mayHaveSaved) ? CHECK_BEFORE_APPLYING : null;
    return { detail, warning };
}

// The embed fields for the failed lines: always the list, and the warning when one applies.
function failedLinesFields(failed) {
    const { detail, warning } = describeFailedLines(failed);
    const fields = [{ name: 'Failed lines', value: detail || 'None', inline: false }];
    if (warning) fields.push({ name: '⚠️ Check before applying again', value: warning, inline: false });
    return fields;
}

module.exports = { describeFailedLines, failedLinesFields, FIELD_LIMIT, CHECK_BEFORE_APPLYING };
