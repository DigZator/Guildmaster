const { renderHistory } = require('./history');
const { buildHeaderLines, chunkLines } = require('./chunks');
const { uploadLimitBytes, MIN_FREE_DISK_BYTES } = require('./limits');
const { freeDiskBytes } = require('./staging');
const { formatStamp } = require('./format');
const { buildTranscript } = require('./build');
const { postAttachmentGroups, sendTranscript } = require('./post');

// Barrel file for the transcript engine shared by tickets, direct lines, and /channel_file.
// Re-exports the pieces used to render history, chunk messages, enforce size/disk limits,
// and build/send transcripts with reposted attachments (implementation lives in sibling modules).

module.exports = {
    renderHistory,
    buildHeaderLines,
    chunkLines,
    uploadLimitBytes,
    freeDiskBytes,
    formatStamp,
    buildTranscript,
    postAttachmentGroups,
    sendTranscript,
    MIN_FREE_DISK_BYTES,
};
