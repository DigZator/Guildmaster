// When is it safe to send a Notion request again? Only when the first attempt cannot have been applied.
//   - the request never left this machine (the queue refused it, or the connection was never made), or
//   - Notion answered "rate limited", which means it did not do the work.
// Anything else (a timeout, a server error on a write, a dropped connection after sending) is ambiguous: the write may
// have landed, and sending it again could apply it twice. Those are never retried automatically.

// Node's fetch reports these (on error.cause.code) when no connection to Notion was ever made.
const NEVER_SENT_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

class NotionBusyError extends Error {
    constructor(waitMs) {
        super(`Notion requests are queued up (the next free slot is ${Math.round(waitMs / 1000)}s away); this one was not sent.`);
        this.name = 'NotionBusyError';
        this.code = 'notion_busy';
        this.waitMs = waitMs;
    }
}

function errorCode(err) {
    return err?.cause?.code ?? err?.code;
}

function isNeverSent(err) {
    return NEVER_SENT_CODES.has(errorCode(err));
}

function isSafeToRetry(err) {
    if (!err) return false;
    if (err.code === 'notion_busy') return true;    // refused by the queue before anything was sent
    if (err.code === 'rate_limited') return true;   // Notion did not do the work
    return isNeverSent(err);
}

// Did this failure happen at a point where the write may already have been saved? True for a timeout, a server error and a
// connection that dropped after the request was sent. False for a rejection (a validation error, not found, forbidden,
// a conflict), for what is safe to retry (nothing was done), and for a plain error from this bot's own code (nothing was
// sent yet). Used only to warn an admin before they apply a failed line again.
const POSSIBLY_APPLIED_CODES = new Set([
    'request_timeout', 'notionhq_client_request_timeout',                        // the client gave up waiting
    'internal_server_error', 'service_unavailable', 'bad_gateway', 'gateway_timeout',
    'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNABORTED',                          // the connection dropped after sending
]);

function isPossiblyApplied(err) {
    if (!err || isSafeToRetry(err)) return false;
    const code = errorCode(err);
    if (POSSIBLY_APPLIED_CODES.has(code)) return true;
    if (typeof code === 'string' && code.startsWith('UND_ERR')) return true;     // Node's fetch (undici): socket, headers or body timeouts and aborts
    if (typeof err.status === 'number' && err.status >= 500) return true;
    return err instanceof TypeError && err.message === 'fetch failed';
}

module.exports = { NEVER_SENT_CODES, NotionBusyError, errorCode, isNeverSent, isSafeToRetry, isPossiblyApplied };
