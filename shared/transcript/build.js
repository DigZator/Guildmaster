const { uploadLimitBytes } = require('./limits');
const { fetchFullHistory, renderHistory } = require('./history');
const { buildHeaderLines, chunkLines } = require('./chunks');

// Builds a transcript of a channel's full message history, ready to be sent
// as a series of message-sized chunks (e.g. when closing a ticket).
async function buildTranscript(
    channel,                            // Channel to transcribe
    { 
        header,                         // Heading for the Transcript
        meta,                           // Metadata - opener, timestamp
        closeReason,                    // Reason for closing the channel
        closeFeedback,                  // Feedback left at close time
        preserveAttachments = false,    // If true, attachments are reuploaded
        maxAttachments                  // How many attachments will be preserved
    } = {}) {
    
    // Pull every message in the channel
    const history = await fetchFullHistory(channel);

    // Per-file upload limit depends on the boost tier
    const maxFileBytes = uploadLimitBytes(channel.guild);

    // Convert raw messages into text lines
    const rendered = renderHistory(history, { preserveAttachments, maxFileBytes, maxAttachments });

    // Transcript
    const lines = [...buildHeaderLines({ header, meta, closeReason, closeFeedback }), ...rendered.lines];

    return {
        // Split into chunks so each one can be sent as its own message.
        chunks: chunkLines(lines),                      // Split into pieces that fit character limit
        attachmentGroups: rendered.attachmentGroups,    // Attachements batched so each group fits within single upload
        notPreserved: rendered.notPreserved,            // Attachements that couldn't be preserved
    };
}

module.exports = { buildTranscript };