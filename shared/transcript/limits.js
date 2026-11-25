// Sizes and limits shared by the transcript engine.

const MB = 1024 * 1024;

// Max total size of files buffered in memory before staging or sending
const MEMORY_BATCH_MAX_BYTES = 32 * MB;

// Fallback size estimate for attachments or embed images when exact byte size is unknown
const UNKNOWN_SIZE_ESTIMATE = 2 * MB;

// Minimum free disk space required before writing staged files to disk
const MIN_FREE_DISK_BYTES = 50 * MB;

// Returns the safe per-upload byte limit for `guild`'s boost tier, leaving headroom for overhead.
function uploadLimitBytes(guild) {
    const tier = guild?.premiumTier ?? 0;
    if (tier >= 3) return 95 * MB;
    if (tier === 2) return 48 * MB;
    return 9.5 * MB;
}

module.exports = { MB, MEMORY_BATCH_MAX_BYTES, UNKNOWN_SIZE_ESTIMATE, MIN_FREE_DISK_BYTES, uploadLimitBytes };
