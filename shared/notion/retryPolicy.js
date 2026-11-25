// Request never reached Notion - DNS, routing and connection establishment failure
const NEVER_SENT_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT']);

// Thrown when a request is held back locally due to queueing/rate throttling before sending.
class NotionBusyError extends Error {
    // @param {number} waitMs - Estimated delay in milliseconds until the next available slot.
    constructor(waitMs) {
        super(`Notion requests are queued up (the next free slot is ${Math.round(waitMs / 1000)}s away); this one was not sent.`);
        this.name = 'NotionBusyError';
        this.code = 'notion_busy';
        this.waitMs = waitMs;
    }
}

// Extracts underlying error code, preferring 'cause.code'
function errorCode(err) {
    return err?.cause?.code ?? err?.code;
}

// Returns true if the error indicates the request never left/reached Notion
function isNeverSent(err) {
    return NEVER_SENT_CODES.has(errorCode(err));
}

// Returns true if retrying will not duplicate an already-applied Notion operation.
// Excludes ambiguous in-flight failures (e.g. ECONNRESET, timeouts, 5xx) that may have succeeded.
function isSafeToRetry(err) {
    if (!err) return false;
    if (err.code === 'notion_busy') return true;
    if (err.code === 'rate_limited') return true;
    return isNeverSent(err);
}

// Transport, timeout, and 5xx codes where Notion may have received/applied the request before failure.
const POSSIBLY_APPLIED_CODES = new Set([
    'request_timeout', 'notionhq_client_request_timeout',
    'internal_server_error', 'service_unavailable', 'bad_gateway', 'gateway_timeout',
    'ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'ECONNABORTED',
]);


// Returns true for non-safe-to-retry failures where the outcome in Notion is uncertain
function isPossiblyApplied(err) {
    if (!err || isSafeToRetry(err)) return false;
    const code = errorCode(err);
    if (POSSIBLY_APPLIED_CODES.has(code)) return true;
    if (typeof code === 'string' && code.startsWith('UND_ERR')) return true;
    if (typeof err.status === 'number' && err.status >= 500) return true;
    return err instanceof TypeError && err.message === 'fetch failed';
}

module.exports = { NEVER_SENT_CODES, NotionBusyError, errorCode, isNeverSent, isSafeToRetry, isPossiblyApplied };