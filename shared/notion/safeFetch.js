const { createThrottle } = require('./throttle');
const { isNeverSent, errorCode } = require('./retryPolicy');

// HTTP 5xx status codes which are eligible for retry on read-only reqs
const RETRY_STATUSES = new Set([500, 502, 503, 504]);

// Returns true for GET/HEAD reqs or POST reqs which end in '/query' or '/search'
function isReadOnly(method, url) {
    const m = String(method || 'GET').toUpperCase();
    if (m === 'GET' || m === 'HEAD') return true;
    if (m !== 'POST') return false;
    let pathname = '';
    try { pathname = new URL(url).pathname; } catch { pathname = String(url); }
    return /\/(query|search)$/.test(pathname);
}

// Parses a numeric 'Retry-After' header (in sec) into ms
function retryAfterMs(res) {
    const raw = res.headers?.get?.('retry-after');
    const seconds = Number(raw);
    return Number.isFinite(seconds) && raw !== null && raw !== '' ? seconds * 1000 : 0;
}

// Formats a short `<METHOD> <pathname>` label for log messages.
function describe(init, url) {
    let pathname = '';
    try { pathname = new URL(url).pathname; } catch { pathname = String(url); }
    return `${String(init?.method || 'GET').toUpperCase()} ${pathname}`;
}

// - Network errors where the connection was never made (`isNeverSent`) retry up to `maxRetries` times for any request.
// - Other thrown errors and 500/502/503/504 responses retry up to `maxRetries` times only for read-only requests.
// - 429 pauses the throttle for `Retry-After` ms and returns `res` so the caller/client handles its own retry.
// Wraps `fetch` with throttle gating and duplicate-safe retries:
function createNotionFetch({
    throttle = createThrottle(),
    fetchImpl = (url, init) => fetch(url, init),
    sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
    log = console,
    maxRetries = 2,
    retryDelayMs = 1000,
} = {}) {
    return async function notionFetch(url, init = {}) {
        const readOnly = isReadOnly(init.method, url);
        // limit the number of retries to avoid infinite loops; exponential backoff is applied
        for (let attempt = 0; ; attempt++) {
            // throttle all Notion requests to avoid hitting rate limits
            await throttle.acquire();
            let res;
            try {
                res = await fetchImpl(url, init);
            } catch (err) {
                if (attempt < maxRetries && (isNeverSent(err) || readOnly)) {
                    const delay = retryDelayMs * 2 ** attempt;
                    log.warn(`[notion] ${describe(init, url)} failed (${errorCode(err) ?? err?.message}); trying again in ${delay} ms (${attempt + 1} of ${maxRetries})`);
                    await sleep(delay);
                    continue;
                }
                throw err;
            }
            // 429 : we pause the throttle for the Retry-After duration and return the response so the client can retry it
            if (res.status === 429) {
                const wait = retryAfterMs(res);
                log.warn(`[notion] ${describe(init, url)} was rate limited (429); holding all Notion requests for ${wait} ms`);
                throttle.pauseFor(wait);
                return res;                         // the client retries it (and honours Retry-After)
            }
            // retry read-only requests with certain status codes
            if (readOnly && RETRY_STATUSES.has(res.status) && attempt < maxRetries) {
                const delay = retryDelayMs * 2 ** attempt;
                log.warn(`[notion] ${describe(init, url)} got ${res.status}; trying again in ${delay} ms (${attempt + 1} of ${maxRetries})`);
                try { await res.arrayBuffer(); } catch { /* the body is not needed */ }
                await sleep(delay);
                continue;
            }
            return res;
        }
    };
}

module.exports = { createNotionFetch, isReadOnly };
